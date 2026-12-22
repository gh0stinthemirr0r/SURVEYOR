use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PortPreset {
    Quick,
    Top100,
    Top1000,
    Custom { start: u16, end: u16 },
}

impl Default for PortPreset {
    fn default() -> Self {
        Self::Quick
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanConfig {
    pub targets: String,
    #[serde(default)]
    pub port_preset: PortPreset,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
    #[serde(default = "default_concurrency")]
    pub concurrency: usize,
    #[serde(default)]
    pub scan_udp: bool,
    #[serde(default = "default_true")]
    pub service_detection: bool,
    #[serde(default = "default_true")]
    pub tls_inspection: bool,
    #[serde(default = "default_true")]
    pub vuln_scan: bool,
    #[serde(default = "default_true")]
    pub os_detection: bool,
    #[serde(default)]
    pub scan_non_responsive: bool,
}

fn default_timeout_ms() -> u64 {
    650
}
fn default_concurrency() -> usize {
    512
}
fn default_true() -> bool {
    true
}

impl Default for ScanConfig {
    fn default() -> Self {
        Self {
            targets: String::new(),
            port_preset: PortPreset::Quick,
            timeout_ms: default_timeout_ms(),
            concurrency: default_concurrency(),
            scan_udp: false,
            service_detection: true,
            tls_inspection: true,
            vuln_scan: true,
            os_detection: true,
            scan_non_responsive: false,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    Info,
    Low,
    Medium,
    High,
    Critical,
}

impl Severity {
    pub fn as_str(&self) -> &'static str {
        match self {
            Severity::Info => "info",
            Severity::Low => "low",
            Severity::Medium => "medium",
            Severity::High => "high",
            Severity::Critical => "critical",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TlsInfo {
    pub protocol_version: String,
    pub cipher_suite: String,
    pub subject_cn: String,
    pub issuer_cn: String,
    pub not_before: String,
    pub not_after: String,
    pub days_until_expiry: i64,
    pub self_signed: bool,
    pub expired: bool,
    pub grade: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    pub port: u16,
    pub protocol: String,
    pub state: String,
    pub service: String,
    pub product: String,
    pub version: String,
    pub banner: String,
    pub response_time_ms: f64,
    pub tls: Option<TlsInfo>,
    pub headers: BTreeMap<String, String>,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VulnerabilityMatch {
    pub id: String,
    pub title: String,
    pub severity: Severity,
    pub cvss: f32,
    pub port: Option<u16>,
    pub service: String,
    pub description: String,
    pub remediation: String,
    pub exploit_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostScanResult {
    pub ip: String,
    pub hostname: Option<String>,
    pub online: bool,
    pub device_type: String,
    pub os_guess: String,
    pub mac: Option<String>,
    pub vendor: Option<String>,
    pub ttl: Option<u8>,
    pub latency_ms: f64,
    pub packet_loss_pct: f64,
    pub ports: Vec<PortInfo>,
    pub vulnerabilities: Vec<VulnerabilityMatch>,
    pub risk_score: f32,
    pub scanned_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressEvent {
    pub scan_id: String,
    pub stage: String,
    pub current_host: String,
    pub completed_hosts: usize,
    pub total_hosts: usize,
    pub discovered_hosts: usize,
    pub discovered_ports: usize,
    pub progress_pct: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDiscoveredEvent {
    pub scan_id: String,
    pub host: HostScanResult,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCompleteEvent {
    pub scan_id: String,
    pub total_hosts: usize,
    pub online_hosts: usize,
    pub total_ports: usize,
    pub total_vulns: usize,
    pub duration_ms: u64,
    pub cancelled: bool,
    pub warnings: Vec<String>,
    pub results: Vec<HostScanResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficTestConfig {
    pub target: String,
    pub port: Option<u16>,
    pub duration_secs: u64,
    #[serde(default = "default_interval_ms")]
    pub interval_ms: u64,
}

fn default_interval_ms() -> u64 {
    500
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficMetricTick {
    pub target: String,
    pub port: u16,
    pub timestamp_ms: i64,
    pub sequence: u64,
    pub latency_ms: f64,
    pub response_time_ms: f64,
    pub jitter_ms: f64,
    pub packet_loss_pct: f64,
    pub throughput_mbps: f64,
    pub success: bool,
    pub elapsed_secs: f64,
    pub duration_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricStats {
    pub min: f64,
    pub avg: f64,
    pub p95: f64,
    pub max: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficSummary {
    pub target: String,
    pub port: u16,
    pub samples: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub duration_secs: f64,
    pub cancelled: bool,
    pub latency: MetricStats,
    pub response_time: MetricStats,
    pub jitter: MetricStats,
    pub packet_loss: MetricStats,
    pub throughput: MetricStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HopInfo {
    pub hop_number: u8,
    pub ip: Option<String>,
    pub hostname: Option<String>,
    pub rtts_ms: Vec<Option<f64>>,
    pub avg_rtt_ms: Option<f64>,
    pub packet_loss_pct: f64,
    pub timed_out: bool,
    pub is_destination: bool,
    pub asn_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteInfo {
    pub destination: String,
    pub resolved_ip: Option<String>,
    pub hops: Vec<HopInfo>,
    pub destination_reached: bool,
    pub total_hops: usize,
    pub failed_hops: usize,
    pub avg_rtt_ms: f64,
    pub duration_ms: u64,
    pub traced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSnapshot {
    pub id: String,
    pub label: String,
    pub targets: String,
    pub created_at: String,
    pub host_count: usize,
    pub port_count: usize,
    pub vuln_count: usize,
    pub avg_risk: f32,
    pub hosts: Vec<HostScanResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDiff {
    pub ip: String,
    pub hostname: Option<String>,
    pub status: String, // "added" | "removed" | "changed"
    pub os_changed: bool,
    pub previous_os: Option<String>,
    pub current_os: Option<String>,
    pub new_ports: Vec<u16>,
    pub closed_ports: Vec<u16>,
    pub new_services: Vec<String>,
    pub removed_services: Vec<String>,
    pub new_vulns: Vec<String>,
    pub resolved_vulns: Vec<String>,
    pub risk_delta: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffSummary {
    pub total_hosts_changed: usize,
    pub total_new_hosts: usize,
    pub total_missing_hosts: usize,
    pub total_new_ports: usize,
    pub total_closed_ports: usize,
    pub total_new_services: usize,
    pub total_removed_services: usize,
    pub total_new_vulns: usize,
    pub total_resolved_vulns: usize,
    pub risk_delta: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanDiffResult {
    pub baseline_id: String,
    pub baseline_label: String,
    pub baseline_time: String,
    pub target_id: String,
    pub target_label: String,
    pub target_time: String,
    pub host_diffs: Vec<HostDiff>,
    pub summary: DiffSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkContextInfo {
    pub local_ip: String,
    pub local_cidr: String,
    pub gateway_guess: String,
    pub hostname: String,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrometheusStatus {
    pub running: bool,
    pub port: u16,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoShowcasePayload {
    pub hosts: Vec<HostScanResult>,
    pub route: RouteInfo,
    pub baseline_snapshot: ScanSnapshot,
    pub current_snapshot: ScanSnapshot,
    pub diff: ScanDiffResult,
}

#[allow(dead_code)]
#[derive(Debug, thiserror::Error)]
pub enum SurveyorError {
    #[error("Invalid target specification: {0}")]
    InvalidTarget(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Operation failed: {0}")]
    Other(String),
}
