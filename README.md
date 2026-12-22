<div align="center">

<img src="src-tauri/icons/icon.png" alt="Surveyor logo" width="92" />

# SURVEYOR

**A network scanner for Windows that maps your devices, finds known vulnerabilities, and shows what changed**

*Built with Rust, Tauri 2, Svelte 5, TypeScript and Three.js.*

<p>
  <a href="https://github.com/gh0stinthemirr0r/SURVEYOR/releases/latest">
    <img src="https://img.shields.io/github/v/release/gh0stinthemirr0r/SURVEYOR?style=flat-square&color=0f6ca0&labelColor=23282c" alt="Latest release" />
  </a>
  <img src="https://img.shields.io/badge/Rust-stable-f74c00?style=flat-square&logo=rust&logoColor=white&labelColor=23282c" alt="Rust" />
  <img src="https://img.shields.io/badge/Tauri-2.0-24c8db?style=flat-square&logo=tauri&logoColor=white&labelColor=23282c" alt="Tauri 2.0" />
  <img src="https://img.shields.io/badge/Svelte-5-ff3e00?style=flat-square&logo=svelte&logoColor=white&labelColor=23282c" alt="Svelte 5" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178c6?style=flat-square&logo=typescript&logoColor=white&labelColor=23282c" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Three.js-WebGL-0f6ca0?style=flat-square&logo=threedotjs&logoColor=white&labelColor=23282c" alt="Three.js" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-0078d4?style=flat-square&logo=windows&logoColor=white&labelColor=23282c" alt="Windows x64" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-55636b?style=flat-square&labelColor=23282c" alt="MIT License" />
  </a>
</p>

<br />

<img src="screenshots/01-network.png" alt="The Network view: a 3D map of 14 hosts above a sortable table" width="100%" />

</div>

---

## Overview

Surveyor scans the addresses you give it, identifies the services and certificates it finds, matches them against known vulnerabilities, and keeps a snapshot of each scan so you can see what changed later.

Results appear in two forms at once: a 3D map for the overall picture, and a table for the detail. Selecting a host in one selects it in the other. The interface follows the Windows light or dark theme.

- **Fast.** Checks 48 addresses at a time. A `/24` with the default ports took about 20 seconds on the network it was tested on.
- **No phantom hosts.** Routers that answer ARP for unused addresses, common on Aruba and other managed networks, do not fill the list with devices that are not there.
- **Private.** Results stay on your computer. There is no account, no cloud service and no usage tracking.

**Contents:** [Screenshots](#screenshots) · [Install](#install) · [Quick start](#quick-start) · [Features](#features) · [How it works](#how-it-works) · [Keyboard shortcuts](#keyboard-shortcuts) · [Limits](#limits) · [Architecture](#architecture) · [Build from source](#build-from-source)

---

## Screenshots

All of these are the Windows app showing its built-in sample network. The performance test is a real measurement of `1.1.1.1`.

### Network
Every host stands on the map as a router, server, database or workstation, grouped by type and wired back to this computer. The plate under each host is coloured only when its risk is elevated or high. The small squares in front are its open ports. Switch to **Plan** for a view from straight above.

![Network view from above](screenshots/07-plan-view.png)

### Host details
Select a host to see its risk score, operating system, hardware vendor, findings with fixes, and open ports. Each port expands to show its banner, HTTP headers and TLS certificate. From here you can test the connection or trace the route.

![Host details](screenshots/02-host-details.png)

### Findings
The same map, with one block per finding stacked on each host and coloured by severity. The table lists every finding, worst first, with filters for severity and known exploits.

![Findings view](screenshots/03-findings.png)

### Changes
Compare any two snapshots. Added, changed and removed hosts are marked on the map, and the table lists ports opened and closed, new and resolved findings, and the change in risk.

![Changes view](screenshots/04-changes.png)

### Performance
Probes a host twice a second and charts latency, response time, jitter, loss and estimated throughput on one shared time axis. Failed probes show as gaps, not zeros.

![Performance view](screenshots/05-performance.png)

### Route
Traces the path to a destination and draws each hop as a column whose height is its round-trip time. The table shows every individual probe, so an unstable hop stands out from a slow one.

![Route view](screenshots/06-route.png)

### Dark theme
![Network view in the dark theme](screenshots/08-dark-theme.png)

### Exported report
The HTML report is a single file that prints cleanly, with the riskiest hosts first.

![HTML report](screenshots/09-html-report.png)

---

## Install

Download from the [**latest release**](https://github.com/gh0stinthemirr0r/SURVEYOR/releases/latest):

| File | Use it when |
| :--- | :--- |
| `SURVEYOR_2.1.0_x64-setup.exe` | You want Surveyor installed with a Start menu entry. Recommended. |
| `surveyor.exe` | You want one portable file that runs without installing. |
| `SHA256SUMS.txt` | You want to check that a download is intact. |

**Requires** 64-bit Windows 10 or 11 with the Microsoft Edge WebView2 Runtime, which Windows 11 and up-to-date Windows 10 already include.

The files are not code-signed, so Windows SmartScreen may warn you the first time. To check a download first, compare its hash with the one in `SHA256SUMS.txt`:

```powershell
Get-FileHash .\SURVEYOR_2.1.0_x64-setup.exe -Algorithm SHA256
```

---

## Quick start

1. Open Surveyor. The target is already filled in with your own network. To look around first, choose **Open sample network**.
2. Change the target if you need to, choose which ports to check, and press **Scan**. Hosts appear as they answer.
3. Select a host on the map or in the table to see its ports, certificates and findings.
4. Scan again later, then open **Changes** to compare the two.
5. Use **Export** to save an HTML, Markdown, CSV or JSON report.

**Targets** can be one or several of these, separated by commas or spaces, up to 512 addresses per scan:

| Type | Example |
| :--- | :--- |
| Address or hostname | `192.168.1.10`, `nas.local` |
| Range | `192.168.1.1-50` or `192.168.1.1-192.168.1.50` |
| CIDR block | `192.168.1.0/24` |

**Scan options**

| Option | Default | What it does |
| :--- | :--- | :--- |
| Ports | Common services (27) | Or the top 100, 1 to 1024, or a custom range of up to 4,096 ports |
| Identify services from their responses | On | Reads banners and HTTP headers to find the product and version |
| Inspect TLS certificates | On | Checks protocol, cipher, issuer, expiry and self-signing, and grades the result |
| Match known vulnerabilities | On | Adds findings and a risk score |
| Estimate operating system | On | Uses TTL, open ports and banners |
| Probe UDP ports 53, 123 and 161 | Off | Checks DNS, NTP and SNMP |
| List addresses that do not respond | Off | Keeps silent addresses in the results |
| Timeout per port | 650 ms | Raise it for slow or distant networks |
| Connections open at once | 512 | One cap for the whole scan. Lower it if your network equipment objects to the traffic |

---

## Features

| Area | Details |
| :--- | :--- |
| **Discovery** | Ping, TCP connect and ARP. Reads TTL and MAC address, and names the hardware vendor from a built-in table (Cisco, Ubiquiti, HPE Aruba, Apple, Intel, Dell, VMware, Hyper-V, Raspberry Pi, Synology and more). |
| **Service identification** | HTTP, HTTPS, SSH, FTP, SMTP, Redis, PostgreSQL, MySQL and VNC. |
| **TLS inspection** | Protocol version, cipher suite, subject, issuer, validity dates, days until expiry, self-signed status and an `A+` to `F` grade. |
| **Findings** | Known flaws in OpenSSH (`CVE-2024-6387`, `CVE-2023-38408`, `CVE-2018-15473`), Apache (`CVE-2021-41773`, `CVE-2020-11984`), nginx (`CVE-2021-23017`), vsftpd (`CVE-2011-2523`) and Exim (`CVE-2019-15846`). Exposed Redis, MongoDB, Elasticsearch, SMB, RDP, Telnet, FTP and VNC. Expired, expiring, self-signed and legacy TLS. |
| **Connection tests** | TCP and HTTP probes twice a second, for 15 seconds to 5 minutes or until stopped. Smoothed jitter (RFC 3550), loss over the last 20 probes, and minimum, average, 95th percentile and maximum. |
| **Route tracing** | Live results from Windows `tracert`, with every probe shown. |
| **Snapshots** | The last 50 scans are kept on your computer and any two can be compared. |
| **Reports** | HTML, Markdown, CSV and JSON. |
| **Prometheus exporter** | Turn it on in **Settings**. Serves `/metrics` and `/health` on `127.0.0.1:2112`, to this computer only. |

---

## How it works

**What counts as a host.** An address is listed when at least one of these is true:

- it sends a real ping reply. "Destination host unreachable" does not count, although Windows reports it as a success.
- it accepts a connection on one of the scanned ports.
- it has a MAC address that belongs to it alone.

The last rule matters on networks with proxy ARP, where the gateway answers ARP for every address in the subnet. Scanners that trust ARP alone report a full subnet of devices. Surveyor ignores a MAC address shared by several addresses, and shows a note above the map when it sees this happening.

**Risk score.** Each host gets 0 to 100, based on its most severe finding, then its other findings and how many ports are open. 30 and above is elevated, 65 and above is high.

**Where data is kept.** Snapshots are in `%APPDATA%\com.surveyor.orbital\scan_history.json`. Delete them in the app under **Changes**, **Manage snapshots**.

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["Svelte 5 + TypeScript"]
    BARS["Header, toolbars, status bar"]
    TABLES["Tables, charts, host details"]
    STATE["store + actions"]
    BARS & TABLES --> STATE
  end

  subgraph THREE["Three.js scene"]
    VIEW["Viewport (camera, picking, labels)"]
    MAP["MapModel"]
    PATH["RouteModel"]
    VIEW --> MAP & PATH
  end

  subgraph RUST["Rust / Tauri 2.0 Backend"]
    SCAN["scanner.rs & network.rs"]
    SVC["service_detect.rs (rustls + x509)"]
    VULN["vuln_db.rs"]
    TRAF["traffic.rs"]
    ROUTE["traceroute.rs"]
    DIFF["history_diff.rs & reports.rs"]
    PROM["metrics_server.rs (/metrics)"]
  end

  UI <-->|"Tauri IPC + Live Events"| RUST
  UI -->|"Hosts, snapshots, hops"| THREE
```

### Project Layout

```text
SURVEYOR/
├── src/
│   ├── App.svelte                       # Layout, shortcuts, which view is showing
│   ├── app.css                          # Light and dark colours, buttons, fields, tables
│   └── lib/
│       ├── api.ts                       # Typed Tauri IPC
│       ├── previewApi.ts                # Stand-in backend for running in a browser
│       ├── previewDemo.ts               # Sample network for the browser preview
│       ├── types.ts                     # TypeScript mirrors of the Rust DTOs
│       ├── actions.ts                   # Everything the interface can do: scan, test, trace, export
│       ├── format.ts, theme.ts          # Shared wording and formatting, theme handling
│       ├── stores/surveyor.svelte.ts    # Application state (Svelte 5 runes)
│       ├── scene/                       # 3D map: viewport, map and route models, labels
│       └── components/                  # Header, toolbars, tables, charts, dialogs
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── lib.rs                       # Tauri command handlers & shared AppState
│       ├── models.rs                    # Serialized DTOs (camelCase)
│       ├── network.rs                   # Target parser, LAN detection, ARP/OUI vendor table
│       ├── scanner.rs                   # Concurrent TCP/UDP scanner, ping and proxy-ARP checks
│       ├── service_detect.rs            # Protocol probes + rustls X.509 TLS inspection
│       ├── vuln_db.rs                   # Embedded CVE & exposure matcher + risk scorer
│       ├── traffic.rs                   # 500 ms connection tester & stats
│       ├── traceroute.rs                # Safe streaming tracert parser
│       ├── history_diff.rs              # Persistent snapshots & diff engine
│       ├── reports.rs                   # HTML / JSON / CSV / Markdown report generator
│       ├── metrics_server.rs            # Pure-Tokio Prometheus /metrics HTTP server
│       └── demo.rs                      # 14-host sample network
├── scripts/
│   ├── generate-icons.mjs               # Draws the app icon as PNG and ICO
│   └── run-no-hash.mjs                  # Junction helper for paths containing '#'
└── screenshots/                         # 1440×900 captures of the app
```

---

## Keyboard Shortcuts

| Key | Action |
| :---: | :--- |
| `1` to `5` | Switch to Network, Findings, Changes, Performance or Route |
| `R` | Fit the map to the window |
| `P` | Switch between 3D and plan |
| `L` | Show or hide labels |
| `H` | Expand the map over the table |
| `Esc` | Close the open dialog or the details panel |

In tables, use the arrow keys to move between rows and `Enter` to select one.

---

## Limits

- Findings come from version banners and exposed ports, matched against the short built-in list above. This is a quick check, not a replacement for a full vulnerability scanner. Distributions often fix a flaw without changing the version number, so confirm a finding before acting on it.
- A device that ignores pings, has none of the scanned ports open and sits behind proxy ARP cannot be seen.
- Scanning 1,024 ports across a whole `/24` takes far longer than the default 27.
- Operating system and device type are estimates.

---

## Build from source

### Prerequisites
- **Rust** (`stable`, `x86_64-pc-windows-msvc`)
- **Visual Studio 2022 Build Tools** with the **Desktop development with C++** workload (and Windows SDK)
- **Node.js** 20 or newer and **pnpm** 9 or newer
- **Microsoft Edge WebView2 Runtime**

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/gh0stinthemirr0r/SURVEYOR.git
cd SURVEYOR

# 2. Install frontend dependencies
pnpm install

# 3. Check types and run the Rust tests
pnpm run check
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Run in development mode
pnpm tauri dev

# 5. Build the release app and installer
pnpm tauri build
```

Release outputs are written to:
- `src-tauri/target/release/surveyor.exe`
- `src-tauri/target/release/bundle/nsis/SURVEYOR_2.1.0_x64-setup.exe`

To work on the interface without the desktop app, run `pnpm dev` and open the address it prints. The browser version uses sample data.

> **Tip**: Because `rustls` is configured with the pure `ring` backend (`default-features = false`), **no CMake or NASM installation is required** to compile on Windows.

---

## Responsible Use

Surveyor is designed for **authorized network administration, infrastructure auditing, diagnostics, and security education**. Only scan, probe, or benchmark hosts and networks you own or have explicit written permission to test.

---

## License

Licensed under the [MIT License](LICENSE) — Copyright © 2026 **Aaron Stovall**.
