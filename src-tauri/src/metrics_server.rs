use crate::models::PrometheusStatus;
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{watch, RwLock};

#[derive(Debug, Default)]
pub struct PrometheusMetrics {
    pub hosts_discovered: u64,
    pub ports_discovered: u64,
    pub vulns_discovered: u64,
    pub scans_completed: u64,
    pub latency_ms: BTreeMap<String, f64>,
    pub jitter_ms: BTreeMap<String, f64>,
    pub packet_loss_pct: BTreeMap<String, f64>,
    pub throughput_mbps: BTreeMap<String, f64>,
    pub response_time_ms: BTreeMap<String, f64>,
}

impl PrometheusMetrics {
    pub fn render(&self) -> String {
        let mut s = String::with_capacity(1024);
        s.push_str("# HELP surveyor_hosts_discovered Total hosts discovered in latest scan\n");
        s.push_str("# TYPE surveyor_hosts_discovered gauge\n");
        s.push_str(&format!("surveyor_hosts_discovered {}\n", self.hosts_discovered));

        s.push_str("# HELP surveyor_ports_discovered Total open ports in latest scan\n");
        s.push_str("# TYPE surveyor_ports_discovered gauge\n");
        s.push_str(&format!("surveyor_ports_discovered {}\n", self.ports_discovered));

        s.push_str("# HELP surveyor_vulnerabilities_discovered Total findings in latest scan\n");
        s.push_str("# TYPE surveyor_vulnerabilities_discovered gauge\n");
        s.push_str(&format!("surveyor_vulnerabilities_discovered {}\n", self.vulns_discovered));

        s.push_str("# HELP surveyor_scans_completed_total Total completed scans\n");
        s.push_str("# TYPE surveyor_scans_completed_total counter\n");
        s.push_str(&format!("surveyor_scans_completed_total {}\n", self.scans_completed));

        render_gauge_vec(&mut s, "network_latency_ms", "Network latency in ms", &self.latency_ms);
        render_gauge_vec(&mut s, "network_jitter_ms", "Network jitter in ms", &self.jitter_ms);
        render_gauge_vec(&mut s, "network_packet_loss_percent", "Network packet loss %", &self.packet_loss_pct);
        render_gauge_vec(&mut s, "network_throughput_mbps", "Network throughput Mbps", &self.throughput_mbps);
        render_gauge_vec(&mut s, "network_response_time_ms", "Network response time ms", &self.response_time_ms);
        s
    }
}

fn render_gauge_vec(out: &mut String, name: &str, help: &str, map: &BTreeMap<String, f64>) {
    if map.is_empty() {
        return;
    }
    out.push_str(&format!("# HELP {} {}\n# TYPE {} gauge\n", name, help, name));
    for (ep, val) in map {
        let escaped = ep.replace('\\', "\\\\").replace('"', "\\\"");
        out.push_str(&format!("{}{{endpoint=\"{}\"}} {:.4}\n", name, escaped, val));
    }
}

pub struct MetricsServerHandle {
    pub port: u16,
    shutdown_tx: watch::Sender<bool>,
}

impl MetricsServerHandle {
    pub fn status(&self) -> PrometheusStatus {
        PrometheusStatus {
            running: true,
            port: self.port,
            url: format!("http://127.0.0.1:{}/metrics", self.port),
        }
    }

    pub fn stop(self) {
        let _ = self.shutdown_tx.send(true);
    }
}

pub async fn start_metrics_server(
    port: u16,
    metrics: Arc<RwLock<PrometheusMetrics>>,
) -> Result<MetricsServerHandle, String> {
    let addr = format!("127.0.0.1:{}", port);
    let listener = TcpListener::bind(&addr)
        .await
        .map_err(|e| format!("Failed to bind metrics server on {}: {}", addr, e))?;

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        break;
                    }
                }
                accept = listener.accept() => {
                    let Ok((mut socket, _)) = accept else {
                        break;
                    };
                    let metrics_clone = Arc::clone(&metrics);
                    tokio::spawn(async move {
                        let mut buf = [0u8; 1024];
                        let n = socket.read(&mut buf).await.unwrap_or(0);
                        let req = String::from_utf8_lossy(&buf[..n]);
                        let (status_line, content_type, body) = if req.starts_with("GET /health") {
                            ("HTTP/1.1 200 OK", "text/plain", "OK\n".to_string())
                        } else if req.starts_with("GET /metrics") {
                            let rendered = metrics_clone.read().await.render();
                            ("HTTP/1.1 200 OK", "text/plain; version=0.0.4", rendered)
                        } else {
                            ("HTTP/1.1 404 Not Found", "text/plain", "Not Found\n".to_string())
                        };
                        let resp = format!(
                            "{}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            status_line,
                            content_type,
                            body.len(),
                            body
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                    });
                }
            }
        }
    });

    Ok(MetricsServerHandle { port, shutdown_tx })
}
