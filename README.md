<div align="center">

<img src="src-tauri/icons/icon.png" alt="SURVEYOR Logo" width="92" />

# SURVEYOR

**Orbital Network Intelligence, Service/TLS Inspection & Live 3D Telemetry Studio for Windows**

*Rebuilt from the ground up in Rust, Tauri 2.0, Svelte 5, TypeScript, and Three.js.*

<p>
  <a href="https://github.com/gh0stinthemirr0r/SURVEYOR/releases/latest">
    <img src="https://img.shields.io/badge/release-v2.0.0-00f5b4?style=flat-square&labelColor=080e18" alt="Release v2.0.0" />
  </a>
  <img src="https://img.shields.io/badge/Rust-1.80%2B-f74c00?style=flat-square&logo=rust&logoColor=white&labelColor=080e18" alt="Rust" />
  <img src="https://img.shields.io/badge/Tauri-2.0-24c8db?style=flat-square&logo=tauri&logoColor=white&labelColor=080e18" alt="Tauri 2.0" />
  <img src="https://img.shields.io/badge/Svelte-5-ff3e00?style=flat-square&logo=svelte&logoColor=white&labelColor=080e18" alt="Svelte 5" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178c6?style=flat-square&logo=typescript&logoColor=white&labelColor=080e18" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Three.js-WebGL-00d4ff?style=flat-square&logo=threedotjs&logoColor=white&labelColor=080e18" alt="Three.js" />
  <img src="https://img.shields.io/badge/platform-Windows%20x64-0078d4?style=flat-square&logo=windows&logoColor=white&labelColor=080e18" alt="Windows x64" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-9d6cff?style=flat-square&labelColor=080e18" alt="MIT License" />
  </a>
</p>

<br />

<img src="screenshots/01-topology-galaxy.png" alt="SURVEYOR 3D Topology Galaxy" width="100%" />

</div>

---

## Overview

**SURVEYOR v2** transforms network discovery, port/service auditing, TLS certificate inspection, CVE matching, route tracing, and live connection benchmarking into a **60 fps interactive 3D Obsidian Cartography experience**.

Instead of scrolling through flat text tables, every discovered host, open port, TLS certificate, vulnerability, traceroute hop, and scan diff is rendered directly inside a selective-bloom **Three.js** WebGL universe floating beneath a collapsible glassmorphic **Svelte 5** command HUD — powered by a fully asynchronous, native **Rust + Tauri 2.0** engine.

---

## Visual Tour

### 1. Topology Galaxy — Real-Time 3D Network Constellation
A multi-ring gyroscope **Surveyor Core** anchors a custom GLSL polar radar floor (complete with concentric range rings, azimuth radials, rotating sweep beam, and expanding scan shockwave rings). Discovered hosts orbit in device-typed silhouettes (octahedron routers, dodecahedron servers, cylinder databases, icosahedron workstations), surrounded by spinning port satellites and connected by curved Bezier telemetry arcs with animated packet pulses.

![Topology Galaxy](screenshots/01-topology-galaxy.png)

### 2. Host Inspector & CVE Deep Dive
Click any node in 3D space (or in the left fleet roster) to fly the camera in with a rotating target-lock reticle and open the slide-in **Host Inspector**: circular SVG risk gauge (`0–100`), OS/TTL fingerprinting, ARP MAC vendor resolution, expandable service banners & HTTP headers, X.509 TLS grading (`A+`–`F`), and matched CVEs with CVSS scores, exploitability flags, and remediation guidance.

![Host Inspector](screenshots/02-host-inspector.png)

### 3. Live Telemetry Terrain — Real 500 ms Streaming Metrics
Five parallel scrolling 3D **Spectral Waveform Curtains** — **Latency**, **Response Time**, **Throughput**, **Jitter**, and **Packet Loss** — update live from real async TCP/HTTP probes, paired with a ballistic packet tunnel above the ribbons, inline SVG sparklines, and full `min / avg / p95 / max` summaries.

![Live Telemetry](screenshots/03-live-telemetry.png)

### 4. Route Constellation — 3D Hop-by-Hop Path Analysis
Validates destinations safely and streams live Windows `tracert` hops into parabolic fiber-optic arcs spanning from origin to destination citadel. Pylon height and glow scale proportionally with average RTT; timed-out hops (`* * *`) appear as wireframe amber ghosts, packet loss shifts beacons crimson, and animated tracer pulses race end-to-end.

![Route Constellation](screenshots/04-route-constellation.png)

### 5. Threat & Diff Matrix — Cyber-City Risk & Snapshot Deltas
Switch effortlessly between **Threat City** (host risk, open ports, CVE count, and latency monoliths with pulsing crimson alert rings on high-risk nodes) and **Scan Diff** (persistent snapshot comparisons highlighting newly discovered hosts/ports in emerald, removed entries as wireframe cyan ghosts, and new vulnerabilities in crimson).

![Threat and Diff Matrix](screenshots/05-threat-diff-matrix.png)

---

## Core Capabilities

| Subsystem | Description |
| :--- | :--- |
| **Async Network Scanner** | Parses single IPs, hostnames, IPv4 ranges (`192.168.1.1-50`), CIDR blocks (`/24`, capped safely at 512 hosts), and comma/space lists. Semaphore-bounded Tokio TCP connect scanning (`Quick 27`, `Top 100`, `1–1024`, or custom ranges) plus optional UDP probes (`53`, `123`, `161`). |
| **Discovery & Fingerprinting** | Auto-detects local IPv4, LAN CIDR, and gateway guess; runs silent (`CREATE_NO_WINDOW`) ICMP RTT/TTL checks with OS inference; resolves ARP MAC addresses via a curated OUI vendor table (Cisco, Ubiquiti, Apple, Intel, Dell, VMware, Hyper-V, Raspberry Pi, Synology, and more). |
| **Service Probing & TLS Grading** | Banner-first & active protocol probes (`HTTP/HTTPS`, `SSH`, `FTP`, `SMTP`, `Redis`, `PostgreSQL`, `MySQL`, `VNC`). Real `rustls` (`ring`) + `x509-parser` TLS inspection extracts protocol version, cipher suite, subject/issuer CN, validity dates, self-signed status, days until expiry, and computes a deterministic `A+`–`F` grade. |
| **Vulnerability Posture Engine** | Embedded CVE & security-policy matcher covering legacy OpenSSH (`CVE-2024-6387`, `CVE-2023-38408`, `CVE-2018-15473`), Apache (`CVE-2021-41773`, `CVE-2020-11984`), nginx (`CVE-2021-23017`), vsftpd (`CVE-2011-2523`), Exim (`CVE-2019-15846`), exposed Redis/MongoDB/Elasticsearch/SMB/RDP/Telnet/FTP/VNC, and weak/expired/self-signed TLS certificates. |
| **Live Traffic Telemetry** | Real 500 ms TCP/HTTP probing measuring handshake latency, full response time/TTFB, RFC 3550 smoothed jitter, sliding-window packet loss, and effective throughput with duration presets (`15s`–`5m` or continuous). |
| **Route Tracing** | Injection-safe hostname/IP validation with live line-by-line `tracert` streaming, hop classification, and interactive 3D hop selection. |
| **Snapshots & Scan Diffing** | Persists up to 50 timestamped scan snapshots locally (`scan_history.json`) and computes host, port, service, OS, CVE, and risk-score deltas between any two baselines. |
| **Prometheus Exporter** | Built-in pure-Tokio `/metrics` and `/health` HTTP server (toggleable from Settings, default `127.0.0.1:2112`) exposing live gauges and counters in Prometheus exposition format. |
| **Multi-Format Reporting** | Native save-dialog exports in **HTML** (self-contained Obsidian Cartography audit report), **JSON**, **CSV**, and **Markdown**. |
| **Showcase Fleet Loader** | One-click 14-node enterprise infrastructure fleet with precomputed route hops and historical diff baseline so every 3D mode can be explored immediately offline. |

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["Svelte 5 + TypeScript HUD"]
    CMD["TopCommandBar & LeftTelemetryRail"]
    INSP["HostInspector & Mode Panels"]
    MODES["ModeDock & SettingsExportModal"]
  end

  subgraph THREE["Three.js WebGL Engine"]
    CORE["SurveyorScene (ACES + UnrealBloom + GLSL Radar)"]
    L1["TopologyLayer"]
    L2["TelemetryLayer"]
    L3["RouteLayer"]
    L4["MatrixLayer"]
    CORE --> L1 & L2 & L3 & L4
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
  UI -->|"Reactive State ($state)"| THREE
```

### Project Layout

```text
SURVEYOR/
├── src/
│   ├── App.svelte                       # Main viewport, shortcuts, event wiring
│   ├── app.css                          # Obsidian Cartography design tokens & glass styles
│   └── lib/
│       ├── api.ts                       # Typed Tauri IPC + browser preview fallback
│       ├── previewDemo.ts               # Browser preview dataset for showcase mode
│       ├── types.ts                     # 1:1 TypeScript mirrors of Rust DTOs
│       ├── stores/surveyor.svelte.ts    # Svelte 5 runes central store
│       ├── three/
│       │   ├── SurveyorScene.ts         # Renderer, bloom, GLSL radar shader, starfield, raycaster
│       │   └── modes/                   # Topology, Telemetry, Route & Matrix 3D layers
│       └── components/                  # Glassmorphic HUD panels, modals & projected labels
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── lib.rs                       # Tauri command handlers & shared AppState
│       ├── models.rs                    # Serialized DTOs (camelCase)
│       ├── network.rs                   # Target parser, LAN detection, ARP/OUI vendor table
│       ├── scanner.rs                   # Semaphore async TCP/UDP scanner & ping/OS heuristics
│       ├── service_detect.rs            # Protocol probes + rustls X.509 TLS inspection
│       ├── vuln_db.rs                   # Embedded CVE & exposure matcher + risk scorer
│       ├── traffic.rs                   # Real-time 500 ms telemetry tester & stats
│       ├── traceroute.rs                # Safe streaming tracert parser
│       ├── history_diff.rs              # Persistent snapshots & diff engine
│       ├── reports.rs                   # HTML / JSON / CSV / Markdown report generator
│       ├── metrics_server.rs            # Pure-Tokio Prometheus /metrics HTTP server
│       └── demo.rs                      # 14-node Showcase Fleet generator
├── scripts/
│   ├── generate-icons.mjs               # Procedural PNG/ICO brand icon generator
│   └── run-no-hash.mjs                  # Junction helper for paths containing '#'
└── screenshots/                         # Real 1440×900 WebGL captures
```

---

## Keyboard Shortcuts

| Key | Action |
| :---: | :--- |
| `1` | Switch to **Topology Galaxy** |
| `2` | Switch to **Live Telemetry Terrain** |
| `3` | Switch to **Route Constellation** |
| `4` | Switch to **Threat & Diff Matrix** |
| `R` | Reset 3D camera framing for current mode |
| `H` | Toggle **Zen 3D View** (hide / show HUD) |
| `Esc` | Close open modal or deselect active host |

---

## Download & Installation

Grab the latest compiled Windows x64 binaries from the [**Releases page**](https://github.com/gh0stinthemirr0r/SURVEYOR/releases/latest):

- **`SURVEYOR_2.0.0_x64-setup.exe`** — Recommended Windows NSIS installer (`3.26 MiB`)
- **`surveyor.exe`** — Portable standalone executable (`12.58 MiB`)
- **`SHA256SUMS.txt`** — SHA-256 verification checksums

**Requirements**: Windows 10/11 (x64) with Microsoft Edge WebView2 Runtime (preinstalled on Windows 11 and modern Windows 10).

> **Note**: On launch, SURVEYOR loads the 14-node **Orbital Showcase Fleet** so you can immediately explore all four 3D modes. Enter any IP, hostname, range, or CIDR block (or click your auto-detected LAN chip) and press **Survey** to run a live scan.

---

## Building from Source

### Prerequisites
- **Rust** (`stable`, `x86_64-pc-windows-msvc`)
- **Visual Studio 2022 Build Tools** with the **Desktop development with C++** workload (and Windows SDK)
- **Node.js** 20+ and **pnpm** 9+
- **Microsoft Edge WebView2 Runtime**

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/gh0stinthemirr0r/SURVEYOR.git
cd SURVEYOR

# 2. Install frontend dependencies
pnpm install

# 3. Verify TypeScript, Svelte & Rust tests
pnpm run check
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Run in development mode
pnpm tauri dev

# 5. Build optimized release executable & Windows NSIS installer
pnpm tauri build
```

Release outputs are written to:
- `src-tauri/target/release/surveyor.exe`
- `src-tauri/target/release/bundle/nsis/SURVEYOR_2.0.0_x64-setup.exe`

> **Tip**: Because `rustls` is configured with the pure `ring` backend (`default-features = false`), **no CMake or NASM installation is required** to compile on Windows.

---

## Responsible Use

SURVEYOR is designed for **authorized network administration, infrastructure auditing, diagnostics, and security education**. Only scan, probe, or benchmark hosts and networks you own or have explicit written permission to test.

---

## License

Licensed under the [MIT License](LICENSE) — Copyright © 2026 **Aaron Stovall**.
