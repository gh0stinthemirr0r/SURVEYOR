use crate::metrics_server::PrometheusMetrics;
use crate::models::{MetricStats, TrafficMetricTick, TrafficSummary, TrafficTestConfig};
use crate::network::resolve_single_target;
use chrono::Utc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::RwLock;

pub async fn run_traffic_test(
    app: AppHandle,
    config: TrafficTestConfig,
    cancel_flag: Arc<AtomicBool>,
    metrics: Arc<RwLock<PrometheusMetrics>>,
) -> Result<TrafficSummary, String> {
    cancel_flag.store(false, Ordering::SeqCst);
    let (ip, _) = resolve_single_target(&config.target).await?;
    let port = match config.port {
        Some(p) if p > 0 => p,
        _ => pick_best_port(&ip).await,
    };

    let interval = Duration::from_millis(config.interval_ms.clamp(200, 5000));
    let started = Instant::now();
    let max_duration = if config.duration_secs == 0 {
        None
    } else {
        Some(Duration::from_secs(config.duration_secs))
    };

    let mut latencies: Vec<f64> = Vec::new();
    let mut responses: Vec<f64> = Vec::new();
    let mut jitters: Vec<f64> = Vec::new();
    let mut losses: Vec<f64> = Vec::new();
    let mut throughputs: Vec<f64> = Vec::new();
    let mut recent_outcomes: Vec<bool> = Vec::with_capacity(20);

    let mut prev_latency: Option<f64> = None;
    let mut smoothed_jitter = 0.0f64;
    let mut sequence = 0u64;
    let mut succeeded = 0usize;
    let mut failed = 0usize;

    loop {
        if cancel_flag.load(Ordering::SeqCst) {
            break;
        }
        if let Some(limit) = max_duration {
            if started.elapsed() >= limit {
                break;
            }
        }

        let tick_start = Instant::now();
        sequence += 1;

        let addr = if ip.contains(':') {
            format!("[{}]:{}", ip, port)
        } else {
            format!("{}:{}", ip, port)
        };

        let (ok, lat_ms, resp_ms, thr_mbps) = probe_once(&addr, &config.target, port).await;

        if ok {
            succeeded += 1;
        } else {
            failed += 1;
        }

        recent_outcomes.push(ok);
        if recent_outcomes.len() > 20 {
            recent_outcomes.remove(0);
        }
        let loss_count = recent_outcomes.iter().filter(|&&x| !x).count();
        let packet_loss_pct = (loss_count as f64 / recent_outcomes.len() as f64) * 100.0;

        if ok {
            if let Some(prev) = prev_latency {
                let d = (lat_ms - prev).abs();
                smoothed_jitter += (d - smoothed_jitter) / 16.0;
            }
            prev_latency = Some(lat_ms);
        }

        let tick = TrafficMetricTick {
            target: config.target.clone(),
            port,
            timestamp_ms: Utc::now().timestamp_millis(),
            sequence,
            latency_ms: round2(lat_ms),
            response_time_ms: round2(resp_ms),
            jitter_ms: round2(smoothed_jitter),
            packet_loss_pct: round2(packet_loss_pct),
            throughput_mbps: round2(thr_mbps),
            success: ok,
            elapsed_secs: round2(started.elapsed().as_secs_f64()),
            duration_secs: config.duration_secs,
        };

        if ok {
            latencies.push(tick.latency_ms);
            responses.push(tick.response_time_ms);
            jitters.push(tick.jitter_ms);
            throughputs.push(tick.throughput_mbps);
        }
        losses.push(tick.packet_loss_pct);

        // Push into shared Prometheus gauges
        {
            let mut m = metrics.write().await;
            m.latency_ms.insert(config.target.clone(), tick.latency_ms);
            m.response_time_ms.insert(config.target.clone(), tick.response_time_ms);
            m.jitter_ms.insert(config.target.clone(), tick.jitter_ms);
            m.packet_loss_pct.insert(config.target.clone(), tick.packet_loss_pct);
            m.throughput_mbps.insert(config.target.clone(), tick.throughput_mbps);
        }

        let _ = app.emit("surveyor://traffic-tick", &tick);

        let spent = tick_start.elapsed();
        if spent < interval {
            tokio::time::sleep(interval - spent).await;
        }
    }

    let summary = TrafficSummary {
        target: config.target,
        port,
        samples: sequence as usize,
        succeeded,
        failed,
        duration_secs: round2(started.elapsed().as_secs_f64()),
        cancelled: cancel_flag.load(Ordering::SeqCst),
        latency: calc_stats(&latencies),
        response_time: calc_stats(&responses),
        jitter: calc_stats(&jitters),
        packet_loss: calc_stats(&losses),
        throughput: calc_stats(&throughputs),
    };

    let _ = app.emit("surveyor://traffic-complete", &summary);
    Ok(summary)
}

async fn pick_best_port(ip: &str) -> u16 {
    for port in [443u16, 80, 22, 8080, 8443, 3389, 445, 53] {
        let addr = if ip.contains(':') {
            format!("[{}]:{}", ip, port)
        } else {
            format!("{}:{}", ip, port)
        };
        if matches!(
            tokio::time::timeout(Duration::from_millis(350), TcpStream::connect(&addr)).await,
            Ok(Ok(_))
        ) {
            return port;
        }
    }
    80
}

async fn probe_once(addr: &str, host_hdr: &str, port: u16) -> (bool, f64, f64, f64) {
    let connect_start = Instant::now();
    let Ok(Ok(mut stream)) =
        tokio::time::timeout(Duration::from_millis(1200), TcpStream::connect(addr)).await
    else {
        return (false, 0.0, 0.0, 0.0);
    };

    let lat_ms = connect_start.elapsed().as_secs_f64() * 1000.0;
    let mut total_bytes = 64usize; // SYN/ACK baseline estimate

    if matches!(port, 80 | 8000 | 8080 | 8081 | 3000 | 5000 | 9200) {
        let req = format!(
            "GET / HTTP/1.1\r\nHost: {}\r\nUser-Agent: Surveyor/2.0\r\nConnection: close\r\n\r\n",
            host_hdr
        );
        if stream.write_all(req.as_bytes()).await.is_ok() {
            let mut buf = [0u8; 4096];
            if let Ok(Ok(n)) = tokio::time::timeout(Duration::from_millis(800), stream.read(&mut buf)).await {
                if n > 0 {
                    total_bytes += n;
                }
            }
        }
    } else if port == 22 || port == 21 || port == 25 {
        let mut buf = [0u8; 512];
        if let Ok(Ok(n)) = tokio::time::timeout(Duration::from_millis(400), stream.read(&mut buf)).await {
            total_bytes += n;
        }
    }

    let resp_ms = connect_start.elapsed().as_secs_f64() * 1000.0;
    // If real payload arrived, measure bytes/time; otherwise compute Mathias TCP effective ceiling estimate from RTT (64KB window).
    let throughput_mbps = if total_bytes > 256 {
        let secs = (resp_ms / 1000.0).max(0.0005);
        ((total_bytes as f64 * 8.0) / secs) / 1_000_000.0
    } else {
        let rtt_secs = (lat_ms / 1000.0).max(0.001);
        let estimated = ((65535.0 * 8.0) / rtt_secs) / 1_000_000.0;
        estimated.min(1000.0)
    };

    (true, lat_ms, resp_ms, throughput_mbps)
}

fn calc_stats(vals: &[f64]) -> MetricStats {
    if vals.is_empty() {
        return MetricStats {
            min: 0.0,
            avg: 0.0,
            p95: 0.0,
            max: 0.0,
        };
    }
    let mut sorted = vals.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let sum: f64 = sorted.iter().sum();
    let p95_idx = ((sorted.len() as f64 * 0.95).ceil() as usize)
        .saturating_sub(1)
        .min(sorted.len() - 1);
    MetricStats {
        min: round2(sorted[0]),
        avg: round2(sum / sorted.len() as f64),
        p95: round2(sorted[p95_idx]),
        max: round2(*sorted.last().unwrap_or(&0.0)),
    }
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}
