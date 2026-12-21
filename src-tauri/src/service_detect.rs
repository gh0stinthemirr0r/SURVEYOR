use crate::models::{PortInfo, TlsInfo};
use chrono::Utc;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, SignatureScheme};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use x509_parser::prelude::*;

#[derive(Debug)]
struct NoVerifyCertVerifier;

impl ServerCertVerifier for NoVerifyCertVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::ECDSA_NISTP521_SHA512,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ED25519,
        ]
    }
}

pub fn default_service_for_port(port: u16) -> (&'static str, &'static str) {
    match port {
        21 => ("ftp", "legacy"),
        22 | 2222 => ("ssh", "remote"),
        23 => ("telnet", "legacy"),
        25 | 465 | 587 => ("smtp", "infra"),
        53 => ("dns", "infra"),
        80 | 8000 | 8008 | 8080 | 8081 | 8082 | 8800 | 5000 | 3000 => ("http", "web"),
        110 | 995 => ("pop3", "infra"),
        123 => ("ntp", "infra"),
        135 => ("msrpc", "infra"),
        139 | 445 => ("smb", "legacy"),
        143 | 993 => ("imap", "infra"),
        161 => ("snmp", "infra"),
        389 | 636 => ("ldap", "infra"),
        443 | 4443 | 8443 | 8843 => ("https", "web"),
        1433 => ("mssql", "database"),
        1521 => ("oracle", "database"),
        3306 => ("mysql", "database"),
        3389 => ("rdp", "remote"),
        5432 => ("postgresql", "database"),
        5672 => ("rabbitmq", "infra"),
        5900 => ("vnc", "remote"),
        6379 => ("redis", "database"),
        9090 => ("prometheus", "infra"),
        9200 => ("elasticsearch", "database"),
        27017 => ("mongodb", "database"),
        _ => ("tcp-service", "service"),
    }
}

pub fn is_tls_port(port: u16) -> bool {
    matches!(port, 443 | 465 | 636 | 993 | 995 | 4443 | 8443 | 8843)
}

pub async fn probe_port_service(
    ip: &str,
    port: u16,
    hostname: Option<&str>,
    base_rtt_ms: f64,
    timeout_ms: u64,
    do_service_detect: bool,
    do_tls_inspect: bool,
) -> PortInfo {
    let (default_svc, category) = default_service_for_port(port);
    let mut info = PortInfo {
        port,
        protocol: "tcp".into(),
        state: "open".into(),
        service: default_svc.into(),
        product: String::new(),
        version: String::new(),
        banner: String::new(),
        response_time_ms: base_rtt_ms,
        tls: None,
        headers: BTreeMap::new(),
        category: category.into(),
    };

    if !do_service_detect && !do_tls_inspect {
        return info;
    }

    let timeout = Duration::from_millis(timeout_ms.clamp(400, 3500));
    let addr = format_socket_addr(ip, port);

    if is_tls_port(port) && do_tls_inspect {
        let server_host = hostname.unwrap_or(ip);
        if let Ok(tls_res) = inspect_tls_and_http(&addr, server_host, timeout, port).await {
            info.tls = tls_res.tls;
            if let Some(banner) = tls_res.banner {
                parse_http_headers(&banner, &mut info);
                info.banner = truncate_banner(&banner);
            }
            if tls_res.rtt_ms > 0.0 {
                info.response_time_ms = tls_res.rtt_ms;
            }
            return info;
        }
    }

    if !do_service_detect {
        return info;
    }

    let start = Instant::now();
    let Ok(Ok(mut stream)) = tokio::time::timeout(timeout, TcpStream::connect(&addr)).await else {
        return info;
    };

    let mut buf = vec![0u8; 2048];
    let banner_raw = match port {
        80 | 8000 | 8008 | 8080 | 8081 | 8082 | 8800 | 5000 | 3000 | 9090 | 9200 => {
            let host_hdr = hostname.unwrap_or(ip);
            let req = format!(
                "HEAD / HTTP/1.1\r\nHost: {}\r\nUser-Agent: Surveyor/2.0\r\nConnection: close\r\n\r\n",
                host_hdr
            );
            let _ = stream.write_all(req.as_bytes()).await;
            read_with_timeout(&mut stream, &mut buf, timeout).await
        }
        6379 => {
            let _ = stream.write_all(b"PING\r\n").await;
            read_with_timeout(&mut stream, &mut buf, timeout).await
        }
        5432 => {
            // PostgreSQL SSLRequest
            let _ = stream.write_all(&[0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]).await;
            read_with_timeout(&mut stream, &mut buf, Duration::from_millis(600)).await
        }
        _ => {
            // Banner-first read (SSH, FTP, SMTP, POP3, IMAP, MySQL, VNC)
            let passive = read_with_timeout(&mut stream, &mut buf, Duration::from_millis(750)).await;
            if passive.is_empty() && !matches!(port, 22 | 21 | 25 | 3306 | 5900 | 445 | 135 | 3389) {
                let host_hdr = hostname.unwrap_or(ip);
                let req = format!("HEAD / HTTP/1.0\r\nHost: {}\r\n\r\n", host_hdr);
                let _ = stream.write_all(req.as_bytes()).await;
                read_with_timeout(&mut stream, &mut buf, Duration::from_millis(600)).await
            } else {
                passive
            }
        }
    };

    info.response_time_ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
    if !banner_raw.is_empty() {
        let printable = sanitize_banner(&banner_raw);
        if printable.starts_with("HTTP/") {
            parse_http_headers(&printable, &mut info);
        } else {
            parse_service_banner(&printable, port, &mut info);
        }
        info.banner = truncate_banner(&printable);
    }

    info
}

struct TlsProbeOutput {
    tls: Option<TlsInfo>,
    banner: Option<String>,
    rtt_ms: f64,
}

async fn inspect_tls_and_http(
    addr: &str,
    server_host: &str,
    timeout: Duration,
    port: u16,
) -> Result<TlsProbeOutput, String> {
    let start = Instant::now();
    let tcp = tokio::time::timeout(timeout, TcpStream::connect(addr))
        .await
        .map_err(|_| "connect timeout".to_string())?
        .map_err(|e| e.to_string())?;

    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let mut cfg = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(NoVerifyCertVerifier))
        .with_no_client_auth();
    cfg.alpn_protocols = vec![b"http/1.1".to_vec()];

    let connector = TlsConnector::from(Arc::new(cfg));
    let server_name = ServerName::try_from(server_host.to_string())
        .or_else(|_| ServerName::try_from("localhost".to_string()))
        .map_err(|_| "invalid server name".to_string())?;

    let mut tls_stream = tokio::time::timeout(timeout, connector.connect(server_name, tcp))
        .await
        .map_err(|_| "tls handshake timeout".to_string())?
        .map_err(|e| e.to_string())?;

    let rtt_ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;

    let (_, conn) = tls_stream.get_ref();
    let proto_version = match conn.protocol_version() {
        Some(rustls::ProtocolVersion::TLSv1_3) => "TLS 1.3".to_string(),
        Some(rustls::ProtocolVersion::TLSv1_2) => "TLS 1.2".to_string(),
        Some(v) => format!("{:?}", v),
        None => "TLS".to_string(),
    };
    let cipher_suite = conn
        .negotiated_cipher_suite()
        .map(|cs| format!("{:?}", cs.suite()))
        .unwrap_or_else(|| "Unknown".into());

    let tls_info = conn
        .peer_certificates()
        .and_then(|certs| certs.first())
        .and_then(|der| parse_x509_info(der.as_ref(), proto_version, cipher_suite));

    // If HTTPS-like port, grab HTTP headers over TLS
    let mut banner = None;
    if matches!(port, 443 | 4443 | 8443 | 8843) {
        let req = format!(
            "HEAD / HTTP/1.1\r\nHost: {}\r\nUser-Agent: Surveyor/2.0\r\nConnection: close\r\n\r\n",
            server_host
        );
        if tls_stream.write_all(req.as_bytes()).await.is_ok() {
            let mut buf = vec![0u8; 2048];
            let raw = read_with_timeout(&mut tls_stream, &mut buf, Duration::from_millis(900)).await;
            if !raw.is_empty() {
                banner = Some(sanitize_banner(&raw));
            }
        }
    }

    Ok(TlsProbeOutput {
        tls: tls_info,
        banner,
        rtt_ms,
    })
}

fn parse_x509_info(der: &[u8], protocol_version: String, cipher_suite: String) -> Option<TlsInfo> {
    let (_, cert) = X509Certificate::from_der(der).ok()?;
    let subject_cn = cert
        .subject()
        .iter_common_name()
        .next()
        .and_then(|cn| cn.as_str().ok())
        .unwrap_or_else(|| "Unknown CN")
        .to_string();
    let issuer_cn = cert
        .issuer()
        .iter_common_name()
        .next()
        .and_then(|cn| cn.as_str().ok())
        .unwrap_or_else(|| "Unknown Issuer")
        .to_string();

    let not_before_ts = cert.validity().not_before.timestamp();
    let not_after_ts = cert.validity().not_after.timestamp();
    let now_ts = Utc::now().timestamp();

    let days_until_expiry = (not_after_ts - now_ts) / 86_400;
    let expired = now_ts > not_after_ts;
    let self_signed = cert.subject() == cert.issuer();

    let not_before = chrono::DateTime::from_timestamp(not_before_ts, 0)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_default();
    let not_after = chrono::DateTime::from_timestamp(not_after_ts, 0)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_default();

    let grade = if expired {
        "F"
    } else if self_signed {
        "C"
    } else if protocol_version == "TLS 1.3" && days_until_expiry > 30 {
        "A+"
    } else if protocol_version == "TLS 1.3" || (protocol_version == "TLS 1.2" && days_until_expiry > 30) {
        "A"
    } else {
        "B"
    }
    .to_string();

    Some(TlsInfo {
        protocol_version,
        cipher_suite,
        subject_cn,
        issuer_cn,
        not_before,
        not_after,
        days_until_expiry,
        self_signed,
        expired,
        grade,
    })
}

async fn read_with_timeout<S: AsyncReadExt + Unpin>(
    stream: &mut S,
    buf: &mut [u8],
    timeout: Duration,
) -> Vec<u8> {
    match tokio::time::timeout(timeout, stream.read(buf)).await {
        Ok(Ok(n)) if n > 0 => buf[..n].to_vec(),
        _ => Vec::new(),
    }
}

fn format_socket_addr(ip: &str, port: u16) -> String {
    if ip.contains(':') {
        format!("[{}]:{}", ip, port)
    } else {
        format!("{}:{}", ip, port)
    }
}

fn sanitize_banner(raw: &[u8]) -> String {
    let mut s = String::with_capacity(raw.len());
    for &b in raw.iter().take(1024) {
        if b == b'\n' || b == b'\r' || b == b'\t' || (32..=126).contains(&b) {
            s.push(b as char);
        } else {
            s.push(' ');
        }
    }
    s.trim().to_string()
}

fn truncate_banner(s: &str) -> String {
    let first_chunk = s.chars().take(280).collect::<String>();
    first_chunk.trim().to_string()
}

fn parse_http_headers(raw: &str, info: &mut PortInfo) {
    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if idx == 0 {
            continue;
        }
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim().to_string();
            let val = v.trim().to_string();
            if key.eq_ignore_ascii_case("server") {
                if let Some((prod, ver)) = val.split_once('/') {
                    info.product = prod.trim().to_string();
                    info.version = ver.split_whitespace().next().unwrap_or("").to_string();
                } else {
                    info.product = val.clone();
                }
            }
            if info.headers.len() < 12 {
                info.headers.insert(key, val);
            }
        }
    }
}

fn parse_service_banner(banner: &str, port: u16, info: &mut PortInfo) {
    let low = banner.to_lowercase();
    if banner.starts_with("SSH-") {
        info.service = "ssh".into();
        info.category = "remote".into();
        if let Some(idx) = low.find("openssh") {
            info.product = "OpenSSH".into();
            let rest = &banner[idx + 7..].trim_start_matches(['_', '-', ' ']);
            info.version = rest.split_whitespace().next().unwrap_or("").to_string();
        }
    } else if low.contains("vsftpd") {
        info.service = "ftp".into();
        info.product = "vsFTPd".into();
        if let Some(idx) = low.find("vsftpd") {
            let rest = banner[idx + 6..].trim_start_matches([' ', '/']);
            info.version = rest.trim_end_matches(')').split_whitespace().next().unwrap_or("").to_string();
        }
    } else if low.contains("exim") {
        info.service = "smtp".into();
        info.product = "Exim".into();
    } else if port == 6379 && (banner.starts_with("+PONG") || low.contains("err ")) {
        info.service = "redis".into();
        info.product = "Redis".into();
        info.category = "database".into();
    } else if port == 5432 && (banner == "S" || banner == "N") {
        info.service = "postgresql".into();
        info.product = "PostgreSQL".into();
        info.category = "database".into();
    } else if low.contains("mysql") || low.contains("mariadb") {
        info.service = "mysql".into();
        info.product = if low.contains("mariadb") { "MariaDB".into() } else { "MySQL".into() };
        info.category = "database".into();
    } else if banner.starts_with("RFB ") {
        info.service = "vnc".into();
        info.product = "VNC".into();
        info.version = banner.trim_start_matches("RFB ").to_string();
        info.category = "remote".into();
    }
}
