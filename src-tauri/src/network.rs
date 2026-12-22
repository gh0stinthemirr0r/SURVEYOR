use crate::models::NetworkContextInfo;
use ipnet::IpNet;
use regex::Regex;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::sync::OnceLock;
use tokio::net::lookup_host;

pub const MAX_EXPANDED_HOSTS: usize = 512;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn configure_silent_command(cmd: &mut tokio::process::Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

/// Validates that a destination contains only safe IP/hostname characters (no shell metacharacters).
pub fn is_safe_destination(dest: &str) -> bool {
    let trimmed = dest.trim();
    if trimmed.is_empty() || trimmed.len() > 253 {
        return false;
    }
    if trimmed.parse::<IpAddr>().is_ok() {
        return true;
    }
    static HOST_RE: OnceLock<Regex> = OnceLock::new();
    let re = HOST_RE.get_or_init(|| {
        Regex::new(r"^[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*$")
            .expect("valid hostname regex")
    });
    re.is_match(trimmed)
}

/// Parses comma/whitespace-separated targets supporting single IPs, hostnames, CIDR blocks, and IPv4 last-octet ranges (e.g. 192.168.1.1-50).
pub async fn parse_targets(input: &str) -> Result<(Vec<(String, Option<String>)>, Vec<String>), String> {
    let mut results: Vec<(String, Option<String>)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut warnings: Vec<String> = Vec::new();

    let tokens: Vec<&str> = input
        .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if tokens.is_empty() {
        return Err("Enter an address, hostname, range or CIDR block.".into());
    }

    for token in tokens {
        if results.len() >= MAX_EXPANDED_HOSTS {
            warnings.push(format!(
                "A scan covers at most {} addresses. The rest were left out.",
                MAX_EXPANDED_HOSTS
            ));
            break;
        }

        // CIDR notation
        if token.contains('/') {
            let net: IpNet = token
                .parse()
                .map_err(|e| format!("'{}' is not a valid address block. {}", token, e))?;
            let hosts_iter: Box<dyn Iterator<Item = IpAddr>> = match net {
                IpNet::V4(v4) => Box::new(v4.hosts().map(IpAddr::V4)),
                IpNet::V6(v6) => Box::new(v6.hosts().map(IpAddr::V6)),
            };
            let mut count = 0usize;
            for ip in hosts_iter {
                if results.len() >= MAX_EXPANDED_HOSTS {
                    warnings.push(format!(
                        "{} is too large: a scan covers at most {} addresses. The rest were left out.",
                        token, MAX_EXPANDED_HOSTS
                    ));
                    break;
                }
                let s = ip.to_string();
                if seen.insert(s.clone()) {
                    results.push((s, None));
                    count += 1;
                }
            }
            if count == 0 {
                let s = net.addr().to_string();
                if seen.insert(s.clone()) {
                    results.push((s, None));
                }
            }
            continue;
        }

        // IPv4 short range e.g. 192.168.1.1-20
        if let Some((left, right)) = token.split_once('-') {
            if let (Ok(start_ip), Ok(end_octet)) = (left.parse::<Ipv4Addr>(), right.parse::<u8>()) {
                let o = start_ip.octets();
                if end_octet >= o[3] {
                    for last in o[3]..=end_octet {
                        if results.len() >= MAX_EXPANDED_HOSTS {
                            warnings.push(format!(
                                "{} is too large: a scan covers at most {} addresses. The rest were left out.",
                                token, MAX_EXPANDED_HOSTS
                            ));
                            break;
                        }
                        let ip = Ipv4Addr::new(o[0], o[1], o[2], last).to_string();
                        if seen.insert(ip.clone()) {
                            results.push((ip, None));
                        }
                    }
                    continue;
                }
            }
            if let (Ok(start_ip), Ok(end_ip)) = (left.parse::<Ipv4Addr>(), right.parse::<Ipv4Addr>()) {
                let start_u = u32::from(start_ip);
                let end_u = u32::from(end_ip);
                if end_u >= start_u {
                    for val in start_u..=end_u {
                        if results.len() >= MAX_EXPANDED_HOSTS {
                            warnings.push(format!(
                                "{} is too large: a scan covers at most {} addresses. The rest were left out.",
                                token, MAX_EXPANDED_HOSTS
                            ));
                            break;
                        }
                        let ip = Ipv4Addr::from(val).to_string();
                        if seen.insert(ip.clone()) {
                            results.push((ip, None));
                        }
                    }
                    continue;
                }
            }
        }

        // Single IP
        if let Ok(ip) = token.parse::<IpAddr>() {
            let s = ip.to_string();
            if seen.insert(s.clone()) {
                results.push((s, None));
            }
            continue;
        }

        // Hostname
        if !is_safe_destination(token) {
            warnings.push(format!("Skipped '{}', which is not an address, range or hostname.", token));
            continue;
        }

        match lookup_host((token, 0)).await {
            Ok(addrs) => {
                let mut chosen: Option<IpAddr> = None;
                for addr in addrs {
                    let ip = addr.ip();
                    if ip.is_ipv4() {
                        chosen = Some(ip);
                        break;
                    }
                    if chosen.is_none() {
                        chosen = Some(ip);
                    }
                }
                if let Some(ip) = chosen {
                    let s = ip.to_string();
                    if seen.insert(s.clone()) {
                        results.push((s, Some(token.to_string())));
                    }
                } else {
                    warnings.push(format!("No address was found for {}.", token));
                }
            }
            Err(e) => {
                warnings.push(format!("The name {} could not be looked up. {}", token, e));
            }
        }
    }

    if results.is_empty() {
        return Err(if warnings.is_empty() {
            "No valid targets could be resolved.".into()
        } else {
            warnings.join(" ")
        });
    }

    Ok((results, warnings))
}

pub async fn resolve_single_target(target: &str) -> Result<(String, Option<String>), String> {
    let trimmed = target.trim();
    if let Ok(ip) = trimmed.parse::<IpAddr>() {
        return Ok((ip.to_string(), None));
    }
    if !is_safe_destination(trimmed) {
        return Err(format!("Invalid host or IP address: '{}'", trimmed));
    }
    let addrs = lookup_host((trimmed, 0))
        .await
        .map_err(|e| format!("DNS resolution failed for '{}': {}", trimmed, e))?;
    let mut chosen: Option<IpAddr> = None;
    for addr in addrs {
        if addr.ip().is_ipv4() {
            chosen = Some(addr.ip());
            break;
        }
        if chosen.is_none() {
            chosen = Some(addr.ip());
        }
    }
    let ip = chosen.ok_or_else(|| format!("No IP address found for '{}'", trimmed))?;
    Ok((ip.to_string(), Some(trimmed.to_string())))
}

pub fn detect_network_context() -> NetworkContextInfo {
    let local_ip = UdpSocket::bind("0.0.0.0:0")
        .and_then(|sock| {
            sock.connect("8.8.8.8:80")?;
            sock.local_addr()
        })
        .map(|a| a.ip())
        .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));

    let (local_cidr, gateway_guess) = match local_ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            (
                format!("{}.{}.{}.0/24", o[0], o[1], o[2]),
                format!("{}.{}.{}.1", o[0], o[1], o[2]),
            )
        }
        IpAddr::V6(_) => ("192.168.1.0/24".to_string(), "192.168.1.1".to_string()),
    };

    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "surveyor-node".to_string());

    let platform = format!("{} {}", std::env::consts::OS, std::env::consts::ARCH);

    NetworkContextInfo {
        local_ip: local_ip.to_string(),
        local_cidr,
        gateway_guess,
        hostname,
        platform,
    }
}

/// The ARP table, which lists the MAC address that answered for each IP address.
///
/// Routers with proxy ARP (common on Aruba and other controller-based networks)
/// answer for every address in the subnet, used or not. A MAC address listed
/// against several IP addresses is therefore no proof that a host is there.
#[derive(Debug, Default)]
pub struct ArpTable {
    macs: BTreeMap<String, String>,
    shared: BTreeSet<String>,
}

impl ArpTable {
    pub fn parse(text: &str) -> Self {
        static RE: OnceLock<Regex> = OnceLock::new();
        let re = RE.get_or_init(|| {
            Regex::new(r"(\d{1,3}(?:\.\d{1,3}){3})\)?\s+(?:at\s+)?([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})")
                .expect("valid arp regex")
        });

        let mut macs = BTreeMap::new();
        for cap in re.captures_iter(text) {
            let mac = cap[2].replace('-', ":").to_uppercase();
            if mac != "FF:FF:FF:FF:FF:FF" && mac != "00:00:00:00:00:00" {
                macs.insert(cap[1].to_string(), mac);
            }
        }

        let mut seen = BTreeSet::new();
        let shared = macs.values().filter(|m| !seen.insert(m.as_str())).cloned().collect();
        Self { macs, shared }
    }

    pub fn mac(&self, ip: &str) -> Option<&str> {
        self.macs.get(ip).map(String::as_str)
    }

    /// Whether one device answers for several addresses with this MAC address.
    pub fn is_shared(&self, mac: &str) -> bool {
        self.shared.contains(mac)
    }

    /// The MAC address of `ip`, unless another device is answering on its behalf.
    pub fn own_mac(&self, ip: &str) -> Option<&str> {
        self.mac(ip).filter(|m| !self.is_shared(m))
    }
}

pub async fn load_arp_table() -> ArpTable {
    let mut cmd = tokio::process::Command::new("arp");
    cmd.arg("-a");
    configure_silent_command(&mut cmd);

    match tokio::time::timeout(std::time::Duration::from_secs(3), cmd.output()).await {
        Ok(Ok(out)) => ArpTable::parse(&String::from_utf8_lossy(&out.stdout)),
        _ => ArpTable::default(),
    }
}

pub fn lookup_mac_vendor(mac: &str) -> Option<String> {
    let normalized = mac.replace('-', ":").to_uppercase();
    let parts: Vec<&str> = normalized.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let oui = format!("{}:{}:{}", parts[0], parts[1], parts[2]);
    let vendor = match oui.as_str() {
        "00:00:0C" | "00:01:42" | "00:1A:A1" | "F0:29:29" | "70:81:05" => "Cisco Systems",
        "04:18:D6" | "18:E8:29" | "24:5A:4C" | "78:8A:20" | "B4:FB:E4" | "FC:EC:DA" => "Ubiquiti Inc.",
        "00:03:93" | "00:17:F2" | "28:CF:E9" | "3C:06:30" | "A4:83:E7" | "F0:18:98" => "Apple Inc.",
        "00:1B:21" | "00:1E:64" | "34:13:E8" | "48:51:B7" | "8C:8D:28" | "F4:8C:50" => "Intel Corp.",
        "00:14:22" | "18:66:DA" | "B8:AC:6F" | "D4:BE:D9" | "F8:BC:12" => "Dell Inc.",
        "00:0C:29" | "00:50:56" | "00:05:69" => "VMware Virtual",
        "00:15:5D" => "Microsoft Hyper-V",
        "B8:27:EB" | "DC:A6:32" | "E4:5F:01" | "28:CD:C1" => "Raspberry Pi",
        "00:1A:4B" | "3C:D9:2B" | "9C:8E:99" | "D0:BF:9C" => "Hewlett Packard",
        "04:D9:F5" | "1C:87:2C" | "2C:FD:A1" | "70:8B:CD" | "AC:9E:17" => "ASUSTek",
        "00:27:19" | "14:CC:20" | "50:C7:BF" | "B0:BE:76" | "C0:25:E9" => "TP-Link",
        "00:0F:B5" | "20:4E:7F" | "A0:40:A0" | "C4:04:15" => "Netgear",
        "00:E0:4C" | "52:54:00" => "Realtek / QEMU",
        "00:11:32" | "90:09:D0" => "Synology NAS",
        "00:FC:8B" | "44:65:0D" | "FC:A6:67" => "Amazon Technologies",
        "34:3A:20" => "HPE Aruba",
        "3C:5A:B4" | "54:60:09" | "F4:F5:D8" => "Google LLC",
        _ => return None,
    };
    Some(vendor.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn parses_cidr_and_ranges() {
        let (hosts, warnings) = parse_targets("10.0.0.1-3, 192.168.1.0/30").await.unwrap();
        let ips: Vec<&str> = hosts.iter().map(|h| h.0.as_str()).collect();
        assert!(warnings.is_empty());
        assert!(ips.contains(&"10.0.0.1"));
        assert!(ips.contains(&"10.0.0.3"));
        assert!(ips.contains(&"192.168.1.1"));
        assert!(ips.contains(&"192.168.1.2"));
    }

    #[test]
    fn validates_safe_destinations() {
        assert!(is_safe_destination("192.168.1.1"));
        assert!(is_safe_destination("example.com"));
        assert!(!is_safe_destination("1.1.1.1 && calc"));
        assert!(!is_safe_destination("host;rm -rf /"));
    }

    #[test]
    fn resolves_known_vendor_oui() {
        assert_eq!(lookup_mac_vendor("b8-27-eb-11-22-33").as_deref(), Some("Raspberry Pi"));
        assert_eq!(lookup_mac_vendor("00:50:56:AA:BB:CC").as_deref(), Some("VMware Virtual"));
        assert_eq!(lookup_mac_vendor("DE:AD:BE:EF:00:01"), None);
    }

    #[test]
    fn a_mac_that_answers_for_several_addresses_is_not_a_host() {
        let arp = ArpTable::parse(
            "Interface: 203.0.113.50 --- 0xa\n\
             \x20 Internet Address      Physical Address      Type\n\
             \x20 203.0.113.1           02-00-00-00-00-01     dynamic\n\
             \x20 203.0.113.7           02-00-00-00-00-01     dynamic\n\
             \x20 203.0.113.9          02-00-00-00-00-09     dynamic\n",
        );
        assert_eq!(arp.mac("203.0.113.7"), Some("02:00:00:00:00:01"));
        assert_eq!(arp.own_mac("203.0.113.7"), None);
        assert_eq!(arp.own_mac("203.0.113.1"), None);
        assert_eq!(arp.own_mac("203.0.113.9"), Some("02:00:00:00:00:09"));
    }
}
