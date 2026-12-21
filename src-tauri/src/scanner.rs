use crate::models::{
    HostDiscoveredEvent, HostScanResult, PortInfo, PortPreset, ScanCompleteEvent, ScanConfig,
    ScanProgressEvent,
};
use crate::network::{configure_silent_command, load_arp_table, lookup_mac_vendor, parse_targets};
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

pub async fn run_network_scan(
    app: Option<AppHandle>,
    config: ScanConfig,
    cancel_flag: Arc<AtomicBool>,
) -> Result<ScanCompleteEvent, String> {
    let scan_id = Uuid::new_v4().to_string();
    let started = Instant::now();
    cancel_flag.store(false, Ordering::SeqCst);

    let (targets, warnings) = parse_targets(&config.targets).await?;
    let ports = expand_ports(&config.port_preset);
    let total_hosts = targets.len();
    let arp_table = load_arp_table().await;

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
            message: format!("Scanning {} target(s) across {} ports…", total_hosts, ports.len()),
        },
    );

    let results: Arc<Mutex<Vec<HostScanResult>>> = Arc::new(Mutex::new(Vec::new()));
    let mut completed_hosts = 0usize;
    let mut discovered_ports = 0usize;

    for (ip, known_hostname) in targets {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }

        emit_progress(
            &app,
            ScanProgressEvent {
                scan_id: scan_id.clone(),
                stage: "probing".into(),
                current_host: ip.clone(),
                completed_hosts,
                total_hosts,
                discovered_hosts: results.lock().await.len(),
                discovered_ports,
                progress_pct: ((completed_hosts as f32 / total_hosts.max(1) as f32) * 95.0).max(4.0),
                message: format!("Probing {} ({}/{})", ip, completed_hosts + 1, total_hosts),
            },
        );

        let host_res = scan_single_host(
            &ip,
            known_hostname,
            &ports,
            &config,
            &arp_table,
            Arc::clone(&cancel_flag),
        )
        .await;

        completed_hosts += 1;

        if host_res.online || total_hosts == 1 || config.scan_non_responsive {
            discovered_ports += host_res.ports.len();
            if let Some(a) = &app {
                let _ = a.emit(
                    "surveyor://host-discovered",
                    HostDiscoveredEvent {
                        scan_id: scan_id.clone(),
                        host: host_res.clone(),
                    },
                );
            }
            results.lock().await.push(host_res);
        }
    }

    let final_results = results.lock().await.clone();
    let online_hosts = final_results.iter().filter(|h| h.online).count();
    let total_ports: usize = final_results.iter().map(|h| h.ports.len()).sum();
    let total_vulns: usize = final_results.iter().map(|h| h.vulnerabilities.len()).sum();
    let cancelled = cancel_flag.load(Ordering::SeqCst);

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

pub async fn scan_single_host(
    ip: &str,
    known_hostname: Option<String>,
    ports: &[u16],
    config: &ScanConfig,
    arp_table: &BTreeMap<String, String>,
    cancel_flag: Arc<AtomicBool>,
) -> HostScanResult {
    let ping_res = ping_host(ip).await;
    let mac = arp_table.get(ip).cloned();
    let vendor = mac.as_deref().and_then(lookup_mac_vendor);

    // Parallel TCP port scan with semaphore
    let sem = Arc::new(Semaphore::new(config.concurrency.clamp(8, 256)));
    let timeout = Duration::from_millis(config.timeout_ms.clamp(200, 3000));
    let mut handles = Vec::with_capacity(ports.len());

    for &port in ports {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }
        let permit = Arc::clone(&sem);
        let ip_owned = ip.to_string();
        let cancel_inner = Arc::clone(&cancel_flag);
        handles.push(tokio::spawn(async move {
            let Ok(_guard) = permit.acquire_owned().await else {
                return None;
            };
            if cancel_inner.load(Ordering::SeqCst) {
                return None;
            }
            let addr = if ip_owned.contains(':') {
                format!("[{}]:{}", ip_owned, port)
            } else {
                format!("{}:{}", ip_owned, port)
            };
            let start = Instant::now();
            match tokio::time::timeout(timeout, TcpStream::connect(&addr)).await {
                Ok(Ok(_stream)) => {
                    let rtt = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
                    Some((port, rtt))
                }
                _ => None,
            }
        }));
    }

    let mut open_tcp: Vec<(u16, f64)> = Vec::new();
    for h in handles {
        if let Ok(Some(item)) = h.await {
            open_tcp.push(item);
        }
    }
    open_tcp.sort_by_key(|(p, _)| *p);

    let online = ping_res.alive || !open_tcp.is_empty() || mac.is_some();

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

    if !open_tcp.is_empty() && !cancel_flag.load(Ordering::SeqCst) {
        let probe_sem = Arc::new(Semaphore::new(24));
        let mut probe_handles = Vec::new();
        for (idx, (port, rtt)) in open_tcp.into_iter().enumerate() {
            let allow_deep = idx < 48;
            let p_sem = Arc::clone(&probe_sem);
            let ip_s = ip.to_string();
            let host_s = hostname_ref.map(str::to_string);
            let svc_det = config.service_detection && allow_deep;
            let tls_det = config.tls_inspection && allow_deep;
            let t_ms = config.timeout_ms.max(850);
            probe_handles.push(tokio::spawn(async move {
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
            }));
        }
        for ph in probe_handles {
            if let Ok(info) = ph.await {
                port_infos.push(info);
            }
        }
        port_infos.sort_by_key(|p| p.port);
    }

    // Optional lightweight UDP probes on well-known responder ports
    if config.scan_udp && online && !cancel_flag.load(Ordering::SeqCst) {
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

    let Ok(Ok(output)) = tokio::time::timeout(Duration::from_secs(3), cmd.output()).await else {
        return PingOutcome {
            alive: false,
            avg_rtt_ms: 0.0,
            ttl: None,
            packet_loss_pct: 100.0,
        };
    };

    let text = String::from_utf8_lossy(&output.stdout);
    static TTL_RE: OnceLock<Regex> = OnceLock::new();
    static TIME_RE: OnceLock<Regex> = OnceLock::new();
    static LOSS_RE: OnceLock<Regex> = OnceLock::new();

    let ttl_re = TTL_RE.get_or_init(|| Regex::new(r"(?i)TTL[=:](\d+)").expect("ttl regex"));
    let time_re = TIME_RE.get_or_init(|| Regex::new(r"(?i)time[=<]\s*(\d+(?:\.\d+)?)\s*ms").expect("time regex"));
    let loss_re = LOSS_RE.get_or_init(|| Regex::new(r"(\d+)%\s*loss").expect("loss regex"));

    let ttl = ttl_re.captures(&text).and_then(|c| c[1].parse::<u8>().ok());
    let times: Vec<f64> = time_re
        .captures_iter(&text)
        .filter_map(|c| c[1].parse::<f64>().ok())
        .collect();
    let packet_loss_pct = loss_re
        .captures(&text)
        .and_then(|c| c[1].parse::<f64>().ok())
        .unwrap_or(if times.is_empty() { 100.0 } else { 0.0 });

    let avg_rtt_ms = if !times.is_empty() {
        times.iter().sum::<f64>() / times.len() as f64
    } else {
        0.0
    };

    PingOutcome {
        alive: !times.is_empty() || output.status.success(),
        avg_rtt_ms,
        ttl,
        packet_loss_pct,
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
    if ip.ends_with(".1") || ttl.map(|t| t > 200).unwrap_or(false) || os.contains("Network") {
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
