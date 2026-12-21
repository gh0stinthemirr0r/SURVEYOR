mod demo;
mod history_diff;
mod metrics_server;
mod models;
mod network;
mod reports;
mod scanner;
mod service_detect;
mod traceroute;
mod traffic;
mod vuln_db;

use metrics_server::{start_metrics_server, MetricsServerHandle, PrometheusMetrics};
use models::{
    DemoShowcasePayload, HostScanResult, NetworkContextInfo, PortPreset, PrometheusStatus,
    RouteInfo, ScanCompleteEvent, ScanConfig, ScanDiffResult, ScanSnapshot, TrafficSummary,
    TrafficTestConfig,
};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use tokio::sync::{Mutex, RwLock};

pub struct AppState {
    scan_cancel: Arc<AtomicBool>,
    traffic_cancel: Arc<AtomicBool>,
    route_cancel: Arc<AtomicBool>,
    latest_hosts: Arc<RwLock<Vec<HostScanResult>>>,
    metrics: Arc<RwLock<PrometheusMetrics>>,
    metrics_server: Arc<Mutex<Option<MetricsServerHandle>>>,
    data_dir: PathBuf,
}

#[tauri::command]
fn get_network_context() -> NetworkContextInfo {
    network::detect_network_context()
}

#[tauri::command]
async fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    config: ScanConfig,
) -> Result<ScanCompleteEvent, String> {
    let res = scanner::run_network_scan(Some(app), config, Arc::clone(&state.scan_cancel)).await?;
    *state.latest_hosts.write().await = res.results.clone();
    {
        let mut m = state.metrics.write().await;
        m.hosts_discovered = res.online_hosts as u64;
        m.ports_discovered = res.total_ports as u64;
        m.vulns_discovered = res.total_vulns as u64;
        m.scans_completed += 1;
    }
    Ok(res)
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.scan_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn analyze_endpoint(
    state: State<'_, AppState>,
    target: String,
    port_preset: Option<PortPreset>,
) -> Result<HostScanResult, String> {
    let (ip, hostname) = network::resolve_single_target(&target).await?;
    let arp = network::load_arp_table().await;
    let ports = scanner::expand_ports(&port_preset.unwrap_or(PortPreset::Top100));
    let cfg = ScanConfig {
        targets: target,
        port_preset: PortPreset::Top100,
        scan_non_responsive: true,
        ..Default::default()
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let host = scanner::scan_single_host(&ip, hostname, &ports, &cfg, &arp, cancel).await;

    let mut latest = state.latest_hosts.write().await;
    if let Some(existing) = latest.iter_mut().find(|h| h.ip == host.ip) {
        *existing = host.clone();
    } else {
        latest.push(host.clone());
    }
    Ok(host)
}

#[tauri::command]
async fn start_traffic_test(
    app: AppHandle,
    state: State<'_, AppState>,
    config: TrafficTestConfig,
) -> Result<TrafficSummary, String> {
    traffic::run_traffic_test(
        app,
        config,
        Arc::clone(&state.traffic_cancel),
        Arc::clone(&state.metrics),
    )
    .await
}

#[tauri::command]
fn stop_traffic_test(state: State<'_, AppState>) {
    state.traffic_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn trace_route(
    app: AppHandle,
    state: State<'_, AppState>,
    destination: String,
    max_ttl: Option<u8>,
) -> Result<RouteInfo, String> {
    traceroute::run_traceroute(
        app,
        destination,
        max_ttl.unwrap_or(20),
        Arc::clone(&state.route_cancel),
    )
    .await
}

#[tauri::command]
fn cancel_trace_route(state: State<'_, AppState>) {
    state.route_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn list_scan_history(state: State<'_, AppState>) -> Vec<ScanSnapshot> {
    history_diff::load_snapshots(&state.data_dir)
}

#[tauri::command]
async fn save_scan_snapshot(
    state: State<'_, AppState>,
    label: String,
    targets: String,
    hosts: Option<Vec<HostScanResult>>,
) -> Result<Vec<ScanSnapshot>, String> {
    let data = match hosts {
        Some(h) => h,
        None => state.latest_hosts.read().await.clone(),
    };
    let snap = history_diff::build_snapshot(label, targets, data);
    history_diff::save_snapshot(&state.data_dir, snap)
}

#[tauri::command]
fn delete_scan_snapshot(state: State<'_, AppState>, id: String) -> Result<Vec<ScanSnapshot>, String> {
    history_diff::delete_snapshot(&state.data_dir, &id)
}

#[tauri::command]
fn compute_scan_diff(
    state: State<'_, AppState>,
    baseline_id: String,
    target_id: String,
) -> Result<ScanDiffResult, String> {
    let all = history_diff::load_snapshots(&state.data_dir);
    let baseline = all
        .iter()
        .find(|s| s.id == baseline_id)
        .ok_or_else(|| "Baseline snapshot not found".to_string())?;
    let target = all
        .iter()
        .find(|s| s.id == target_id)
        .ok_or_else(|| "Target snapshot not found".to_string())?;
    Ok(history_diff::compute_diff(baseline, target))
}

#[tauri::command]
async fn export_report(
    state: State<'_, AppState>,
    format: String,
    output_path: String,
    hosts: Option<Vec<HostScanResult>>,
) -> Result<String, String> {
    let data = match hosts {
        Some(h) => h,
        None => state.latest_hosts.read().await.clone(),
    };
    reports::export_report(&data, &format, &output_path)
}

#[tauri::command]
async fn toggle_metrics_server(
    state: State<'_, AppState>,
    enable: bool,
    port: Option<u16>,
) -> Result<PrometheusStatus, String> {
    let mut guard = state.metrics_server.lock().await;
    if let Some(existing) = guard.take() {
        existing.stop();
    }
    if enable {
        let p = port.unwrap_or(2112);
        let handle = start_metrics_server(p, Arc::clone(&state.metrics)).await?;
        let status = handle.status();
        *guard = Some(handle);
        Ok(status)
    } else {
        let p = port.unwrap_or(2112);
        Ok(PrometheusStatus {
            running: false,
            port: p,
            url: format!("http://127.0.0.1:{}/metrics", p),
        })
    }
}

#[tauri::command]
async fn get_metrics_status(state: State<'_, AppState>) -> Result<PrometheusStatus, String> {
    let guard = state.metrics_server.lock().await;
    if let Some(handle) = guard.as_ref() {
        Ok(handle.status())
    } else {
        Ok(PrometheusStatus {
            running: false,
            port: 2112,
            url: "http://127.0.0.1:2112/metrics".into(),
        })
    }
}

#[tauri::command]
async fn load_demo_showcase(state: State<'_, AppState>) -> Result<DemoShowcasePayload, String> {
    let payload = demo::build_demo_showcase();
    *state.latest_hosts.write().await = payload.hosts.clone();
    {
        let mut m = state.metrics.write().await;
        m.hosts_discovered = payload.hosts.len() as u64;
        m.ports_discovered = payload.hosts.iter().map(|h| h.ports.len() as u64).sum();
        m.vulns_discovered = payload.hosts.iter().map(|h| h.vulnerabilities.len() as u64).sum();
    }
    let _ = history_diff::save_snapshot(&state.data_dir, payload.baseline_snapshot.clone());
    let _ = history_diff::save_snapshot(&state.data_dir, payload.current_snapshot.clone());
    Ok(payload)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("./surveyor-data"));
            app.manage(AppState {
                scan_cancel: Arc::new(AtomicBool::new(false)),
                traffic_cancel: Arc::new(AtomicBool::new(false)),
                route_cancel: Arc::new(AtomicBool::new(false)),
                latest_hosts: Arc::new(RwLock::new(Vec::new())),
                metrics: Arc::new(RwLock::new(PrometheusMetrics::default())),
                metrics_server: Arc::new(Mutex::new(None)),
                data_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_network_context,
            start_scan,
            cancel_scan,
            analyze_endpoint,
            start_traffic_test,
            stop_traffic_test,
            trace_route,
            cancel_trace_route,
            list_scan_history,
            save_scan_snapshot,
            delete_scan_snapshot,
            compute_scan_diff,
            export_report,
            toggle_metrics_server,
            get_metrics_status,
            load_demo_showcase,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
