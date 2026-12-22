use crate::history_diff::{build_snapshot, compute_diff};
use crate::models::{
    DemoShowcasePayload, HopInfo, HostScanResult, PortInfo, RouteInfo, TlsInfo,
};
use crate::vuln_db::analyze_vulnerabilities;
use chrono::{Duration, Utc};
use std::collections::BTreeMap;

fn port(
    num: u16,
    service: &str,
    product: &str,
    version: &str,
    banner: &str,
    rtt: f64,
    category: &str,
    tls: Option<TlsInfo>,
) -> PortInfo {
    let mut headers = BTreeMap::new();
    if service == "http" || service == "https" {
        headers.insert("Server".into(), format!("{}/{}", product, version));
        if tls.is_some() {
            headers.insert("Strict-Transport-Security".into(), "max-age=31536000".into());
        }
    }
    PortInfo {
        port: num,
        protocol: "tcp".into(),
        state: "open".into(),
        service: service.into(),
        product: product.into(),
        version: version.into(),
        banner: banner.into(),
        response_time_ms: rtt,
        tls,
        headers,
        category: category.into(),
    }
}

fn tls_cert(cn: &str, issuer: &str, days: i64, self_signed: bool, proto: &str, grade: &str) -> TlsInfo {
    TlsInfo {
        protocol_version: proto.into(),
        cipher_suite: "TLS_AES_256_GCM_SHA384".into(),
        subject_cn: cn.into(),
        issuer_cn: issuer.into(),
        not_before: "2026-01-01".into(),
        not_after: if days < 0 { "2026-10-01".into() } else { "2027-06-15".into() },
        days_until_expiry: days,
        self_signed,
        expired: days < 0,
        grade: grade.into(),
    }
}

fn host(
    ip: &str,
    hostname: &str,
    device_type: &str,
    os: &str,
    mac: &str,
    vendor: &str,
    ttl: u8,
    latency_ms: f64,
    ports: Vec<PortInfo>,
) -> HostScanResult {
    let (vulnerabilities, risk_score) = analyze_vulnerabilities(&ports);
    HostScanResult {
        ip: ip.into(),
        hostname: Some(hostname.into()),
        online: true,
        device_type: device_type.into(),
        os_guess: os.into(),
        mac: Some(mac.into()),
        vendor: Some(vendor.into()),
        ttl: Some(ttl),
        latency_ms,
        packet_loss_pct: if latency_ms > 20.0 { 0.8 } else { 0.0 },
        ports,
        vulnerabilities,
        risk_score,
        scanned_at: Utc::now().to_rfc3339(),
    }
}

pub fn build_demo_showcase() -> DemoShowcasePayload {
    let hosts = vec![
        host(
            "10.24.0.1",
            "core-gw-01.orbital.net",
            "router",
            "Network Appliance (Cisco IOS)",
            "70:81:05:4A:91:02",
            "Cisco Systems",
            254,
            1.4,
            vec![
                port(22, "ssh", "OpenSSH", "9.8p1", "SSH-2.0-OpenSSH_9.8p1", 1.8, "remote", None),
                port(53, "dns", "BIND", "9.18.24", "DNS Service", 1.2, "infra", None),
                port(443, "https", "nginx", "1.26.2", "HTTP/2 200 OK", 2.1, "web", Some(tls_cert("core-gw-01.orbital.net", "Let's Encrypt R11", 184, false, "TLS 1.3", "A+"))),
            ],
        ),
        host(
            "10.24.0.2",
            "edge-fw-01.orbital.net",
            "router",
            "Linux (Hardened Edge)",
            "78:8A:20:C1:44:10",
            "Ubiquiti Inc.",
            64,
            2.1,
            vec![
                port(443, "https", "Envoy", "1.30.1", "HTTP/2 200 OK", 2.6, "web", Some(tls_cert("*.orbital.net", "DigiCert G2", 240, false, "TLS 1.3", "A+"))),
                port(8443, "https", "nginx", "1.24.0", "HTTP/1.1 200 OK", 3.2, "web", Some(tls_cert("mgmt.orbital.net", "Orbital Root CA", 72, false, "TLS 1.3", "A"))),
            ],
        ),
        host(
            "10.24.0.10",
            "k8s-cp-01.orbital.net",
            "server",
            "Linux (Ubuntu 24.04)",
            "00:50:56:81:A0:10",
            "VMware Virtual",
            64,
            3.4,
            vec![
                port(22, "ssh", "OpenSSH", "9.6p1", "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13", 3.7, "remote", None),
                port(443, "https", "kube-apiserver", "1.31", "Kubernetes API", 4.1, "web", Some(tls_cert("kubernetes", "k8s-ca", 310, true, "TLS 1.3", "B"))),
                port(8080, "http", "Prometheus", "2.52", "HTTP/1.1 200 OK", 3.5, "web", None),
            ],
        ),
        host(
            "10.24.0.14",
            "ingress-01.orbital.net",
            "server",
            "Linux (Debian 12)",
            "00:50:56:81:A0:14",
            "VMware Virtual",
            64,
            4.2,
            vec![
                port(80, "http", "nginx", "1.18.0", "Server: nginx/1.18.0 (Ubuntu)", 4.4, "web", None),
                port(443, "https", "nginx", "1.18.0", "Server: nginx/1.18.0", 4.8, "web", Some(tls_cert("app.orbital.net", "Let's Encrypt R11", 11, false, "TLS 1.2", "B"))),
            ],
        ),
        host(
            "10.24.0.20",
            "auth-api.orbital.net",
            "server",
            "Linux (Alpine 3.20)",
            "00:50:56:81:A0:20",
            "VMware Virtual",
            64,
            5.1,
            vec![
                port(443, "https", "Caddy", "2.8.4", "HTTP/2 200 OK", 5.6, "web", Some(tls_cert("auth.orbital.net", "ZeroSSL ECC", 162, false, "TLS 1.3", "A+"))),
                port(5000, "http", "gRPC-Gateway", "2.20", "HTTP/1.1 200 OK", 5.9, "web", None),
            ],
        ),
        host(
            "10.24.0.30",
            "pg-primary-01.orbital.net",
            "database",
            "Linux (RHEL 9)",
            "18:66:DA:3B:99:01",
            "Dell Inc.",
            64,
            4.7,
            vec![
                port(22, "ssh", "OpenSSH", "9.8p1", "SSH-2.0-OpenSSH_9.8p1", 4.9, "remote", None),
                port(5432, "postgresql", "PostgreSQL", "16.4", "SSL supported", 5.1, "database", None),
            ],
        ),
        host(
            "10.24.0.31",
            "redis-cache-01.orbital.net",
            "database",
            "Linux (Ubuntu 22.04)",
            "00:50:56:81:A0:31",
            "VMware Virtual",
            64,
            3.9,
            vec![
                port(22, "ssh", "OpenSSH", "8.9p1", "SSH-2.0-OpenSSH_8.9p1 Ubuntu", 4.0, "remote", None),
                port(6379, "redis", "Redis", "7.2.4", "+PONG", 3.4, "database", None),
            ],
        ),
        host(
            "10.24.0.35",
            "elastic-log-01.orbital.net",
            "database",
            "Linux (Ubuntu 22.04)",
            "18:66:DA:3B:99:35",
            "Dell Inc.",
            64,
            8.3,
            vec![
                port(9200, "elasticsearch", "Elasticsearch", "8.13.4", "HTTP/1.1 200 OK", 9.1, "database", None),
                port(443, "https", "Kibana", "8.13.4", "HTTP/1.1 302 Found", 8.8, "web", Some(tls_cert("logs.orbital.net", "Orbital Root CA", 90, false, "TLS 1.3", "A"))),
            ],
        ),
        host(
            "10.24.0.42",
            "legacy-bastion.orbital.net",
            "server",
            "Linux (CentOS 7)",
            "00:0C:29:F4:21:42",
            "VMware Virtual",
            64,
            19.4,
            vec![
                port(21, "ftp", "vsftpd", "2.3.4", "220 (vsFTPd 2.3.4)", 21.0, "legacy", None),
                port(22, "ssh", "OpenSSH", "7.4", "SSH-2.0-OpenSSH_7.4", 20.1, "remote", None),
                port(23, "telnet", "Linux telnetd", "", "login:", 22.4, "legacy", None),
                port(80, "http", "Apache", "2.4.49", "Server: Apache/2.4.49 (Unix)", 20.8, "web", None),
            ],
        ),
        host(
            "10.24.0.50",
            "nas-vault-01.orbital.net",
            "database",
            "Synology DSM 7.2",
            "00:11:32:7E:55:10",
            "Synology NAS",
            64,
            6.5,
            vec![
                port(443, "https", "nginx", "1.24.0", "HTTP/1.1 200 OK", 7.0, "web", Some(tls_cert("nas.orbital.net", "Orbital Root CA", -12, true, "TLS 1.2", "F"))),
                port(445, "smb", "Samba", "4.15", "SMB2/3 dialect", 6.8, "legacy", None),
                port(22, "ssh", "OpenSSH", "9.6p1", "SSH-2.0-OpenSSH_9.6p1", 6.9, "remote", None),
            ],
        ),
        host(
            "10.24.0.60",
            "win-admin-01.orbital.net",
            "workstation",
            "Windows Server 2022",
            "00:15:5D:01:22:60",
            "Microsoft Hyper-V",
            128,
            7.2,
            vec![
                port(135, "msrpc", "Windows RPC", "", "", 7.1, "infra", None),
                port(445, "smb", "Microsoft SMB", "3.1.1", "", 7.4, "legacy", None),
                port(3389, "rdp", "Microsoft RDP", "10.0", "NLA Enabled", 7.9, "remote", None),
            ],
        ),
        host(
            "10.24.0.72",
            "dev-ws-mac.orbital.net",
            "workstation",
            "macOS / Unix",
            "A4:83:E7:6B:19:72",
            "Apple Inc.",
            64,
            9.1,
            vec![
                port(22, "ssh", "OpenSSH", "9.8p1", "SSH-2.0-OpenSSH_9.8p1", 9.3, "remote", None),
                port(5900, "vnc", "Apple VNC", "3.889", "RFB 003.889", 10.2, "remote", None),
            ],
        ),
        host(
            "10.24.0.88",
            "sensor-pi-04.orbital.net",
            "workstation",
            "Linux (Raspberry Pi OS)",
            "DC:A6:32:44:88:12",
            "Raspberry Pi",
            64,
            14.2,
            vec![
                port(22, "ssh", "OpenSSH", "9.2p1", "SSH-2.0-OpenSSH_9.2p1 Raspbian", 14.5, "remote", None),
                port(80, "http", "lighttpd", "1.4.69", "Server: lighttpd/1.4.69", 15.1, "web", None),
            ],
        ),
        host(
            "10.24.0.95",
            "mongo-analytics.orbital.net",
            "database",
            "Linux (Ubuntu 24.04)",
            "00:50:56:81:A0:95",
            "VMware Virtual",
            64,
            24.6,
            vec![
                port(27017, "mongodb", "MongoDB", "7.0.11", "MongoDB Wire", 25.0, "database", None),
                port(443, "https", "nginx", "1.26.1", "HTTP/2 200 OK", 24.8, "web", Some(tls_cert("analytics.orbital.net", "Let's Encrypt R11", 112, false, "TLS 1.3", "A"))),
            ],
        ),
    ];

    // An older snapshot with a few differences, so Changes has something to show
    let mut baseline_hosts = hosts[..12].to_vec();
    if let Some(ingress) = baseline_hosts.iter_mut().find(|h| h.ip == "10.24.0.14") {
        ingress.ports.retain(|p| p.port != 80);
    }
    if let Some(redis) = baseline_hosts.iter_mut().find(|h| h.ip == "10.24.0.31") {
        redis.ports.retain(|p| p.port != 6379);
        let (v, r) = analyze_vulnerabilities(&redis.ports);
        redis.vulnerabilities = v;
        redis.risk_score = r;
    }
    // Add one decommissioned host in baseline
    baseline_hosts.push(host(
        "10.24.0.19",
        "old-jenkins.orbital.net",
        "server",
        "Linux (Ubuntu 20.04)",
        "00:50:56:81:A0:19",
        "VMware Virtual",
        64,
        11.2,
        vec![port(8080, "http", "Jetty", "9.4", "HTTP/1.1 200 OK", 11.4, "web", None)],
    ));

    // Fixed ids, so opening the sample again replaces its snapshots instead of pushing real scans
    // out of the history.
    let mut baseline_snapshot = build_snapshot("Sample network, last week".into(), "10.24.0.0/24".into(), baseline_hosts);
    baseline_snapshot.id = "demo-baseline".into();
    baseline_snapshot.created_at = (Utc::now() - Duration::days(7)).to_rfc3339();
    let mut current_snapshot = build_snapshot("Sample network, today".into(), "10.24.0.0/24".into(), hosts.clone());
    current_snapshot.id = "demo-current".into();
    let diff = compute_diff(&baseline_snapshot, &current_snapshot);

    let route = RouteInfo {
        destination: "core-eu-west.orbital.net".into(),
        resolved_ip: Some("185.199.108.153".into()),
        hops: vec![
            HopInfo { hop_number: 1, ip: Some("10.24.0.1".into()), hostname: Some("core-gw-01.orbital.net".into()), rtts_ms: vec![Some(1.1), Some(1.3), Some(1.2)], avg_rtt_ms: Some(1.2), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("Private network".into()) },
            HopInfo { hop_number: 2, ip: Some("172.16.40.2".into()), hostname: Some("edge-peering.isp.local".into()), rtts_ms: vec![Some(4.5), Some(4.2), Some(4.8)], avg_rtt_ms: Some(4.5), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("Private network".into()) },
            HopInfo { hop_number: 3, ip: Some("203.0.113.17".into()), hostname: Some("agg-sjc-01.transit.net".into()), rtts_ms: vec![Some(11.4), Some(12.1), Some(11.8)], avg_rtt_ms: Some(11.8), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("AS64512".into()) },
            HopInfo { hop_number: 4, ip: None, hostname: None, rtts_ms: vec![None, None, None], avg_rtt_ms: None, packet_loss_pct: 100.0, timed_out: true, is_destination: false, asn_hint: None },
            HopInfo { hop_number: 5, ip: Some("198.51.100.44".into()), hostname: Some("bb-nyc-02.backbone.net".into()), rtts_ms: vec![Some(42.0), Some(44.2), Some(41.5)], avg_rtt_ms: Some(42.6), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("AS3356".into()) },
            HopInfo { hop_number: 6, ip: Some("198.51.100.209".into()), hostname: Some("subsea-lon-01.backbone.net".into()), rtts_ms: vec![Some(88.4), Some(89.9), Some(91.2)], avg_rtt_ms: Some(89.8), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("AS3356".into()) },
            HopInfo { hop_number: 7, ip: Some("192.0.2.81".into()), hostname: Some("ix-ams-03.eu-exchange.net".into()), rtts_ms: vec![Some(97.5), None, Some(101.0)], avg_rtt_ms: Some(99.3), packet_loss_pct: 33.3, timed_out: false, is_destination: false, asn_hint: Some("AS1299".into()) },
            HopInfo { hop_number: 8, ip: Some("192.0.2.210".into()), hostname: Some("border-fra-02.orbital.net".into()), rtts_ms: vec![Some(104.2), Some(103.8), Some(105.6)], avg_rtt_ms: Some(104.5), packet_loss_pct: 0.0, timed_out: false, is_destination: false, asn_hint: Some("AS54113".into()) },
            HopInfo { hop_number: 9, ip: Some("185.199.108.153".into()), hostname: Some("core-eu-west.orbital.net".into()), rtts_ms: vec![Some(108.4), Some(107.9), Some(109.1)], avg_rtt_ms: Some(108.5), packet_loss_pct: 0.0, timed_out: false, is_destination: true, asn_hint: Some("AS54113".into()) },
        ],
        destination_reached: true,
        total_hops: 9,
        failed_hops: 1,
        avg_rtt_ms: 57.8,
        duration_ms: 1240,
        traced_at: Utc::now().to_rfc3339(),
    };

    DemoShowcasePayload {
        hosts,
        route,
        baseline_snapshot,
        current_snapshot,
        diff,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_snapshots_keep_their_ids() {
        let (a, b) = (build_demo_showcase(), build_demo_showcase());
        assert_eq!(a.baseline_snapshot.id, b.baseline_snapshot.id);
        assert_eq!(a.current_snapshot.id, b.current_snapshot.id);
        assert_eq!(a.diff.baseline_id, a.baseline_snapshot.id);
        assert_eq!(a.diff.target_id, a.current_snapshot.id);
        assert!(a.baseline_snapshot.created_at < a.current_snapshot.created_at);
    }
}
