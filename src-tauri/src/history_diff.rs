use crate::models::{DiffSummary, HostDiff, HostScanResult, ScanDiffResult, ScanSnapshot};
use chrono::Utc;
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use uuid::Uuid;

const MAX_SNAPSHOTS: usize = 50;

pub fn history_file_path(data_dir: &PathBuf) -> PathBuf {
    data_dir.join("scan_history.json")
}

pub fn load_snapshots(data_dir: &PathBuf) -> Vec<ScanSnapshot> {
    let path = history_file_path(data_dir);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<ScanSnapshot>>(&raw).unwrap_or_default()
}

pub fn persist_snapshots(data_dir: &PathBuf, snapshots: &[ScanSnapshot]) -> Result<(), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| format!("Failed to create data dir: {}", e))?;
    let path = history_file_path(data_dir);
    let json = serde_json::to_string_pretty(snapshots)
        .map_err(|e| format!("Failed to serialize history: {}", e))?;
    std::fs::write(&path, json).map_err(|e| format!("Failed to write history file: {}", e))
}

pub fn build_snapshot(label: String, targets: String, hosts: Vec<HostScanResult>) -> ScanSnapshot {
    let host_count = hosts.len();
    let port_count: usize = hosts.iter().map(|h| h.ports.len()).sum();
    let vuln_count: usize = hosts.iter().map(|h| h.vulnerabilities.len()).sum();
    let avg_risk = if host_count > 0 {
        hosts.iter().map(|h| h.risk_score).sum::<f32>() / host_count as f32
    } else {
        0.0
    };
    ScanSnapshot {
        id: Uuid::new_v4().to_string(),
        label,
        targets,
        created_at: Utc::now().to_rfc3339(),
        host_count,
        port_count,
        vuln_count,
        avg_risk,
        hosts,
    }
}

pub fn save_snapshot(data_dir: &PathBuf, snapshot: ScanSnapshot) -> Result<Vec<ScanSnapshot>, String> {
    let mut all = load_snapshots(data_dir);
    all.retain(|s| s.id != snapshot.id);
    all.insert(0, snapshot);
    if all.len() > MAX_SNAPSHOTS {
        all.truncate(MAX_SNAPSHOTS);
    }
    persist_snapshots(data_dir, &all)?;
    Ok(all)
}

pub fn delete_snapshot(data_dir: &PathBuf, id: &str) -> Result<Vec<ScanSnapshot>, String> {
    let mut all = load_snapshots(data_dir);
    all.retain(|s| s.id != id);
    persist_snapshots(data_dir, &all)?;
    Ok(all)
}

pub fn compute_diff(baseline: &ScanSnapshot, target: &ScanSnapshot) -> ScanDiffResult {
    let base_map: BTreeMap<&str, &HostScanResult> =
        baseline.hosts.iter().map(|h| (h.ip.as_str(), h)).collect();
    let targ_map: BTreeMap<&str, &HostScanResult> =
        target.hosts.iter().map(|h| (h.ip.as_str(), h)).collect();

    let mut all_ips: BTreeSet<&str> = BTreeSet::new();
    all_ips.extend(base_map.keys().copied());
    all_ips.extend(targ_map.keys().copied());

    let mut host_diffs: Vec<HostDiff> = Vec::new();
    let mut summary = DiffSummary {
        total_hosts_changed: 0,
        total_new_hosts: 0,
        total_missing_hosts: 0,
        total_new_ports: 0,
        total_closed_ports: 0,
        total_new_services: 0,
        total_removed_services: 0,
        total_new_vulns: 0,
        total_resolved_vulns: 0,
        risk_delta: target.avg_risk - baseline.avg_risk,
    };

    for ip in all_ips {
        match (base_map.get(ip), targ_map.get(ip)) {
            (None, Some(cur)) => {
                let new_ports: Vec<u16> = cur.ports.iter().map(|p| p.port).collect();
                let new_services: Vec<String> = cur
                    .ports
                    .iter()
                    .map(|p| format!("{}:{}", p.port, p.service))
                    .collect();
                let new_vulns: Vec<String> = cur.vulnerabilities.iter().map(|v| v.id.clone()).collect();

                summary.total_new_hosts += 1;
                summary.total_new_ports += new_ports.len();
                summary.total_new_services += new_services.len();
                summary.total_new_vulns += new_vulns.len();

                host_diffs.push(HostDiff {
                    ip: cur.ip.clone(),
                    hostname: cur.hostname.clone(),
                    status: "added".into(),
                    os_changed: false,
                    previous_os: None,
                    current_os: Some(cur.os_guess.clone()),
                    new_ports,
                    closed_ports: Vec::new(),
                    new_services,
                    removed_services: Vec::new(),
                    new_vulns,
                    resolved_vulns: Vec::new(),
                    risk_delta: cur.risk_score,
                });
            }
            (Some(prev), None) => {
                let closed_ports: Vec<u16> = prev.ports.iter().map(|p| p.port).collect();
                let removed_services: Vec<String> = prev
                    .ports
                    .iter()
                    .map(|p| format!("{}:{}", p.port, p.service))
                    .collect();
                let resolved_vulns: Vec<String> =
                    prev.vulnerabilities.iter().map(|v| v.id.clone()).collect();

                summary.total_missing_hosts += 1;
                summary.total_closed_ports += closed_ports.len();
                summary.total_removed_services += removed_services.len();
                summary.total_resolved_vulns += resolved_vulns.len();

                host_diffs.push(HostDiff {
                    ip: prev.ip.clone(),
                    hostname: prev.hostname.clone(),
                    status: "removed".into(),
                    os_changed: false,
                    previous_os: Some(prev.os_guess.clone()),
                    current_os: None,
                    new_ports: Vec::new(),
                    closed_ports,
                    new_services: Vec::new(),
                    removed_services,
                    new_vulns: Vec::new(),
                    resolved_vulns,
                    risk_delta: -prev.risk_score,
                });
            }
            (Some(prev), Some(cur)) => {
                let prev_ports: BTreeSet<u16> = prev.ports.iter().map(|p| p.port).collect();
                let cur_ports: BTreeSet<u16> = cur.ports.iter().map(|p| p.port).collect();
                let new_ports: Vec<u16> = cur_ports.difference(&prev_ports).copied().collect();
                let closed_ports: Vec<u16> = prev_ports.difference(&cur_ports).copied().collect();

                let prev_svcs: BTreeSet<String> = prev
                    .ports
                    .iter()
                    .map(|p| format!("{}:{}", p.port, p.service))
                    .collect();
                let cur_svcs: BTreeSet<String> = cur
                    .ports
                    .iter()
                    .map(|p| format!("{}:{}", p.port, p.service))
                    .collect();
                let new_services: Vec<String> = cur_svcs.difference(&prev_svcs).cloned().collect();
                let removed_services: Vec<String> = prev_svcs.difference(&cur_svcs).cloned().collect();

                let prev_vulns: BTreeSet<String> =
                    prev.vulnerabilities.iter().map(|v| v.id.clone()).collect();
                let cur_vulns: BTreeSet<String> =
                    cur.vulnerabilities.iter().map(|v| v.id.clone()).collect();
                let new_vulns: Vec<String> = cur_vulns.difference(&prev_vulns).cloned().collect();
                let resolved_vulns: Vec<String> =
                    prev_vulns.difference(&cur_vulns).cloned().collect();

                let os_changed = prev.os_guess != cur.os_guess;
                let has_change = os_changed
                    || !new_ports.is_empty()
                    || !closed_ports.is_empty()
                    || !new_services.is_empty()
                    || !removed_services.is_empty()
                    || !new_vulns.is_empty()
                    || !resolved_vulns.is_empty();

                if has_change {
                    summary.total_hosts_changed += 1;
                    summary.total_new_ports += new_ports.len();
                    summary.total_closed_ports += closed_ports.len();
                    summary.total_new_services += new_services.len();
                    summary.total_removed_services += removed_services.len();
                    summary.total_new_vulns += new_vulns.len();
                    summary.total_resolved_vulns += resolved_vulns.len();

                    host_diffs.push(HostDiff {
                        ip: cur.ip.clone(),
                        hostname: cur.hostname.clone().or_else(|| prev.hostname.clone()),
                        status: "changed".into(),
                        os_changed,
                        previous_os: Some(prev.os_guess.clone()),
                        current_os: Some(cur.os_guess.clone()),
                        new_ports,
                        closed_ports,
                        new_services,
                        removed_services,
                        new_vulns,
                        resolved_vulns,
                        risk_delta: cur.risk_score - prev.risk_score,
                    });
                }
            }
            (None, None) => {}
        }
    }

    ScanDiffResult {
        baseline_id: baseline.id.clone(),
        baseline_label: baseline.label.clone(),
        baseline_time: baseline.created_at.clone(),
        target_id: target.id.clone(),
        target_label: target.label.clone(),
        target_time: target.created_at.clone(),
        host_diffs,
        summary,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{PortInfo, Severity, VulnerabilityMatch};

    fn dummy_host(ip: &str, ports: Vec<u16>, vulns: Vec<&str>) -> HostScanResult {
        HostScanResult {
            ip: ip.into(),
            hostname: Some(format!("node-{}.local", ip.replace('.', "-"))),
            online: true,
            device_type: "server".into(),
            os_guess: "Linux".into(),
            mac: None,
            vendor: None,
            ttl: Some(64),
            latency_ms: 4.2,
            packet_loss_pct: 0.0,
            ports: ports
                .into_iter()
                .map(|p| PortInfo {
                    port: p,
                    protocol: "tcp".into(),
                    state: "open".into(),
                    service: "svc".into(),
                    product: String::new(),
                    version: String::new(),
                    banner: String::new(),
                    response_time_ms: 2.0,
                    tls: None,
                    headers: BTreeMap::new(),
                    category: "service".into(),
                })
                .collect(),
            vulnerabilities: vulns
                .into_iter()
                .map(|id| VulnerabilityMatch {
                    id: id.into(),
                    title: id.into(),
                    severity: Severity::High,
                    cvss: 7.5,
                    port: None,
                    service: "svc".into(),
                    description: String::new(),
                    remediation: String::new(),
                    exploit_available: false,
                })
                .collect(),
            risk_score: 25.0,
            scanned_at: Utc::now().to_rfc3339(),
        }
    }

    #[test]
    fn computes_added_removed_and_changed_hosts() {
        let base = build_snapshot(
            "Baseline".into(),
            "10.0.0.0/24".into(),
            vec![
                dummy_host("10.0.0.1", vec![22, 80], vec!["CVE-1"]),
                dummy_host("10.0.0.2", vec![443], vec![]),
            ],
        );
        let cur = build_snapshot(
            "Current".into(),
            "10.0.0.0/24".into(),
            vec![
                dummy_host("10.0.0.1", vec![22, 443], vec!["CVE-2"]),
                dummy_host("10.0.0.3", vec![6379], vec!["CVE-3"]),
            ],
        );
        let diff = compute_diff(&base, &cur);
        assert_eq!(diff.summary.total_new_hosts, 1);
        assert_eq!(diff.summary.total_missing_hosts, 1);
        assert_eq!(diff.summary.total_hosts_changed, 1);
        assert_eq!(diff.summary.total_new_ports, 2);
        assert_eq!(diff.summary.total_closed_ports, 2);
        assert_eq!(diff.summary.total_new_vulns, 2);
        assert_eq!(diff.summary.total_resolved_vulns, 1);
    }
}
