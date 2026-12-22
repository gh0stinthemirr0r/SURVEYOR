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
        "# Network scan report\n\n\
         - **Created**: {}\n\
         - **Hosts**: {}\n\
         - **Open ports**: {}\n\
         - **Findings**: {}\n\
         - **Average risk**: {:.0} of 100\n\n",
        Utc::now().format("%-d %B %Y at %H:%M UTC"),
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
            md.push_str("| Port | Protocol | Service | Product | Latency |\n|---|---|---|---|---|\n");
            for p in &h.ports {
                md.push_str(&format!(
                    "| {} | {} | {} | {} {} | {:.1} ms |\n",
                    p.port, p.protocol, p.service, p.product, p.version, p.response_time_ms
                ));
            }
            md.push('\n');
        }

        if !h.vulnerabilities.is_empty() {
            md.push_str("### Findings\n\n");
            for v in &h.vulnerabilities {
                md.push_str(&format!(
                    "- **{}** [`{}` CVSS {:.1}] {}  \n  *Fix*: {}\n",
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

const REPORT_CSS: &str = r#"
:root{color-scheme:light;--text:#1b2328;--text-2:#55636b;--line:#dbe1e4;--critical:#a81f1f;--high:#d4622a;--medium:#cfa224;--low:#7b8992}
*{box-sizing:border-box}
body{margin:0;padding:40px 24px 64px;background:#fff;color:var(--text);font:14px/1.5 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:980px;margin:0 auto}
h1{margin:0;font-size:28px;line-height:1.2}
h2{margin:0;font-size:18px}
h3{margin:18px 0 6px;font-size:14px}
p{margin:4px 0}
a{color:inherit}
.lead{margin-top:8px;font-size:16px}
.muted{color:var(--text-2)}
table{width:100%;border-collapse:collapse}
th,td{padding:7px 12px 7px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--text-2);font-size:13px;font-weight:500}
.num{text-align:right}
.overview{margin:28px 0 12px}
section{padding:26px 0 4px;border-top:2px solid var(--text);margin-top:32px;break-inside:avoid-page}
.head{display:flex;justify-content:space-between;gap:24px}
.risk{white-space:nowrap;font-weight:600}
.sev{display:inline-block;width:10px;height:10px;margin-right:7px;border-radius:2px;background:var(--low)}
.critical{background:var(--critical)}.high{background:var(--high)}.medium{background:var(--medium)}
.finding{padding:10px 0;border-bottom:1px solid var(--line);break-inside:avoid}
.finding b{font-weight:600}
@media print{body{padding:0}section{margin-top:20px}*{print-color-adjust:exact}}
"#;

fn risk_class(score: f32) -> (&'static str, &'static str) {
    if score >= 65.0 {
        ("critical", "High risk")
    } else if score >= 30.0 {
        ("medium", "Elevated risk")
    } else {
        ("low", "Low risk")
    }
}

fn severity_label(s: &Severity) -> &'static str {
    match s {
        Severity::Critical => "Critical",
        Severity::High => "High",
        Severity::Medium => "Medium",
        Severity::Low => "Low",
        Severity::Info => "Info",
    }
}

fn count(n: usize, noun: &str) -> String {
    format!("{} {}{}", n, noun, if n == 1 { "" } else { "s" })
}

pub fn render_html(hosts: &[HostScanResult]) -> String {
    let total_ports: usize = hosts.iter().map(|h| h.ports.len()).sum();
    let total_vulns: usize = hosts.iter().map(|h| h.vulnerabilities.len()).sum();
    let urgent: usize = hosts
        .iter()
        .flat_map(|h| &h.vulnerabilities)
        .filter(|v| matches!(v.severity, Severity::Critical | Severity::High))
        .count();

    // Riskiest first: the overview doubles as a to-do list.
    let mut ordered: Vec<&HostScanResult> = hosts.iter().collect();
    ordered.sort_by(|a, b| b.risk_score.total_cmp(&a.risk_score));

    let mut rows = String::new();
    let mut sections = String::new();
    for h in ordered {
        let ip = html_escape(&h.ip);
        let name = html_escape(h.hostname.as_deref().unwrap_or(""));
        let (risk_cls, risk_text) = risk_class(h.risk_score);

        rows.push_str(&format!(
            "<tr><td><a href=\"#h-{ip}\">{ip}</a></td><td>{name}</td><td>{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td><td><span class=\"sev {risk_cls}\"></span>{:.0}</td></tr>",
            html_escape(&h.os_guess),
            h.ports.len(),
            h.vulnerabilities.len(),
            h.risk_score,
        ));

        sections.push_str(&format!(
            "<section id=\"h-{ip}\"><div class=\"head\"><div><h2>{ip}</h2><p class=\"muted\">{}</p></div>\
             <div class=\"risk\"><span class=\"sev {risk_cls}\"></span>{risk_text}, {:.0} of 100</div></div>",
            [name.as_str(), &html_escape(&h.device_type), &html_escape(&h.os_guess)]
                .iter()
                .filter(|s| !s.is_empty())
                .copied()
                .collect::<Vec<_>>()
                .join(", "),
            h.risk_score,
        ));

        if !h.vulnerabilities.is_empty() {
            sections.push_str("<h3>Findings</h3>");
            for v in &h.vulnerabilities {
                sections.push_str(&format!(
                    "<div class=\"finding\"><p><span class=\"sev {}\"></span><b>{}</b></p><p class=\"muted\">{}, CVSS {:.1}, {}</p><p>{}</p><p><b>Fix:</b> {}</p></div>",
                    v.severity.as_str(),
                    html_escape(&v.title),
                    severity_label(&v.severity),
                    v.cvss,
                    html_escape(&v.id),
                    html_escape(&v.description),
                    html_escape(&v.remediation),
                ));
            }
        }

        sections.push_str("<h3>Open ports</h3>");
        if h.ports.is_empty() {
            sections.push_str("<p class=\"muted\">No open ports were found.</p>");
        } else {
            sections.push_str("<table><thead><tr><th>Port</th><th>Service</th><th>Product</th><th>TLS</th><th class=\"num\">Response</th></tr></thead><tbody>");
            for p in &h.ports {
                sections.push_str(&format!(
                    "<tr><td>{}/{}</td><td>{}</td><td>{}</td><td>{}</td><td class=\"num\">{:.1} ms</td></tr>",
                    p.port,
                    html_escape(&p.protocol),
                    html_escape(&p.service),
                    html_escape(format!("{} {}", p.product, p.version).trim()),
                    p.tls
                        .as_ref()
                        .map(|t| format!("Grade {}", html_escape(&t.grade)))
                        .unwrap_or_default(),
                    p.response_time_ms,
                ));
            }
            sections.push_str("</tbody></table>");
        }
        sections.push_str("</section>");
    }

    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"/>\
         <meta name=\"viewport\" content=\"width=device-width\"/>\
         <meta name=\"generator\" content=\"SURVEYOR 2.0\"/>\
         <title>Network scan report</title><style>{}</style></head><body><main>\
         <h1>Network scan report</h1>\
         <p class=\"lead\">{}, {}, {}</p>\
         <p class=\"muted\">Created with Surveyor on {}.</p>\
         <table class=\"overview\"><thead><tr><th>Address</th><th>Name</th><th>System</th><th class=\"num\">Ports</th><th class=\"num\">Findings</th><th>Risk</th></tr></thead><tbody>{}</tbody></table>\
         {}</main></body></html>",
        REPORT_CSS,
        count(hosts.len(), "host"),
        count(total_ports, "open port"),
        if total_vulns == 0 {
            "no known vulnerabilities.".to_string()
        } else {
            format!("{}, {} of them high or critical.", count(total_vulns, "finding"), urgent)
        },
        Utc::now().format("%-d %B %Y at %H:%M UTC"),
        rows,
        sections,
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
        assert!(html.contains("1 host, 0 open ports, no known vulnerabilities."));
    }

    #[test]
    fn html_report_lists_riskiest_host_first() {
        let mut hosts = crate::demo::build_demo_showcase().hosts;
        hosts[0].hostname = Some("<b>gw</b>".into());
        let html = render_html(&hosts);
        assert!(!html.contains("<b>gw</b>"));
        let worst = hosts.iter().max_by(|a, b| a.risk_score.total_cmp(&b.risk_score)).unwrap();
        let first = html.find("<tbody><tr><td><a href=\"#h-").unwrap();
        assert!(html[first..].starts_with(&format!("<tbody><tr><td><a href=\"#h-{}\"", worst.ip)));
    }
}
