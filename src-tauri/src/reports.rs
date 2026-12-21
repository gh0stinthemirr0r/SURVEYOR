use crate::models::{HostScanResult, Severity};
use chrono::Utc;
use std::path::Path;

pub fn export_report(
    hosts: &[HostScanResult],
    format: &str,
    output_path: &str,
) -> Result<String, String> {
    let content = match format.to_lowercase().as_str() {
        "json" => render_json(hosts)?,
        "csv" => render_csv(hosts),
        "md" | "markdown" => render_markdown(hosts),
        "html" => render_html(hosts),
        other => return Err(format!("Unsupported export format: '{}'", other)),
    };

    let path = Path::new(output_path);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create output directory: {}", e))?;
        }
    }
    std::fs::write(path, content).map_err(|e| format!("Failed to write report: {}", e))?;
    Ok(output_path.to_string())
}

pub fn render_json(hosts: &[HostScanResult]) -> Result<String, String> {
    serde_json::to_string_pretty(&serde_json::json!({
        "generator": "SURVEYOR 2.0",
        "generatedAt": Utc::now().to_rfc3339(),
        "hostCount": hosts.len(),
        "hosts": hosts,
    }))
    .map_err(|e| format!("JSON serialization error: {}", e))
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

pub fn render_csv(hosts: &[HostScanResult]) -> String {
    let mut out = String::from(
        "IP,Hostname,Status,DeviceType,OS,MAC,Vendor,LatencyMs,PacketLossPct,OpenPorts,Services,Vulnerabilities,RiskScore,ScannedAt\n",
    );
    for h in hosts {
        let ports = h
            .ports
            .iter()
            .map(|p| format!("{}/{}", p.port, p.protocol))
            .collect::<Vec<_>>()
            .join("; ");
        let svcs = h
            .ports
            .iter()
            .map(|p| {
                let detail = if !p.version.is_empty() {
                    format!("{} {}", p.product, p.version)
                } else if !p.product.is_empty() {
                    p.product.clone()
                } else {
                    p.service.clone()
                };
                format!("{}:{}", p.port, detail.trim())
            })
            .collect::<Vec<_>>()
            .join("; ");
        let vulns = h
            .vulnerabilities
            .iter()
            .map(|v| format!("{} ({:.1})", v.id, v.cvss))
            .collect::<Vec<_>>()
            .join("; ");

        let row = [
            h.ip.clone(),
            h.hostname.clone().unwrap_or_default(),
            if h.online { "online" } else { "offline" }.to_string(),
            h.device_type.clone(),
            h.os_guess.clone(),
            h.mac.clone().unwrap_or_default(),
            h.vendor.clone().unwrap_or_default(),
            format!("{:.2}", h.latency_ms),
            format!("{:.2}", h.packet_loss_pct),
            ports,
            svcs,
            vulns,
            format!("{:.1}", h.risk_score),
            h.scanned_at.clone(),
        ];
        out.push_str(
            &row.iter()
                .map(|c| csv_escape(c))
                .collect::<Vec<_>>()
                .join(","),
        );
        out.push('\n');
    }
    out
}

pub fn render_markdown(hosts: &[HostScanResult]) -> String {
    let total_ports: usize = hosts.iter().map(|h| h.ports.len()).sum();
    let total_vulns: usize = hosts.iter().map(|h| h.vulnerabilities.len()).sum();
    let avg_risk = if hosts.is_empty() {
        0.0
    } else {
        hosts.iter().map(|h| h.risk_score).sum::<f32>() / hosts.len() as f32
    };

    let mut md = format!(
        "# SURVEYOR Network Intelligence Report\n\n\
         - **Generated**: `{}`\n\
         - **Hosts Surveyed**: `{}`\n\
         - **Open Ports**: `{}`\n\
         - **Findings**: `{}`\n\
         - **Mean Risk Index**: `{:.1} / 100`\n\n",
        Utc::now().to_rfc3339(),
        hosts.len(),
        total_ports,
        total_vulns,
        avg_risk
    );

    for h in hosts {
        md.push_str(&format!(
            "## {} {}\n\n\
             - **Type / OS**: `{}` / `{}`\n\
             - **Latency**: `{:.2} ms` | **Risk**: `{:.1}`\n",
            h.ip,
            h.hostname
                .as_deref()
                .map(|n| format!("(`{}`)", n))
                .unwrap_or_default(),
            h.device_type,
            h.os_guess,
            h.latency_ms,
            h.risk_score
        ));
        if let Some(mac) = &h.mac {
            md.push_str(&format!(
                "- **MAC**: `{}` {}\n",
                mac,
                h.vendor.as_deref().unwrap_or("")
            ));
        }
        md.push('\n');

        if !h.ports.is_empty() {
            md.push_str("| Port | Proto | Service | Product / Version | RTT |\n|---|---|---|---|---|\n");
            for p in &h.ports {
                md.push_str(&format!(
                    "| {} | {} | {} | {} {} | {:.1} ms |\n",
                    p.port, p.protocol, p.service, p.product, p.version, p.response_time_ms
                ));
            }
            md.push('\n');
        }

        if !h.vulnerabilities.is_empty() {
            md.push_str("### Security Findings\n\n");
            for v in &h.vulnerabilities {
                md.push_str(&format!(
                    "- **{}** [`{}` CVSS {:.1}] — {}  \n  *Remediation*: {}\n",
                    v.id,
                    v.severity.as_str().to_uppercase(),
                    v.cvss,
                    v.title,
                    v.remediation
                ));
            }
            md.push('\n');
        }
    }
    md
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn render_html(hosts: &[HostScanResult]) -> String {
    let total_ports: usize = hosts.iter().map(|h| h.ports.len()).sum();
    let total_vulns: usize = hosts.iter().map(|h| h.vulnerabilities.len()).sum();
    let critical_count: usize = hosts
        .iter()
        .flat_map(|h| &h.vulnerabilities)
        .filter(|v| matches!(v.severity, Severity::Critical | Severity::High))
        .count();

    let mut cards = String::new();
    for h in hosts {
        let risk_color = if h.risk_score >= 65.0 {
            "#ff3b6b"
        } else if h.risk_score >= 30.0 {
            "#ffb020"
        } else {
            "#00f5b4"
        };

        let mut port_rows = String::new();
        for p in &h.ports {
            let tls_badge = p
                .tls
                .as_ref()
                .map(|t| format!("<span class=\"pill cyan\">TLS {}</span>", html_escape(&t.grade)))
                .unwrap_or_default();
            port_rows.push_str(&format!(
                "<tr><td class=\"mono accent\">{}</td><td>{}</td><td>{} {}</td><td>{} {}</td><td class=\"mono\">{:.1} ms</td></tr>",
                p.port,
                html_escape(&p.protocol.to_uppercase()),
                html_escape(&p.service),
                tls_badge,
                html_escape(&p.product),
                html_escape(&p.version),
                p.response_time_ms
            ));
        }

        let mut vuln_items = String::new();
        for v in &h.vulnerabilities {
            let sev_cls = v.severity.as_str();
            vuln_items.push_str(&format!(
                "<div class=\"vuln {}\"><div class=\"vuln-head\"><span class=\"mono\">{}</span><span>{}</span><span class=\"pill {}\">{} {:.1}</span></div><p>{}</p><p class=\"rem\">Remediation: {}</p></div>",
                sev_cls,
                html_escape(&v.id),
                html_escape(&v.title),
                sev_cls,
                sev_cls.to_uppercase(),
                v.cvss,
                html_escape(&v.description),
                html_escape(&v.remediation)
            ));
        }

        cards.push_str(&format!(
            "<section class=\"host-card\">\
              <div class=\"host-head\">\
                <div><h2 class=\"mono\">{}</h2><div class=\"sub\">{} • {} • {}</div></div>\
                <div class=\"risk\" style=\"border-color:{};color:{}\">RISK {:.0}</div>\
              </div>\
              {}\
              {}\
            </section>",
            html_escape(&h.ip),
            html_escape(h.hostname.as_deref().unwrap_or("no-ptr")),
            html_escape(&h.device_type),
            html_escape(&h.os_guess),
            risk_color,
            risk_color,
            h.risk_score,
            if port_rows.is_empty() {
                "<p class=\"muted\">No open ports recorded.</p>".to_string()
            } else {
                format!(
                    "<table><thead><tr><th>Port</th><th>Proto</th><th>Service</th><th>Version</th><th>RTT</th></tr></thead><tbody>{}</tbody></table>",
                    port_rows
                )
            },
            if vuln_items.is_empty() {
                String::new()
            } else {
                format!("<div class=\"vulns\">{}</div>", vuln_items)
            }
        ));
    }

    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"/>\
        <title>SURVEYOR // Intelligence Report</title>\
        <style>\
        body{{background:#05070c;color:#e6f4f1;font-family:'Segoe UI',system-ui,sans-serif;margin:0;padding:36px;}}\
        .wrap{{max-width:1100px;margin:0 auto;}}\
        header{{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1px solid rgba(0,245,180,.2);padding-bottom:20px;margin-bottom:28px;}}\
        h1{{margin:0;letter-spacing:.18em;color:#00f5b4;font-size:26px;}}\
        .kpis{{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:28px;}}\
        .kpi{{background:rgba(12,18,30,.9);border:1px solid rgba(0,245,180,.18);border-radius:12px;padding:18px;}}\
        .kpi .l{{font-size:11px;letter-spacing:.12em;color:#7da0ad;text-transform:uppercase;}}\
        .kpi .v{{font-size:28px;font-weight:700;margin-top:6px;font-family:monospace;color:#00f5b4;}}\
        .host-card{{background:rgba(10,16,28,.9);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:20px;margin-bottom:18px;}}\
        .host-head{{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;}}\
        .host-head h2{{margin:0;font-size:18px;color:#eaf9f6;}}\
        .sub{{font-size:12px;color:#7da0ad;margin-top:3px;}}\
        .risk{{border:1px solid;border-radius:999px;padding:4px 12px;font-family:monospace;font-size:12px;font-weight:700;}}\
        table{{width:100%;border-collapse:collapse;font-size:13px;}}\
        th{{text-align:left;color:#6c93a3;font-size:11px;text-transform:uppercase;padding:8px;border-bottom:1px solid rgba(255,255,255,.08);}}\
        td{{padding:8px;border-bottom:1px solid rgba(255,255,255,.04);}}\
        .mono{{font-family:ui-monospace,Consolas,monospace;}}\
        .accent{{color:#00f5b4;}}\
        .vulns{{margin-top:14px;display:grid;gap:8px;}}\
        .vuln{{background:rgba(255,59,107,.06);border-left:3px solid #ff3b6b;padding:10px 14px;border-radius:6px;font-size:12px;}}\
        .vuln.medium{{background:rgba(255,176,32,.07);border-color:#ffb020;}}\
        .vuln.low{{background:rgba(0,212,255,.07);border-color:#00d4ff;}}\
        .vuln-head{{display:flex;justify-content:space-between;gap:12px;font-weight:600;margin-bottom:4px;}}\
        .vuln p{{margin:2px 0;color:#b9d2d9;}}\
        .rem{{color:#7ef5d1!important;}}\
        .pill{{font-size:10px;padding:2px 7px;border-radius:999px;font-family:monospace;background:rgba(255,255,255,.08);}}\
        .pill.critical,.pill.high{{background:rgba(255,59,107,.2);color:#ff7b9a;}}\
        .pill.medium{{background:rgba(255,176,32,.2);color:#ffc966;}}\
        .pill.cyan{{background:rgba(0,212,255,.16);color:#6fe4ff;}}\
        .muted{{color:#6b8794;font-size:13px;}}\
        </style></head><body><div class=\"wrap\">\
        <header><div><h1>SURVEYOR</h1><div class=\"sub\">Orbital Network Intelligence Report</div></div>\
        <div class=\"sub mono\">{}</div></header>\
        <div class=\"kpis\">\
          <div class=\"kpi\"><div class=\"l\">Hosts</div><div class=\"v\">{}</div></div>\
          <div class=\"kpi\"><div class=\"l\">Open Ports</div><div class=\"v\">{}</div></div>\
          <div class=\"kpi\"><div class=\"l\">Findings</div><div class=\"v\">{}</div></div>\
          <div class=\"kpi\"><div class=\"l\">High / Critical</div><div class=\"v\" style=\"color:#ff3b6b\">{}</div></div>\
        </div>{}\
        </div></body></html>",
        Utc::now().to_rfc3339(),
        hosts.len(),
        total_ports,
        total_vulns,
        critical_count,
        cards
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_csv_and_html_safely() {
        let host = HostScanResult {
            ip: "10.0.0.5".into(),
            hostname: Some("api.internal".into()),
            online: true,
            device_type: "server".into(),
            os_guess: "Linux".into(),
            mac: None,
            vendor: None,
            ttl: Some(64),
            latency_ms: 3.1,
            packet_loss_pct: 0.0,
            ports: vec![],
            vulnerabilities: vec![],
            risk_score: 0.0,
            scanned_at: "2026-01-01T00:00:00Z".into(),
        };
        let csv = render_csv(&[host.clone()]);
        assert!(csv.contains("10.0.0.5,api.internal"));
        let html = render_html(&[host]);
        assert!(html.contains("SURVEYOR"));
        assert!(html.contains("10.0.0.5"));
    }
}
