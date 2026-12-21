use crate::models::{PortInfo, Severity, VulnerabilityMatch};

/// Evaluates discovered ports, service banners, versions, and TLS posture against an embedded CVE & security-policy knowledge base.
pub fn analyze_vulnerabilities(ports: &[PortInfo]) -> (Vec<VulnerabilityMatch>, f32) {
    let mut findings: Vec<VulnerabilityMatch> = Vec::new();

    for p in ports {
        let svc_low = p.service.to_lowercase();
        let prod_low = p.product.to_lowercase();
        let ver_low = p.version.to_lowercase();
        let banner_low = p.banner.to_lowercase();

        // SSH legacy version analysis
        if svc_low.contains("ssh") || banner_low.contains("openssh") {
            if let Some((major, minor, patch)) = extract_version_triplet(&format!("{} {}", p.version, p.banner), "openssh") {
                if major == 7 && minor <= 6 {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2018-15473".into(),
                        title: "OpenSSH Username Enumeration".into(),
                        severity: Severity::Medium,
                        cvss: 5.3,
                        port: Some(p.port),
                        service: format!("OpenSSH {}.{}.{}", major, minor, patch),
                        description: "Older OpenSSH releases leak valid account existence during malformed authentication requests.".into(),
                        remediation: "Upgrade OpenSSH to 9.8+ and disable password auth in favor of Ed25519 keys.".into(),
                        exploit_available: true,
                    });
                }
                if (major == 8 && minor >= 5) || (major == 9 && minor < 8) {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2024-6387".into(),
                        title: "OpenSSH regreSSHion Signal Handler Race".into(),
                        severity: Severity::High,
                        cvss: 8.1,
                        port: Some(p.port),
                        service: format!("OpenSSH {}.{}.{}", major, minor, patch),
                        description: "Unauthenticated remote code execution race condition affecting glibc-based Linux OpenSSH servers (8.5p1–9.7p1).".into(),
                        remediation: "Upgrade to OpenSSH 9.8p1+ or set LoginGraceTime 0 as a temporary mitigation.".into(),
                        exploit_available: true,
                    });
                }
                if major == 9 && minor <= 3 {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2023-38408".into(),
                        title: "OpenSSH Agent Forwarding RCE".into(),
                        severity: Severity::High,
                        cvss: 7.5,
                        port: Some(p.port),
                        service: format!("OpenSSH {}.{}.{}", major, minor, patch),
                        description: "PKCS#11 provider loading flaw in ssh-agent can allow remote code execution when agent forwarding is enabled.".into(),
                        remediation: "Update to OpenSSH 9.3p2+ and avoid untrusted SSH agent forwarding.".into(),
                        exploit_available: true,
                    });
                }
            }
        }

        // Apache HTTP Server
        if prod_low.contains("apache") || banner_low.contains("apache/") {
            if let Some((maj, min, pat)) = extract_version_triplet(&format!("{} {}", p.version, p.banner), "apache") {
                if maj == 2 && min == 4 && (pat == 49 || pat == 50) {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2021-41773".into(),
                        title: "Apache Path Traversal & RCE".into(),
                        severity: Severity::Critical,
                        cvss: 9.8,
                        port: Some(p.port),
                        service: format!("Apache/{}.{}.{}", maj, min, pat),
                        description: "Flaw in path normalization enables directory traversal and arbitrary script execution when CGI is enabled.".into(),
                        remediation: "Upgrade Apache HTTP Server immediately to 2.4.59 or newer.".into(),
                        exploit_available: true,
                    });
                } else if maj == 2 && min == 4 && pat <= 43 {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2020-11984".into(),
                        title: "Apache mod_proxy_uwsgi Buffer Overflow".into(),
                        severity: Severity::Critical,
                        cvss: 9.8,
                        port: Some(p.port),
                        service: format!("Apache/{}.{}.{}", maj, min, pat),
                        description: "Information disclosure and potential remote code execution via oversized uwsgi request headers.".into(),
                        remediation: "Upgrade Apache HTTP Server to 2.4.59+ and restrict exposed proxy modules.".into(),
                        exploit_available: true,
                    });
                }
            }
        }

        // nginx
        if prod_low.contains("nginx") || banner_low.contains("nginx/") {
            if let Some((maj, min, pat)) = extract_version_triplet(&format!("{} {}", p.version, p.banner), "nginx") {
                if maj == 1 && (min < 20 || (min == 20 && pat == 0)) {
                    findings.push(VulnerabilityMatch {
                        id: "CVE-2021-23017".into(),
                        title: "nginx DNS Resolver Off-by-One".into(),
                        severity: Severity::High,
                        cvss: 7.7,
                        port: Some(p.port),
                        service: format!("nginx/{}.{}.{}", maj, min, pat),
                        description: "Memory corruption in nginx DNS resolver processing crafted UDP responses can lead to DoS or code execution.".into(),
                        remediation: "Upgrade nginx to 1.24+ / 1.26+ mainline and disable unused resolver directives.".into(),
                        exploit_available: false,
                    });
                }
            }
        }

        // vsftpd backdoor
        if banner_low.contains("vsftpd 2.3.4") || (prod_low.contains("vsftpd") && ver_low.contains("2.3.4")) {
            findings.push(VulnerabilityMatch {
                id: "CVE-2011-2523".into(),
                title: "vsftpd 2.3.4 Backdoor Command Execution".into(),
                severity: Severity::Critical,
                cvss: 10.0,
                port: Some(p.port),
                service: "vsftpd 2.3.4".into(),
                description: "Compromised distribution archive contains a shell backdoor triggered by a ':)' username string.".into(),
                remediation: "Replace immediately with SFTP/FTPS or a clean, current vsftpd build.".into(),
                exploit_available: true,
            });
        }

        // Exim SMTP
        if banner_low.contains("exim 4.9") && (banner_low.contains("4.90") || banner_low.contains("4.91") || banner_low.contains("4.92")) {
            findings.push(VulnerabilityMatch {
                id: "CVE-2019-15846".into(),
                title: "Exim TLS SNI Remote Code Execution".into(),
                severity: Severity::Critical,
                cvss: 9.8,
                port: Some(p.port),
                service: "Exim 4.9x".into(),
                description: "Improper handling of trailing backslashes in SNI allows unauthenticated attackers to execute arbitrary root commands.".into(),
                remediation: "Upgrade Exim to 4.97+ and enforce strict ingress relay controls.".into(),
                exploit_available: true,
            });
        }

        // Cleartext & high-risk exposed ports
        match p.port {
            21 => findings.push(VulnerabilityMatch {
                id: "CWE-319-FTP".into(),
                title: "Cleartext FTP Service Exposed".into(),
                severity: Severity::Medium,
                cvss: 5.9,
                port: Some(21),
                service: p.service.clone(),
                description: "Credentials and transferred files traverse the network unencrypted.".into(),
                remediation: "Migrate to SFTP (SSH) or enforce explicit FTPS with TLS 1.3.".into(),
                exploit_available: false,
            }),
            23 => findings.push(VulnerabilityMatch {
                id: "CWE-319-TELNET".into(),
                title: "Unencrypted Telnet Management".into(),
                severity: Severity::High,
                cvss: 8.6,
                port: Some(23),
                service: p.service.clone(),
                description: "Telnet exposes administrative sessions and credentials in plaintext.".into(),
                remediation: "Disable Telnet daemon and migrate administration to SSH.".into(),
                exploit_available: true,
            }),
            445 => findings.push(VulnerabilityMatch {
                id: "CVE-2017-0144-ADV".into(),
                title: "SMB File Sharing Surface Exposed".into(),
                severity: Severity::High,
                cvss: 7.8,
                port: Some(445),
                service: p.service.clone(),
                description: "Exposed SMB (445) increases lateral movement and ransomware risk if SMBv1 or weak shares are active.".into(),
                remediation: "Disable SMBv1, enforce SMB signing, and restrict TCP/445 via firewall rules.".into(),
                exploit_available: true,
            }),
            3389 => findings.push(VulnerabilityMatch {
                id: "CVE-2019-0708-ADV".into(),
                title: "RDP Directly Reachable".into(),
                severity: Severity::High,
                cvss: 7.5,
                port: Some(3389),
                service: p.service.clone(),
                description: "Directly exposed Remote Desktop expands brute-force and pre-auth exploit exposure.".into(),
                remediation: "Require NLA, enable MFA/VPN gateway, and restrict source IPs.".into(),
                exploit_available: true,
            }),
            6379 => findings.push(VulnerabilityMatch {
                id: "CWE-306-REDIS".into(),
                title: "Redis In-Memory Store Exposed".into(),
                severity: if banner_low.contains("pong") { Severity::Critical } else { Severity::High },
                cvss: if banner_low.contains("pong") { 9.8 } else { 7.6 },
                port: Some(6379),
                service: p.service.clone(),
                description: if banner_low.contains("pong") {
                    "Redis responded directly to unauthenticated PING, granting full data access.".into()
                } else {
                    "Redis port is reachable externally; verify AUTH/ACL and bind-address restrictions.".into()
                },
                remediation: "Bind Redis to localhost/private VLAN, enable ACL passwords, and wrap traffic in TLS.".into(),
                exploit_available: true,
            }),
            9200 => findings.push(VulnerabilityMatch {
                id: "CWE-306-ELASTIC".into(),
                title: "Elasticsearch HTTP API Exposed".into(),
                severity: Severity::High,
                cvss: 7.5,
                port: Some(9200),
                service: p.service.clone(),
                description: "Exposed Elasticsearch cluster endpoints can leak indexed logs or sensitive documents.".into(),
                remediation: "Enable X-Pack security, TLS mutual auth, and restrict access to internal subnets.".into(),
                exploit_available: false,
            }),
            27017 => findings.push(VulnerabilityMatch {
                id: "CWE-306-MONGO".into(),
                title: "MongoDB Wire Protocol Exposed".into(),
                severity: Severity::High,
                cvss: 7.9,
                port: Some(27017),
                service: p.service.clone(),
                description: "Network-reachable MongoDB instances are high-value targets for automated extortion scans.".into(),
                remediation: "Enable SCRAM authentication, TLS transport, and firewall TCP/27017.".into(),
                exploit_available: false,
            }),
            5900 => findings.push(VulnerabilityMatch {
                id: "CWE-522-VNC".into(),
                title: "VNC Remote Framebuffer Exposed".into(),
                severity: Severity::Medium,
                cvss: 6.5,
                port: Some(5900),
                service: p.service.clone(),
                description: "VNC frequently uses weak DES-based challenge auth without full session encryption.".into(),
                remediation: "Tunnel VNC over SSH or VPN and restrict bind interface.".into(),
                exploit_available: false,
            }),
            _ => {}
        }

        // TLS Certificate & Protocol Posture
        if let Some(tls) = &p.tls {
            if tls.expired {
                findings.push(VulnerabilityMatch {
                    id: "TLS-CERT-EXPIRED".into(),
                    title: "Expired X.509 Certificate".into(),
                    severity: Severity::High,
                    cvss: 7.4,
                    port: Some(p.port),
                    service: p.service.clone(),
                    description: format!("Certificate '{}' expired on {}.", tls.subject_cn, tls.not_after),
                    remediation: "Renew certificate immediately and automate ACME rotation.".into(),
                    exploit_available: false,
                });
            } else if tls.days_until_expiry <= 14 {
                findings.push(VulnerabilityMatch {
                    id: "TLS-CERT-EXPIRING".into(),
                    title: "Certificate Expiring Soon".into(),
                    severity: Severity::Medium,
                    cvss: 4.3,
                    port: Some(p.port),
                    service: p.service.clone(),
                    description: format!("Certificate '{}' expires in {} days.", tls.subject_cn, tls.days_until_expiry),
                    remediation: "Rotate certificate ahead of expiration to prevent outage.".into(),
                    exploit_available: false,
                });
            }
            if tls.self_signed {
                findings.push(VulnerabilityMatch {
                    id: "TLS-SELF-SIGNED".into(),
                    title: "Self-Signed TLS Certificate".into(),
                    severity: Severity::Low,
                    cvss: 3.7,
                    port: Some(p.port),
                    service: p.service.clone(),
                    description: "Self-signed certificates bypass chain-of-trust validation and enable MitM attacks.".into(),
                    remediation: "Issue certificates from an internal CA or trusted public CA.".into(),
                    exploit_available: false,
                });
            }
            if tls.protocol_version.contains("1.0") || tls.protocol_version.contains("1.1") {
                findings.push(VulnerabilityMatch {
                    id: "TLS-LEGACY-PROTO".into(),
                    title: "Deprecated TLS Protocol Version".into(),
                    severity: Severity::Medium,
                    cvss: 6.1,
                    port: Some(p.port),
                    service: p.service.clone(),
                    description: format!("Endpoint negotiated deprecated {}.", tls.protocol_version),
                    remediation: "Disable TLS 1.0/1.1 and enforce TLS 1.2+ with AEAD cipher suites.".into(),
                    exploit_available: false,
                });
            }
        }
    }

    // Sort highest severity / CVSS first
    findings.sort_by(|a, b| {
        b.cvss
            .partial_cmp(&a.cvss)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.id.cmp(&b.id))
    });

    let risk_score = compute_risk_score(ports, &findings);
    (findings, risk_score)
}

pub fn compute_risk_score(ports: &[PortInfo], vulns: &[VulnerabilityMatch]) -> f32 {
    let mut score = (ports.len() as f32 * 1.6).min(16.0);
    if let Some(max_cvss) = vulns.iter().map(|v| v.cvss).reduce(f32::max) {
        score += max_cvss * 6.5;
    }
    let extra: f32 = vulns
        .iter()
        .skip(1)
        .map(|v| match v.severity {
            Severity::Critical => 9.0,
            Severity::High => 5.5,
            Severity::Medium => 2.5,
            Severity::Low => 1.0,
            Severity::Info => 0.2,
        })
        .sum();
    score += extra.min(28.0);
    score.clamp(0.0, 100.0)
}

fn extract_version_triplet(text: &str, keyword: &str) -> Option<(u32, u32, u32)> {
    let low = text.to_lowercase();
    let idx = low.find(keyword)?;
    let slice = &low[idx + keyword.len()..];
    let mut digits = String::new();
    let mut started = false;
    for ch in slice.chars() {
        if ch.is_ascii_digit() || (started && ch == '.') {
            started = true;
            digits.push(ch);
        } else if started {
            break;
        }
    }
    let parts: Vec<&str> = digits.split('.').filter(|s| !s.is_empty()).collect();
    if parts.len() >= 2 {
        let maj = parts[0].parse().ok()?;
        let min = parts[1].parse().ok()?;
        let pat = parts.get(2).and_then(|s| s.parse().ok()).unwrap_or(0);
        Some((maj, min, pat))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn make_port(port: u16, service: &str, product: &str, version: &str, banner: &str) -> PortInfo {
        PortInfo {
            port,
            protocol: "tcp".into(),
            state: "open".into(),
            service: service.into(),
            product: product.into(),
            version: version.into(),
            banner: banner.into(),
            response_time_ms: 4.0,
            tls: None,
            headers: BTreeMap::new(),
            category: "service".into(),
        }
    }

    #[test]
    fn detects_openssh_and_redis_findings() {
        let ports = vec![
            make_port(22, "ssh", "OpenSSH", "9.2p1", "SSH-2.0-OpenSSH_9.2p1 Ubuntu"),
            make_port(6379, "redis", "Redis", "", "+PONG"),
        ];
        let (vulns, risk) = analyze_vulnerabilities(&ports);
        assert!(vulns.iter().any(|v| v.id == "CVE-2024-6387"));
        assert!(vulns.iter().any(|v| v.id == "CWE-306-REDIS" && v.severity == Severity::Critical));
        assert!(risk > 70.0);
    }

    #[test]
    fn detects_apache_path_traversal() {
        let ports = vec![make_port(80, "http", "Apache", "2.4.49", "Server: Apache/2.4.49 (Unix)")];
        let (vulns, _) = analyze_vulnerabilities(&ports);
        assert!(vulns.iter().any(|v| v.id == "CVE-2021-41773"));
    }
}
