use crate::models::{
    HostDiscoveredEvent, HostScanResult, PortInfo, PortPreset, ScanCompleteEvent, ScanConfig,
    ScanProgressEvent,
};
use crate::network::{
    configure_silent_command, detect_network_context, load_arp_table, lookup_mac_vendor, parse_targets, ArpTable,
};
use crate::service_detect::{default_service_for_port, probe_port_service};
use crate::vuln_db::analyze_vulnerabilities;
use chrono::Utc;
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::{Mutex, Semaphore};
use tokio::task::JoinSet;
use uuid::Uuid;

pub const QUICK_PORTS: &[u16] = &[
    21, 22, 23, 25, 53, 80, 110, 135, 139, 143, 443, 445, 587, 993, 1433, 1521, 3000, 3306, 3389,
    5000, 5432, 5900, 6379, 8080, 8443, 9200, 27017,
];

pub const TOP_100_PORTS: &[u16] = &[
    7, 9, 13, 21, 22, 23, 25, 26, 37, 53, 79, 80, 81, 88, 106, 110, 111, 113, 119, 123, 135, 139,
    143, 144, 179, 199, 389, 427, 443, 444, 445, 465, 513, 514, 515, 543, 544, 548, 554, 587, 631,
    636, 646, 873, 990, 993, 995, 1025, 1026, 1027, 1028, 1029, 1110, 1433, 1521, 1720, 1723, 1755,
    1900, 2000, 2001, 2049, 2121, 2717, 3000, 3128, 3306, 3389, 3986, 4899, 5000, 5009, 5051, 5060,
    5101, 5190, 5357, 5432, 5631, 5666, 5672, 5800, 5900, 6000, 6001, 6379, 6646, 7070, 8000, 8008,
    8080, 8081, 8443, 8888, 9090, 9100, 9200, 9999, 10000, 27017,
];

pub fn expand_ports(preset: &PortPreset) -> Vec<u16> {
    match preset {
        PortPreset::Quick => QUICK_PORTS.to_vec(),
        PortPreset::Top100 => TOP_100_PORTS.to_vec(),
        PortPreset::Top1000 => (1..=1024).collect(),
        PortPreset::Custom { start, end } => {
            let s = (*start).max(1);
            let e = (*end).max(s);
            let capped = e.min(s.saturating_add(4095));
            (s..=capped).collect()
        }
    }
}

/// Addresses checked side by side. Nearly all of the time spent on an address is
/// waiting for replies, so this sets how long a scan of a whole network takes.
const HOSTS_AT_ONCE: usize = 48;

/// What the addresses in one scan have in common.
pub struct ScanShared {
    /// Caps the load on the network however many addresses are being checked.
    connections: Arc<Semaphore>,
    arp: Mutex<Option<(Instant, Arc<ArpTable>)>>,
}

impl ScanShared {
    pub fn new(connections: usize) -> Self {
        Self {
            connections: Arc::new(Semaphore::new(connections.clamp(8, 1024))),
            arp: Mutex::new(None),
        }
    }

    /// The ARP table as read at `since` or later. Reading it starts a program,
    /// which is slow on Windows, so addresses that finish together share it.
    async fn arp_since(&self, since: Instant) -> Arc<ArpTable> {
        let mut latest = self.arp.lock().await;
        if let Some((_, table)) = latest.as_ref().filter(|(read_at, _)| *read_at >= since) {
            return Arc::clone(table);
        }
        let read_at = Instant::now();
        let table = Arc::new(load_arp_table().await);
        *latest = Some((read_at, Arc::clone(&table)));
        table
    }

    async fn last_arp(&self) -> Arc<ArpTable> {
        self.arp.lock().await.as_ref().map(|(_, table)| Arc::clone(table)).unwrap_or_default()
    }
}

pub async fn run_network_scan(
    app: Option<AppHandle>,
    config: ScanConfig,
    cancel_flag: Arc<AtomicBool>,
) -> Result<ScanCompleteEvent, String> {
    let scan_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    cancel_flag.store(false, Ordering::SeqCst);

    let (targets, mut warnings) = parse_targets(&config.targets).await?;
    let addresses: Vec<String> = targets.iter().map(|(ip, _)| ip.clone()).collect();
    let ports = expand_ports(&config.port_preset);
    let total_hosts = targets.len();

    emit_progress(
        &app,
        ScanProgressEvent {
            scan_id: scan_id.clone(),
            stage: "init".into(),
            current_host: String::new(),
            completed_hosts: 0,
            total_hosts,
            discovered_hosts: 0,
            discovered_ports: 0,
            progress_pct: 2.0,
            message: progress_message(total_hosts, 0),
        },
    );

    let shared = Arc::new(ScanShared::new(config.concurrency));
    let ports: Arc<[u16]> = ports.into();
    let shared_config = Arc::new(config.clone());
    let mut waiting = targets.into_iter().enumerate();
    let mut running = JoinSet::new();
    let mut found: Vec<(usize, HostScanResult)> = Vec::new();
    let mut completed_hosts = 0usize;
    let mut discovered_ports = 0usize;

    loop {
        while running.len() < HOSTS_AT_ONCE {
            let Some((order, (ip, hostname))) = waiting.next() else {
                break;
            };
            let (ports, config, shared) = (ports.clone(), shared_config.clone(), shared.clone());
            running.spawn(async move {
                (order, scan_single_host(&ip, hostname, &ports, &config, &shared).await)
            });
        }

        let next = tokio::select! {
            joined = running.join_next() => joined,
            _ = until_cancelled(&cancel_flag) => None,
        };
        let Some(joined) = next else {
            break;
        };
        completed_hosts += 1;
        let Ok((order, host)) = joined else {
            continue;
        };
        let current_host = host.ip.clone();

        if host.online || total_hosts == 1 || config.scan_non_responsive {
            discovered_ports += host.ports.len();
            if let Some(a) = &app {
                let _ = a.emit(
                    "surveyor://host-discovered",
                    HostDiscoveredEvent {
                        scan_id: scan_id.clone(),
                        host: host.clone(),
                    },
                );
            }
            found.push((order, host));
        }

        emit_progress(
            &app,
            ScanProgressEvent {
                scan_id: scan_id.clone(),
                stage: "probing".into(),
                current_host,
                completed_hosts,
                total_hosts,
                discovered_hosts: found.len(),
                discovered_ports,
                progress_pct: ((completed_hosts as f32 / total_hosts.max(1) as f32) * 95.0).max(4.0),
                message: progress_message(total_hosts, found.len()),
            },
        );
    }
    // After a cancel, this stops every address that is only half checked, so
    // none is reported with ports missing.
    drop(running);

    found.sort_by_key(|(order, _)| *order);
    let mut final_results: Vec<HostScanResult> = found.into_iter().map(|(_, h)| h).collect();
    let cancelled = cancel_flag.load(Ordering::SeqCst);
    let arp = if cancelled { shared.last_arp().await } else { shared.arp_since(Instant::now()).await };
    let keep_offline = total_hosts == 1 || config.scan_non_responsive;
    discard_proxied(&mut final_results, &arp, keep_offline);
    warnings.extend(proxy_arp_warning(&addresses, &arp));
    let online_hosts = final_results.iter().filter(|h| h.online).count();
    let total_ports: usize = final_results.iter().map(|h| h.ports.len()).sum();
    let total_vulns: usize = final_results.iter().map(|h| h.vulnerabilities.len()).sum();

    let event = ScanCompleteEvent {
        scan_id: scan_id.clone(),
        total_hosts,
        online_hosts,
        total_ports,
        total_vulns,
        duration_ms: started.elapsed().as_millis() as u64,
        cancelled,
        warnings,
        results: final_results,
    };

    if let Some(a) = &app {
        let _ = a.emit("surveyor://scan-complete", event.clone());
    }

    Ok(event)
}

async fn until_cancelled(flag: &AtomicBool) {
    while !flag.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

fn progress_message(addresses: usize, found: usize) -> String {
    format!(
        "Scanning {} address{}, {} host{} found",
        addresses,
        if addresses == 1 { "" } else { "es" },
        found,
        if found == 1 { "" } else { "s" }
    )
}

pub async fn scan_single_host(
    ip: &str,
    known_hostname: Option<String>,
    ports: &[u16],
    config: &ScanConfig,
    shared: &ScanShared,
) -> HostScanResult {
    // Before the ports, not alongside them: the ping resolves the MAC address and
    // wakes sleeping devices, and connection attempts made before that get lost.
    let ping_res = ping_host(ip).await;

    let timeout = Duration::from_millis(config.timeout_ms.clamp(200, 3000));
    let mut attempts = JoinSet::new();
    for &port in ports {
        let Ok(permit) = Arc::clone(&shared.connections).acquire_owned().await else {
            break;
        };
        let addr = if ip.contains(':') {
            format!("[{}]:{}", ip, port)
        } else {
            format!("{}:{}", ip, port)
        };
        attempts.spawn(async move {
            let _permit = permit;
            let start = Instant::now();
            match tokio::time::timeout(timeout, TcpStream::connect(&addr)).await {
                Ok(Ok(_stream)) => {
                    let rtt = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
                    Some((port, rtt))
                }
                _ => None,
            }
        });
    }

    let mut open_tcp: Vec<(u16, f64)> = Vec::new();
    while let Some(attempt) = attempts.join_next().await {
        if let Ok(Some(item)) = attempt {
            open_tcp.push(item);
        }
    }
    open_tcp.sort_by_key(|(p, _)| *p);

    // Read after probing, so the table already holds the answer for this address.
    let arp = shared.arp_since(Instant::now()).await;
    let mac = if is_gateway(ip) { arp.mac(ip) } else { arp.own_mac(ip) }.map(str::to_string);
    let online = ping_res.alive || !open_tcp.is_empty() || mac.is_some();
    let vendor = mac.as_deref().and_then(lookup_mac_vendor);

    let latency_ms = if ping_res.alive && ping_res.avg_rtt_ms > 0.0 {
        ping_res.avg_rtt_ms
    } else if !open_tcp.is_empty() {
        open_tcp.iter().map(|(_, r)| *r).sum::<f64>() / open_tcp.len() as f64
    } else {
        0.0
    };

    // Detailed service + TLS inspection for open ports (cap deep probes to keep huge scans snappy)
    let mut port_infos: Vec<PortInfo> = Vec::with_capacity(open_tcp.len());
    let hostname_ref = known_hostname.as_deref();

    if !open_tcp.is_empty() {
        let probe_sem = Arc::new(Semaphore::new(24));
        let mut probes = JoinSet::new();
        for (idx, (port, rtt)) in open_tcp.into_iter().enumerate() {
            let allow_deep = idx < 48;
            let p_sem = Arc::clone(&probe_sem);
            let ip_s = ip.to_string();
            let host_s = hostname_ref.map(str::to_string);
            let svc_det = config.service_detection && allow_deep;
            let tls_det = config.tls_inspection && allow_deep;
            let t_ms = config.timeout_ms.max(850);
            probes.spawn(async move {
                let Ok(_g) = p_sem.acquire_owned().await else {
                    let (svc, cat) = default_service_for_port(port);
                    return PortInfo {
                        port,
                        protocol: "tcp".into(),
                        state: "open".into(),
                        service: svc.into(),
                        product: String::new(),
                        version: String::new(),
                        banner: String::new(),
                        response_time_ms: rtt,
                        tls: None,
                        headers: BTreeMap::new(),
                        category: cat.into(),
                    };
                };
                probe_port_service(&ip_s, port, host_s.as_deref(), rtt, t_ms, svc_det, tls_det).await
            });
        }
        while let Some(probe) = probes.join_next().await {
            if let Ok(info) = probe {
                port_infos.push(info);
            }
        }
        port_infos.sort_by_key(|p| p.port);
    }

    // Optional lightweight UDP probes on well-known responder ports
    if config.scan_udp && online {
        let udp_ports = [53u16, 123, 161];
        for up in udp_ports {
            if let Some(rtt) = probe_udp_port(ip, up).await {
                let (svc, cat) = default_service_for_port(up);
                port_infos.push(PortInfo {
                    port: up,
                    protocol: "udp".into(),
                    state: "open".into(),
                    service: svc.into(),
                    product: String::new(),
                    version: String::new(),
                    banner: "UDP response received".into(),
                    response_time_ms: rtt,
                    tls: None,
                    headers: BTreeMap::new(),
                    category: cat.into(),
                });
            }
        }
    }

    let os_guess = if config.os_detection {
        infer_os(ping_res.ttl, &port_infos, vendor.as_deref())
    } else {
        "Unknown".into()
    };

    let device_type = infer_device_type(ip, &port_infos, &os_guess, ping_res.ttl);

    let (vulnerabilities, risk_score) = if config.vuln_scan {
        analyze_vulnerabilities(&port_infos)
    } else {
        (Vec::new(), 0.0)
    };

    HostScanResult {
        ip: ip.to_string(),
        hostname: known_hostname,
        online,
        device_type,
        os_guess,
        mac,
        vendor,
        ttl: ping_res.ttl,
        latency_ms: (latency_ms * 100.0).round() / 100.0,
        packet_loss_pct: if online { ping_res.packet_loss_pct } else { 100.0 },
        ports: port_infos,
        vulnerabilities,
        risk_score: (risk_score * 10.0).round() / 10.0,
        scanned_at: Utc::now().to_rfc3339(),
    }
}

fn is_gateway(ip: &str) -> bool {
    detect_network_context().gateway_guess == ip
}

/// Hosts found early in a scan can turn out to share their MAC address with
/// later ones. Those that never replied themselves are not there.
fn discard_proxied(hosts: &mut Vec<HostScanResult>, arp: &ArpTable, keep_offline: bool) {
    for h in hosts.iter_mut() {
        if is_gateway(&h.ip) || !h.mac.as_deref().is_some_and(|m| arp.is_shared(m)) {
            continue;
        }
        h.online = !h.ports.is_empty() || h.packet_loss_pct < 100.0;
        h.mac = None;
        h.vendor = None;
    }
    if !keep_offline {
        hosts.retain(|h| h.online);
    }
}

fn proxy_arp_warning(addresses: &[String], arp: &ArpTable) -> Option<String> {
    let mut answered: BTreeMap<&str, usize> = BTreeMap::new();
    for mac in addresses.iter().filter_map(|ip| arp.mac(ip)).filter(|m| arp.is_shared(m)) {
        *answered.entry(mac).or_default() += 1;
    }
    let (mac, count) = answered.into_iter().max_by_key(|(_, n)| *n).filter(|(_, n)| *n > 2)?;
    let gateway = detect_network_context().gateway_guess;
    let who = if arp.mac(&gateway) == Some(mac) {
        format!("Your gateway, {}, answers", gateway)
    } else {
        format!("The device with MAC address {} answers", mac)
    };
    Some(format!(
        "{} ARP requests for {} of these addresses, whether or not they are in use. Only addresses that replied themselves are counted as hosts.",
        who, count
    ))
}

struct PingOutcome {
    alive: bool,
    avg_rtt_ms: f64,
    ttl: Option<u8>,
    packet_loss_pct: f64,
}

async fn ping_host(ip: &str) -> PingOutcome {
    let mut cmd = tokio::process::Command::new("ping");
    #[cfg(windows)]
    {
        cmd.args(["-n", "2", "-w", "600", ip]);
    }
    #[cfg(not(windows))]
    {
        cmd.args(["-c", "2", "-W", "1", ip]);
    }
    configure_silent_command(&mut cmd);
    cmd.kill_on_drop(true);

    match tokio::time::timeout(Duration::from_secs(3), cmd.output()).await {
        Ok(Ok(out)) => parse_ping(
            &String::from_utf8_lossy(&out.stdout),
            ip.contains(':') && out.status.success(),
        ),
        _ => parse_ping("", false),
    }
}

/// Only an echo reply counts. Windows also reports success when a router replies
/// "Destination host unreachable", so the exit code alone is not enough. Echo
/// replies carry a TTL, except over IPv6, where `ipv6_ok` stands in for it.
fn parse_ping(text: &str, ipv6_ok: bool) -> PingOutcome {
    static TTL_RE: OnceLock<Regex> = OnceLock::new();
    static TIME_RE: OnceLock<Regex> = OnceLock::new();
    static LOSS_RE: OnceLock<Regex> = OnceLock::new();

    let ttl_re = TTL_RE.get_or_init(|| Regex::new(r"(?i)TTL[=:](\d+)").expect("ttl regex"));
    let time_re = TIME_RE.get_or_init(|| Regex::new(r"(?i)time[=<]\s*(\d+(?:\.\d+)?)\s*ms").expect("time regex"));
    let loss_re = LOSS_RE.get_or_init(|| Regex::new(r"(\d+)%\s*loss").expect("loss regex"));

    let ttl = ttl_re.captures(text).and_then(|c| c[1].parse::<u8>().ok());
    let times: Vec<f64> = time_re
        .captures_iter(text)
        .filter_map(|c| c[1].parse::<f64>().ok())
        .collect();

    let alive = ttl.is_some() || !times.is_empty() || ipv6_ok;
    if !alive {
        return PingOutcome { alive, avg_rtt_ms: 0.0, ttl: None, packet_loss_pct: 100.0 };
    }

    PingOutcome {
        alive,
        avg_rtt_ms: times.iter().sum::<f64>() / times.len().max(1) as f64,
        ttl,
        packet_loss_pct: loss_re
            .captures(text)
            .and_then(|c| c[1].parse::<f64>().ok())
            .unwrap_or(0.0),
    }
}

async fn probe_udp_port(ip: &str, port: u16) -> Option<f64> {
    let payload: &[u8] = match port {
        53 => &[
            0xaa, 0xaa, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x07, b'e',
            b'x', b'a', b'm', b'p', b'l', b'e', 0x03, b'c', b'o', b'm', 0x00, 0x00, 0x01, 0x00,
            0x01,
        ],
        123 => {
            let mut pkt = [0u8; 48];
            pkt[0] = 0x1b;
            return send_udp_probe(ip, port, &pkt).await;
        }
        _ => &[0x30, 0x26, 0x02, 0x01, 0x01],
    };
    send_udp_probe(ip, port, payload).await
}

async fn send_udp_probe(ip: &str, port: u16, payload: &[u8]) -> Option<f64> {
    let sock = UdpSocket::bind("0.0.0.0:0").await.ok()?;
    let target = format!("{}:{}", ip, port);
    let start = Instant::now();
    sock.send_to(payload, &target).await.ok()?;
    let mut buf = [0u8; 512];
    match tokio::time::timeout(Duration::from_millis(450), sock.recv_from(&mut buf)).await {
        Ok(Ok((n, _))) if n > 0 => Some((start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0),
        _ => None,
    }
}

fn infer_os(ttl: Option<u8>, ports: &[PortInfo], vendor: Option<&str>) -> String {
    let has_win_ports = ports.iter().any(|p| matches!(p.port, 135 | 139 | 445 | 3389));
    let ssh_banner = ports
        .iter()
        .find(|p| p.port == 22)
        .map(|p| p.banner.to_lowercase())
        .unwrap_or_default();

    if ssh_banner.contains("ubuntu") {
        return "Linux (Ubuntu)".into();
    }
    if ssh_banner.contains("debian") {
        return "Linux (Debian)".into();
    }
    if ssh_banner.contains("raspbian") {
        return "Linux (Raspberry Pi OS)".into();
    }
    if let Some(v) = vendor {
        if v.contains("Synology") {
            return "Synology DSM".into();
        }
        if v.contains("Apple") {
            return "macOS / Apple OS".into();
        }
        if v.contains("Cisco") {
            return "Cisco IOS / Network OS".into();
        }
    }
    if has_win_ports && ttl.map(|t| t > 64 && t <= 128).unwrap_or(true) {
        return "Windows".into();
    }
    match ttl {
        Some(1..=64) => "Linux / Unix / macOS".into(),
        Some(65..=128) => "Windows".into(),
        Some(129..=255) => "Network Appliance / Router".into(),
        Some(0) | None => {
            if has_win_ports {
                "Windows".into()
            } else {
                "Unknown".into()
            }
        }
    }
}

fn infer_device_type(ip: &str, ports: &[PortInfo], os: &str, ttl: Option<u8>) -> String {
    let loopback = ip == "::1" || ip.starts_with("127.");
    if (ip.ends_with(".1") && !loopback) || ttl.map(|t| t > 200).unwrap_or(false) || os.contains("Network") {
        return "router".into();
    }
    if ports
        .iter()
        .any(|p| matches!(p.port, 1433 | 1521 | 3306 | 5432 | 6379 | 9200 | 27017))
    {
        return "database".into();
    }
    if ports
        .iter()
        .any(|p| matches!(p.port, 22 | 80 | 443 | 8080 | 8443 | 5000))
    {
        return "server".into();
    }
    "workstation".into()
}

fn emit_progress(app: &Option<AppHandle>, event: ScanProgressEvent) {
    if let Some(a) = app {
        let _ = a.emit("surveyor://scan-progress", event);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GATEWAY_MAC: &str = "02:00:00:00:00:01";

    fn arp(entries: &[(&str, &str)]) -> ArpTable {
        ArpTable::parse(&entries.iter().map(|(ip, mac)| format!("{} {} dynamic\n", ip, mac)).collect::<String>())
    }

    fn host(ip: &str, mac: &str, packet_loss_pct: f64) -> HostScanResult {
        let mut h = crate::demo::build_demo_showcase().hosts.remove(0);
        h.ip = ip.into();
        h.mac = Some(mac.into());
        h.ports.clear();
        h.online = true;
        h.packet_loss_pct = packet_loss_pct;
        h
    }

    #[test]
    fn only_an_echo_reply_means_a_host_is_there() {
        let reply = parse_ping("Reply from 10.0.0.5: bytes=32 time=4ms TTL=64\n (0% loss)", false);
        assert!(reply.alive);
        assert_eq!((reply.ttl, reply.avg_rtt_ms), (Some(64), 4.0));

        let unreachable = parse_ping(
            "Reply from 10.0.0.9: Destination host unreachable.\n Sent = 2, Received = 2, Lost = 0 (0% loss),",
            false,
        );
        assert!(!unreachable.alive);
        assert_eq!(unreachable.packet_loss_pct, 100.0);

        assert!(!parse_ping("Request timed out.\n Lost = 2 (100% loss),", false).alive);
        assert!(parse_ping("Reply from ::1: time<1ms", true).alive);
    }

    #[test]
    fn hosts_that_only_a_router_vouches_for_are_dropped() {
        let table = arp(&[
            ("203.0.113.1", GATEWAY_MAC),
            ("203.0.113.7", GATEWAY_MAC),
            ("203.0.113.8", GATEWAY_MAC),
            ("203.0.113.9", "02:00:00:00:00:09"),
        ]);
        let all = vec![
            host("203.0.113.7", GATEWAY_MAC, 100.0),
            host("203.0.113.8", GATEWAY_MAC, 0.0),
            host("203.0.113.9", "02:00:00:00:00:09", 100.0),
        ];

        let mut kept = all.clone();
        discard_proxied(&mut kept, &table, false);
        let ips: Vec<&str> = kept.iter().map(|h| h.ip.as_str()).collect();
        assert_eq!(ips, ["203.0.113.8", "203.0.113.9"]);
        assert_eq!(kept[0].mac, None, "the router's MAC address is not this host's");
        assert!(kept[1].mac.is_some());

        let mut listed = all;
        discard_proxied(&mut listed, &table, true);
        assert_eq!(listed.len(), 3);
        assert!(!listed[0].online);
    }

    #[test]
    fn says_when_one_device_answers_for_many() {
        let ips: Vec<String> = (1..=3).map(|n| format!("203.0.113.{}", n)).collect();
        let proxied = arp(&[("203.0.113.1", GATEWAY_MAC), ("203.0.113.2", GATEWAY_MAC), ("203.0.113.3", GATEWAY_MAC)]);
        assert!(proxy_arp_warning(&ips, &proxied).unwrap().contains("for 3 of these addresses"));
        assert_eq!(proxy_arp_warning(&ips, &arp(&[("203.0.113.1", GATEWAY_MAC)])), None);
    }

    fn local_scan(last: u8) -> ScanConfig {
        ScanConfig {
            targets: format!("127.0.0.1-{}", last),
            port_preset: PortPreset::Custom { start: 9, end: 10 },
            ..Default::default()
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn checks_addresses_side_by_side_and_lists_them_in_order() {
        let started = Instant::now();
        let res = run_network_scan(None, local_scan(40), Arc::default()).await.unwrap();
        let expected: Vec<String> = (1..=40).map(|n| format!("127.0.0.{}", n)).collect();
        let listed: Vec<String> = res.results.iter().map(|h| h.ip.clone()).collect();
        assert_eq!(listed, expected);
        // One at a time, two pings a second apart would take at least 40 s.
        assert!(started.elapsed() < Duration::from_secs(20), "took {:?}", started.elapsed());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn cancelling_stops_at_once_and_leaves_out_half_checked_hosts() {
        let cancel = Arc::new(AtomicBool::new(false));
        let scan = tokio::spawn(run_network_scan(None, local_scan(250), Arc::clone(&cancel)));
        tokio::time::sleep(Duration::from_millis(300)).await;
        let asked = Instant::now();
        cancel.store(true, Ordering::SeqCst);
        let res = scan.await.unwrap().unwrap();
        assert!(res.cancelled);
        assert!(res.results.is_empty(), "no address can be finished after 300 ms");
        assert!(asked.elapsed() < Duration::from_secs(2), "took {:?}", asked.elapsed());
    }
}
