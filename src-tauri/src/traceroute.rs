use crate::models::{HopInfo, RouteInfo};
use crate::network::{configure_silent_command, is_safe_destination, resolve_single_target};
use chrono::Utc;
use regex::Regex;
use std::net::Ipv4Addr;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};

pub async fn run_traceroute(
    app: AppHandle,
    destination: String,
    max_ttl: u8,
    cancel_flag: Arc<AtomicBool>,
) -> Result<RouteInfo, String> {
    let dest = destination.trim().to_string();
    if !is_safe_destination(&dest) {
        return Err(format!("Invalid destination '{}'", dest));
    }
    cancel_flag.store(false, Ordering::SeqCst);
    let started = Instant::now();
    let resolved_ip = resolve_single_target(&dest).await.ok().map(|(ip, _)| ip);
    let ttl_str = max_ttl.clamp(5, 35).to_string();

    let mut cmd = tokio::process::Command::new(if cfg!(windows) { "tracert" } else { "traceroute" });
    #[cfg(windows)]
    {
        cmd.args(["-d", "-h", &ttl_str, "-w", "800", &dest]);
    }
    #[cfg(not(windows))]
    {
        cmd.args(["-n", "-m", &ttl_str, "-w", "1", &dest]);
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::null());
    configure_silent_command(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start traceroute utility: {}", e))?;

    let mut hops: Vec<HopInfo> = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if cancel_flag.load(Ordering::SeqCst) {
                let _ = child.kill().await;
                break;
            }
            if let Some(mut hop) = parse_tracert_line(&line) {
                if let Some(ref ip) = hop.ip {
                    if let Some(ref target_ip) = resolved_ip {
                        if ip == target_ip {
                            hop.is_destination = true;
                        }
                    }
                    hop.asn_hint = Some(classify_ip_hint(ip));
                }
                let _ = app.emit("surveyor://route-hop", &hop);
                hops.push(hop);
            }
        }
    }

    let _ = child.wait().await;

    let failed_hops = hops.iter().filter(|h| h.timed_out).count();
    let destination_reached = hops.iter().any(|h| h.is_destination)
        || hops.last().map(|h| !h.timed_out).unwrap_or(false);
    let rtt_vals: Vec<f64> = hops.iter().filter_map(|h| h.avg_rtt_ms).collect();
    let avg_rtt_ms = if rtt_vals.is_empty() {
        0.0
    } else {
        (rtt_vals.iter().sum::<f64>() / rtt_vals.len() as f64 * 100.0).round() / 100.0
    };

    Ok(RouteInfo {
        destination: dest,
        resolved_ip,
        total_hops: hops.len(),
        failed_hops,
        destination_reached,
        avg_rtt_ms,
        duration_ms: started.elapsed().as_millis() as u64,
        traced_at: Utc::now().to_rfc3339(),
        hops,
    })
}

pub fn parse_tracert_line(line: &str) -> Option<HopInfo> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    static HOP_RE: OnceLock<Regex> = OnceLock::new();
    static IP_RE: OnceLock<Regex> = OnceLock::new();
    static RTT_RE: OnceLock<Regex> = OnceLock::new();

    let hop_re = HOP_RE.get_or_init(|| Regex::new(r"^(\d{1,2})\s+(.+)$").expect("hop regex"));
    let ip_re = IP_RE.get_or_init(|| Regex::new(r"(\d{1,3}(?:\.\d{1,3}){3})").expect("ip regex"));
    let rtt_re = RTT_RE.get_or_init(|| Regex::new(r"(<1|\d+(?:\.\d+)?)\s*ms|(\*)").expect("rtt regex"));

    let caps = hop_re.captures(trimmed)?;
    let hop_number: u8 = caps[1].parse().ok()?;
    let rest = &caps[2];

    let mut rtts_ms: Vec<Option<f64>> = Vec::new();
    for m in rtt_re.captures_iter(rest) {
        if let Some(num) = m.get(1) {
            let val = if num.as_str() == "<1" {
                0.5
            } else {
                num.as_str().parse::<f64>().unwrap_or(0.0)
            };
            rtts_ms.push(Some(val));
        } else if m.get(2).is_some() {
            rtts_ms.push(None);
        }
        if rtts_ms.len() >= 3 {
            break;
        }
    }

    if rtts_ms.is_empty() {
        return None;
    }

    let ip = ip_re.captures(rest).map(|c| c[1].to_string());
    let timed_out = ip.is_none() && rtts_ms.iter().all(Option::is_none);
    let valid_rtts: Vec<f64> = rtts_ms.iter().copied().flatten().collect();
    let avg_rtt_ms = if valid_rtts.is_empty() {
        None
    } else {
        Some((valid_rtts.iter().sum::<f64>() / valid_rtts.len() as f64 * 100.0).round() / 100.0)
    };
    let loss_count = rtts_ms.iter().filter(|r| r.is_none()).count();
    let packet_loss_pct = ((loss_count as f64 / rtts_ms.len() as f64) * 1000.0).round() / 10.0;

    Some(HopInfo {
        hop_number,
        ip,
        hostname: None,
        rtts_ms,
        avg_rtt_ms,
        packet_loss_pct,
        timed_out,
        is_destination: false,
        asn_hint: None,
    })
}

fn classify_ip_hint(ip: &str) -> String {
    let Ok(addr) = ip.parse::<Ipv4Addr>() else {
        return "Internet".into();
    };
    let o = addr.octets();
    if addr.is_loopback() {
        "This computer"
    } else if addr.is_private() || addr.is_link_local() {
        "Private network"
    } else if o[0] == 100 && (64..128).contains(&o[1]) {
        "Carrier NAT"
    } else if o[..3] == [1, 1, 1] {
        "Cloudflare"
    } else if o[..2] == [8, 8] {
        "Google"
    } else {
        "Internet"
    }
    .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_tracert_lines() {
        let h1 = parse_tracert_line("  1    <1 ms     1 ms     1 ms  192.168.1.1").unwrap();
        assert_eq!(h1.hop_number, 1);
        assert_eq!(h1.ip.as_deref(), Some("192.168.1.1"));
        assert!(!h1.timed_out);
        assert!(h1.avg_rtt_ms.unwrap() < 2.0);

        let h2 = parse_tracert_line("  4     *        *        *     Request timed out.").unwrap();
        assert_eq!(h2.hop_number, 4);
        assert!(h2.timed_out);
        assert_eq!(h2.packet_loss_pct, 100.0);

        let h3 = parse_tracert_line("  6    14 ms     *       16 ms  1.1.1.1").unwrap();
        assert_eq!(h3.ip.as_deref(), Some("1.1.1.1"));
        assert_eq!(h3.avg_rtt_ms, Some(15.0));
    }

    #[test]
    fn names_the_network_a_hop_is_on() {
        assert_eq!(classify_ip_hint("127.0.0.1"), "This computer");
        assert_eq!(classify_ip_hint("172.31.4.1"), "Private network");
        assert_eq!(classify_ip_hint("172.200.4.1"), "Internet");
        assert_eq!(classify_ip_hint("100.101.0.1"), "Carrier NAT");
    }
}
