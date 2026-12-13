<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/icon-light.png" />
    <img src="assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;label=%E2%98%85&amp;color=08C" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;color=2EA043" alt="Latest Release" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/downloads/elviscjn-cjn/antigravity-context-viewer/total?style=flat&amp;color=08C" alt="Total Downloads" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
</p>

<p align="center">
  <sub>
    <a href="README.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Every context window, token, and quota in Antigravity—at a glance.</h2>

<p align="center">
  Native context monitoring, model quota boards, speed benchmarks, usage analytics, and settings extensions for the Antigravity desktop client.<br />
  Zero external dependencies. Supports both persistent installation and non-destructive runtime injection.
</p>

<h3 align="center">
  <a href="#-quick-start"><ins>Quick Start</ins></a>
  &nbsp;·&nbsp;
  <a href="#-one-click-install-for-ai-agents"><ins>AI One-Click Install</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Download Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/hero.webp" alt="Antigravity Context Viewer detailed context and usage overview" width="960" />
</p>

## Features

<table>
<tr>
<td width="46%" valign="middle">

### Session Panel & Per-Model Context Budgets

Inspect token composition, latency, trends, and execution traces in one place with preset or custom layouts. Configure per-model context budgets, clearly separate saved targets from active server limits, and follow context compaction in a dedicated tab.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-context.webp" alt="Session Panel, per-model context budgets, and compaction progress demo" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Usage Overview, Quota Board & Speed Benchmarks

Track desktop and CLI usage across All-Time, Today, This Month, and This Year with a 5-level activity heatmap and per-level custom colors. Monitor live 5-hour and weekly shared-pool quotas with reset countdowns right in the top bar and dashboard, and benchmark output throughput (tok/s) and Time to First Token (TTFT) across models from local history.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-usage-quota.webp" alt="Usage overview, model quota board, and speed benchmarks demo" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Per-Model Analytics, Reference Cost & Cache Savings

Break down fresh input, cache reads, and hit rates by model. Translate recorded usage into reference API cost estimates alongside your subscription cost (for reference only, not actual billing), and audit live requests and cache reuse savings entry by entry.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-analytics-cost.webp?v=2" alt="Per-model analytics, reference API cost, live requests, and cache savings demo" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Monthly Usage Visualizations

Three built-in visual views—Daily Pulse, Weekly Ridgeline, and Monthly Radial Dial—let you compare day-to-day swings, weekly activity patterns, and monthly usage peaks on a single screen.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-monthly-charts.webp?v=2" alt="Daily Pulse, Weekly Ridgeline, and Monthly Radial Dial visualizations demo" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Ambient Glow, Radial Menu & Faster Conversations

Style the composer with a customizable ambient 4-color glow and trigger a radial quick menu from the top-bar ring. Use "Branch to New Chat" on any reply to explore a new direction without losing context, and press `Tab` in the composer to accept next-prompt suggestions.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-interactions.webp?v=2" alt="Ambient composer glow, radial quick menu, branch to new chat, and Tab prompt completion demo" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Native Settings Hub & Multi-Account Controls

Nine settings panels integrate directly into Antigravity's native sidebar: appearance and languages, 5-slot top bar and capsules, bottom bar and reply stats, multi-account quota management, compaction and response rules, TUN-free local proxy, and update recovery & diagnostics.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-settings.webp?v=2" alt="Native settings sidebar, appearance and languages, top-bar capsules, multi-account management, compaction rules, and local proxy demo" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>View full UI overview</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/overview-grid.webp?v=2" alt="Antigravity Context Viewer full UI overview" width="100%" />
</p>
</details>

---

## Scope, Platform Compatibility & UI Languages

- **Context & Proxy Boundaries**: Actual context capacity depends on model, client, and server limits—not every model can expand indefinitely. Per-model settings only configure context budgets and do not switch the active chat model. The TUN-free proxy routes through your own local proxy and is not a free network service.
- **21 Built-In Panel Languages**: Includes **21 UI languages** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) with instant switching and persistent preferences across every tab, chart, cost breakdown, and settings view (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Client Localization & Attribution**: The desktop client UI switches cleanly between **Simplified Chinese** and **Original English**. Antigravity client localization builds on [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (incrementally merged from Release `v2.34.0` to `v2.39.0`, preserving custom and `2.38.0` entries), with thanks to aabbWei and the antigravity-cn-community contributors. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the full MIT license and copyright notices. Because the external Traditional Chinese dictionary repository `qqxpee/antigravity2-cn` does not declare an open-source license, this release does not bundle a client Traditional Chinese dictionary; the Traditional Chinese option applies only to the plugin panel.

<details>
<summary><b>macOS Signature Protection & Non-Destructive Runtime Localization</b></summary>

Verified primarily on the Windows desktop client. macOS compatibility and integrity boundaries:

- **2.34.0 Window Loader Anchor (`loadHubWindowUrl`)**: Adapted and verified via cross-platform install, upgrade, and restore tests.
- **macOS `ElectronAsarIntegrity` & App Bundle Signing**: `node cli.js check` pre-checks code signatures and ASAR integrity. For `.app` bundles with `ElectronAsarIntegrity` enabled or publisher signatures, `install` and `recover` block disk patching by default and recommend non-destructive **`node cli.js watch`**. Modifying `app.asar` breaks signature verification and can prevent the client or scheduled-task `language_server` from starting.
- **CDP Non-Destructive Runtime Localization Limits**: Runtime localization via `watch` / `live --chinese` / `chinese:enable --live` or the Context Viewer settings toggle runs solely in the local loopback CDP renderer layer without touching `app.asar` or `language_server`. By default it injects only into the main renderer window and Antigravity's allowlisted built-in `plugin://` subframes (leaving third-party Marketplace UI plugins and custom MCP Apps untouched). **Electron native menu bar items (File/Edit/View), system tray menus, and OS native dialogs** cannot be localized over CDP. After disabling non-destructive localization, reload (`Cmd/Ctrl+R`) or restart the window to restore the original English DOM. To disable or uninstall cleanly while keeping the official signature intact, run `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable`.
- **macOS Single Dock Icon + LaunchAgent Mode**: To keep only the official `Antigravity` icon in the Dock (without a duplicate wrapper launcher), run `node cli.js launcher:remove` and enable the background LaunchAgent with `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force` (if Simplified Chinese is already enabled in config, `--chinese` is added automatically, or pass `--chinese` explicitly). Clicking the official Dock icon automatically attaches with CDP, while quitting with `Cmd+Q` will not auto-reopen the client.
- **2.34.0–2.39.0 Client Compatibility & Verification Scope**: Both Standard and Plugin editions are verified on Windows 11 with official Antigravity `2.38.0` and `2.39.0` builds, covering the 2.39.0 merged permissions menu, sidebar pinning/sorting/grouping, unified search settings navigation, native conversation fork detection and usage deduplication, personal Gemini API key quota isolation, 5-hour rolling limit classification, unpacked `icon.ico` preservation, and fail-closed `PreToolUse` Auto Guard responses.
- **Hardware Coverage Notice**: Built without access to a physical Mac; real cold-start behavior, Keychain/TCC signature behavior, and on-device `watch` interaction on macOS still await community feedback. Dedicated IDE support is planned.

</details>

---

## 🤖 One-Click Install for AI Agents

If you hand this repository to an AI assistant to install, simply tell the AI: **"Read `AGENTS.md` or `README.md` in this repo and install this context viewer and token dashboard for me."**

The AI agent only needs to run the following commands in the repository root for a persistent installation. **When upgrading main-process, preload, or new background modules, a full client restart is required:**

```bash
# 1. Persistently patch ASAR and install all plugin modules
node cli.js install

# 2. Fully quit all Antigravity windows (including "Quit" from the system tray icon) and reopen

# 3. Verify installation and module runtime status after restart
node cli.js status
```

> [!IMPORTANT] **AI Agent Execution & Verification Boundaries (see [`AGENTS.md`](AGENTS.md))**:
> - **Zero external dependencies**: Uses the built-in pure Node.js ASAR pack/unpack engine ([`asar-engine.js`](asar-engine.js)); no `npm install` is needed.
> - **Scope of `node cli.js live`**: CDP non-destructive hot injection (and the hot-attach step during installation) **only loads the frontend renderer layer to inspect UI layout and static/rendered copy**. It cannot update running main-process hooks (`meter-main.js`), preload bridges (`preload`), or new background modules (`meter-enhance.js`). Never treat `live` hot injection as full upgrade verification.
> - **Do not force-kill the host process inside a chat session**: When running inside an Antigravity session, never terminate `Antigravity.exe`. After persistent installation, let the user manually quit and relaunch the client before checking `status`.
> - **Localization & context boundaries**: The installer verifies SHA-256 hashes of unmodified files to detect unintended changes to other patches. Displaying an updated budget or loaded patch does not prove that a real ultra-long request has been accepted by the server.

---

## 🚀 Quick Start

### Option 1: One-Click Scripts (For Everyday Manual Use)

- **Windows**:
  - Install / Update: Double-click [`install.bat`](install.bat)
  - Uninstall / Restore: Double-click [`uninstall.bat`](uninstall.bat)
- **macOS / Linux**:
  - Install / Update: `./install.sh`
  - Uninstall / Restore: `./uninstall.sh`

### Option 2: CLI Manager

```bash
# 1. Environment preflight check (auto-detects Node, Antigravity path, CDP port, and Python)
node cli.js check

# 2. One-click install (persistent ASAR patch + immediate CDP hot-attach to running window)
node cli.js install

# 3. Non-destructive CDP hot-attach to the running window only (auto-launches with debug port if closed; external terminal supports --relaunch on v2.33.0+ if already open without debug port)
node cli.js live
node cli.js live --relaunch

# 3b. Non-destructive background watch mode (recommended for macOS; preserves official signature; auto-reattaches on reload and exits when closed)
#     If chinese:enable --live is enabled (or --chinese is passed once), automatically injects Simplified Chinese UI via local CDP (including built-in plugin:// subframes)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Enable/disable non-destructive client Simplified Chinese (uses CDP runtime mode under macOS signature protection without modifying app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Check and download non-destructive updates; watch will pick up the verified new version
node cli.js update --check-only
node cli.js update

# 4. Check current installation status and live session context usage
node cli.js status

# 5. Losslessly restore the original pre-install app.asar
node cli.js restore

# 6. Install to a custom client path (append --pure-meter-only when coexisting with custom builds/other patches to inject pure telemetry only, skipping proxy & localization hooks)
node cli.js install --path "<path-to-app.asar>"
node cli.js install --path "<path-to-app.asar>" --pure-meter-only

# 7. View / apply / restore system enhancements (prompt tier, Chinese titles, client language, brand display)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

If an older plugin directory's `cli.js` does not recognize `update`, download a release bundle containing the command from [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), extract it to a new directory, and run `node cli.js watch` there. Plugin updates are independent of Antigravity client updates. If a macOS signature is already damaged, reinstall the official client and confirm scheduled tasks run properly before using `watch`.

### Option 3: VS Code Extension (.vsix)

Only **Visual Studio Code** has been tested and verified so far.

- **Install from Release**: Download `antigravity-context-viewer_<version>.vsix` from [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), then run:
  ```bash
  code --install-extension antigravity-context-viewer_<version>.vsix
  ```
  Or choose **Install from VSIX...** from the Extensions view menu in VS Code.
- **Build from Source**:
  ```bash
  node scripts/build-renderer.js
  node scripts/build-vscode.js
  ```
  The packaged `.vsix` is written to `dist/vscode/`.
- **Feature Boundaries**:
  - Provides a VS Code status bar indicator, Activity Bar sidebar view, and full editor-tab dashboard for context usage, token history, and model quotas, with per-workspace session isolation across windows, 21 UI languages, and direct opening of local memory files, skills, and MCP instructions in the VS Code editor by item ID.
  - Live session and quota telemetry require a running local Antigravity service; when disconnected or when no session matches the current workspace, local context files remain accessible.
  - Desktop-only features (patching `app.asar`, desktop client localization, background auto-account switching, TUN-free proxy, kernel prompt enhancements, and context length unlock) are hidden and disabled in VS Code.

---

## 🧪 Testing

```bash
npm test
```

Tests cover token deduplication, server-side overflow handling, session switching, storage failures, proxy configuration, subscription settings, and renderer state. Attachment scanning tests can be run separately via `python -m unittest attachment_scan_test.py`. Automated tests do not replace real installation and UI verification inside the host client.

---

## 📁 Repository Structure

```text
antigravity-context-viewer/
├── assets/                                 # Brand icons and promotional animations
│   ├── icon-dark.png / icon-light.png      # Light/dark adaptive icons
│   └── promo/                              # README hero banner and 6 animated WebP feature demos
├── asar-engine.js                          # Pure native Node.js ASAR pack/unpack engine (zero dependencies)
├── cli.js                                  # Unified CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # ASAR injection and runtime hot-attach orchestrator
├── restore.js                              # Backup verification and lossless restore orchestrator
├── meter-main.js                           # Electron main-process window hook and read-only IPC channel
├── meter-core.js                           # Context estimation, token accounting, and tokenization engine
├── meter-context-unlock.js                 # Desktop/CLI context length mode patching and safe restore engine
├── meter-enhance.js                        # System prompt tiers 0–4, anti-hallucination, and equal-length Chinese title engine
├── i18n/                                   # Client Simplified Chinese dictionary and runtime (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # PR #3 cross-platform unlock tools and docs (language-server & agy-cli)
├── meter-renderer.js                       # Built renderer bundle
├── src/renderer/                           # Renderer source code
├── scripts/                                # Build, release packaging, and benchmarks
├── meter-collector.js                      # Local session archive reader and attachment extractor
├── attachment_scan.py                      # Read-only multi-format attachment analyzer (Office / PDF / Code)
├── AGENTS.md                               # Dedicated one-click install and verification guide for AI agents
├── install.bat / install.sh                # One-click install scripts
└── uninstall.bat / .sh                     # One-click uninstall and restore scripts
```

---

## 🛡️ Security & Transparency

- **Purpose**: The optional Windows release component `scripts/cli-window-helper.exe` (sole source: [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs)) is used solely when launching `agy` CLI from the plugin popover to locate the new console window, center it over the active workspace, and bring it to foreground focus. It contains no networking, persistence, or background resident logic.
- **Traceable Build Provenance (Zero Precompiled Binaries in Git)**: Precompiled `scripts/cli-window-helper.exe` has been removed from Git tracking. Release binaries are compiled on the fly from `scripts/cli-window-helper.cs` and verified with SHA-256 in only two ways:
  1. GitHub Actions (`.github/workflows/release.yml`) compiles it fresh on `windows-latest` using `.NET Framework 4.0`, generates a `.sha256` checksum, and verifies cross-job consistency before bundling into the Windows ZIP;
  2. Running `node scripts/package-release.js` locally or `node cli.js install` from a source tree invokes local `csc.exe` to compile into the system temp directory (never writing into the working tree or reusing stale `.exe` files).
- **Toolchain & Manual Rebuild Command**: Compiled with Windows' built-in `.NET Framework 4.0`; you can audit the source and rebuild locally at any time:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Antivirus False-Positive Notice**: Because this is an unsigned ~15 KB native helper binary calling `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot`, and `Process.Start("cmd.exe")`, some antivirus engines may raise heuristic alerts. (CI on-the-fly builds ensure traceable provenance, but **do not guarantee every AV engine will stop alerting**.)
- **Optional Graceful Fallback Without Disabling AV**: If you prefer not to keep any `.exe` or if your security software blocks it, you do not need to disable antivirus or buy a code-signing certificate. Simply delete `cli-window-helper.exe` (at `scripts/cli-window-helper.exe` or `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). When `meter-cli-launcher.js` detects the helper is missing or fails, it automatically falls back to launching standard Windows `cmd.exe /d /k`; CLI launch and chat work normally (only automatic centering and foreground forcing are skipped).

---

## 🤝 Community & Acknowledgements

- **[LINUX DO](https://linux.do/)**: This project supports and appreciates the LINUX DO community. Everyone is welcome to discuss and share ideas.
- **Original Context Unlock Approach**: Thanks to **Linux.do @23375** for publishing the context length limit analysis and patching approach (<https://linux.do/t/topic/3117832>).
- **PR #3 (Multi-Mode Context Unlock & agy CLI Toolchain)**: Thanks to **[@anyu0804](https://github.com/anyu0804)** for contributing `ORIG / CONST / DYN` modes, experiment override gate analysis, `cli_serializer_max_ctx` alignment, and cross-platform `unlock/` tools & docs.
- **PR #4 (System Enhancement Hub & Anti-Hallucination Prompts)**: Thanks to **[@Jia131313](https://github.com/Jia131313)** for contributing system prompt tiers `0~4`, anti-hallucination constraints, Chinese session titles, brand display, and recommended presets.
- **PR #7 / #12 (Model Remaining Quota Ring, Dual-Window & Theme/Opt-in Protection)**: Thanks to **[@Azreal2021](https://github.com/Azreal2021)** and **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (2.31+ Model Pricing, Shared Pool Matching & Three-Source Ledger Sync)**: Thanks to **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Sandboxed Preload Localization Config Safe Read)**: Thanks to **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Dynamic Popover Anchoring & Anti-Jitter Expansion)**: Thanks to **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (macOS Compatibility Assessment Reference)**: Thanks to **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (`cli-window-helper` VirusTotal Investigation, Transparency Docs & Windows CI Source Build)**: Thanks to **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Traditional Chinese Panel Translation Refinement)**: Thanks to **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Official Atom/Web Update Fallback Under GitHub API Rate Limits)**: Thanks to **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **v0.9.0 Merged Code Contributors**: Thanks to **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)), and **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **v0.9.0 Adopted Solutions & Compatibility Contributors**: Thanks to **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), and **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Early PR Contributors**: Thanks to **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)), and **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **v0.9.4 Cycle PR Contributors**: Thanks to **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)), and **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Upstream Client Localization**: Antigravity UI localization is based on [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), with thanks to aabbWei and the antigravity-cn-community contributors. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for license and copyright notices.

### 👥 Contributor Avatars

Ordered by first PR submission. Click an avatar to visit their GitHub profile.

<p align="center">
  <a href="https://github.com/anyu0804" title="anyu0804"><img src="https://github.com/anyu0804.png?size=80" width="40" height="40" alt="anyu0804"></a>
  <a href="https://github.com/Jia131313" title="Jia131313"><img src="https://github.com/Jia131313.png?size=80" width="40" height="40" alt="Jia131313"></a>
  <a href="https://github.com/x1051445024" title="x1051445024"><img src="https://github.com/x1051445024.png?size=80" width="40" height="40" alt="x1051445024"></a>
  <a href="https://github.com/Azreal2021" title="Azreal2021"><img src="https://github.com/Azreal2021.png?size=80" width="40" height="40" alt="Azreal2021"></a>
  <a href="https://github.com/MoiraToki" title="MoiraToki"><img src="https://github.com/MoiraToki.png?size=80" width="40" height="40" alt="MoiraToki"></a>
  <a href="https://github.com/yinshengphy" title="yinshengphy"><img src="https://github.com/yinshengphy.png?size=80" width="40" height="40" alt="yinshengphy"></a>
  <a href="https://github.com/Andrew-liu" title="Andrew-liu"><img src="https://github.com/Andrew-liu.png?size=80" width="40" height="40" alt="Andrew-liu"></a>
  <a href="https://github.com/nocoo" title="nocoo"><img src="https://github.com/nocoo.png?size=80" width="40" height="40" alt="nocoo"></a>
  <a href="https://github.com/nokiy" title="nokiy"><img src="https://github.com/nokiy.png?size=80" width="40" height="40" alt="nokiy"></a>
  <a href="https://github.com/U1tr0n-Lee" title="U1tr0n-Lee"><img src="https://github.com/U1tr0n-Lee.png?size=80" width="40" height="40" alt="U1tr0n-Lee"></a>
  <a href="https://github.com/JYPYYy" title="JYPYYy"><img src="https://github.com/JYPYYy.png?size=80" width="40" height="40" alt="JYPYYy"></a>
  <a href="https://github.com/Lopution" title="Lopution"><img src="https://github.com/Lopution.png?size=80" width="40" height="40" alt="Lopution"></a>
  <a href="https://github.com/paojiaoleshenghuo" title="paojiaoleshenghuo"><img src="https://github.com/paojiaoleshenghuo.png?size=80" width="40" height="40" alt="paojiaoleshenghuo"></a>
  <a href="https://github.com/huron09280" title="huron09280"><img src="https://github.com/huron09280.png?size=80" width="40" height="40" alt="huron09280"></a>
  <a href="https://github.com/kyrie21z" title="kyrie21z"><img src="https://github.com/kyrie21z.png?size=80" width="40" height="40" alt="kyrie21z"></a>
  <a href="https://github.com/startips" title="startips"><img src="https://github.com/startips.png?size=80" width="40" height="40" alt="startips"></a>
  <a href="https://github.com/Tswatery" title="Tswatery"><img src="https://github.com/Tswatery.png?size=80" width="40" height="40" alt="Tswatery"></a>
  <a href="https://github.com/Nymph-Beta" title="Nymph-Beta"><img src="https://github.com/Nymph-Beta.png?size=80" width="40" height="40" alt="Nymph-Beta"></a>
  <a href="https://github.com/Kisaragi-Mio-0127" title="Kisaragi-Mio-0127"><img src="https://github.com/Kisaragi-Mio-0127.png?size=80" width="40" height="40" alt="Kisaragi-Mio-0127"></a>
  <a href="https://github.com/feizaodemon" title="feizaodemon"><img src="https://github.com/feizaodemon.png?size=80" width="40" height="40" alt="feizaodemon"></a>
  <a href="https://github.com/Fengsuid" title="Fengsuid"><img src="https://github.com/Fengsuid.png?size=80" width="40" height="40" alt="Fengsuid"></a>
  <a href="https://github.com/yuanyang749" title="yuanyang749"><img src="https://github.com/yuanyang749.png?size=80" width="40" height="40" alt="yuanyang749"></a>
  <a href="https://github.com/1-pluto1" title="1-pluto1"><img src="https://github.com/1-pluto1.png?size=80" width="40" height="40" alt="1-pluto1"></a>
  <a href="https://github.com/lllhhhh" title="lllhhhh"><img src="https://github.com/lllhhhh.png?size=80" width="40" height="40" alt="lllhhhh"></a>
  <a href="https://github.com/unie774" title="unie774"><img src="https://github.com/unie774.png?size=80" width="40" height="40" alt="unie774"></a>
  <a href="https://github.com/LC9999216" title="LC9999216"><img src="https://github.com/LC9999216.png?size=80" width="40" height="40" alt="LC9999216"></a>
  <a href="https://github.com/Hirasawa8" title="Hirasawa8"><img src="https://github.com/Hirasawa8.png?size=80" width="40" height="40" alt="Hirasawa8"></a>
  <a href="https://github.com/zaneS085" title="zaneS085"><img src="https://github.com/zaneS085.png?size=80" width="40" height="40" alt="zaneS085"></a>
  <a href="https://github.com/Xuhang0607" title="Xuhang0607"><img src="https://github.com/Xuhang0607.png?size=80" width="40" height="40" alt="Xuhang0607"></a>
  <a href="https://github.com/Jemiking" title="Jemiking"><img src="https://github.com/Jemiking.png?size=80" width="40" height="40" alt="Jemiking"></a>
  <a href="https://github.com/Staaaying" title="Staaaying"><img src="https://github.com/Staaaying.png?size=80" width="40" height="40" alt="Staaaying"></a>
  <a href="https://github.com/awu5425" title="awu5425"><img src="https://github.com/awu5425.png?size=80" width="40" height="40" alt="awu5425"></a>
  <a href="https://github.com/XiangZheng2283" title="XiangZheng2283"><img src="https://github.com/XiangZheng2283.png?size=80" width="40" height="40" alt="XiangZheng2283"></a>
  <a href="https://github.com/Minggle" title="Minggle"><img src="https://github.com/Minggle.png?size=80" width="40" height="40" alt="Minggle"></a>
  <a href="https://github.com/Evander-8" title="Evander-8"><img src="https://github.com/Evander-8.png?size=80" width="40" height="40" alt="Evander-8"></a>
  <a href="https://github.com/lilicocon" title="lilicocon"><img src="https://github.com/lilicocon.png?size=80" width="40" height="40" alt="lilicocon"></a>
  <a href="https://github.com/Radiummm" title="Radiummm"><img src="https://github.com/Radiummm.png?size=80" width="40" height="40" alt="Radiummm"></a>
  <a href="https://github.com/ltppp" title="ltppp"><img src="https://github.com/ltppp.png?size=80" width="40" height="40" alt="ltppp"></a>
  <a href="https://github.com/tihonovaaybeniz-code" title="tihonovaaybeniz-code"><img src="https://github.com/tihonovaaybeniz-code.png?size=80" width="40" height="40" alt="tihonovaaybeniz-code"></a>
  <a href="https://github.com/specific-person" title="specific-person"><img src="https://github.com/specific-person.png?size=80" width="40" height="40" alt="specific-person"></a>
  <a href="https://github.com/Viel0320" title="Viel0320"><img src="https://github.com/Viel0320.png?size=80" width="40" height="40" alt="Viel0320"></a>
  <a href="https://github.com/Uki1206" title="Uki1206"><img src="https://github.com/Uki1206.png?size=80" width="40" height="40" alt="Uki1206"></a>
  <a href="https://github.com/lzk1999" title="lzk1999"><img src="https://github.com/lzk1999.png?size=80" width="40" height="40" alt="lzk1999"></a>
  <a href="https://github.com/deity6" title="deity6"><img src="https://github.com/deity6.png?size=80" width="40" height="40" alt="deity6"></a>
  <a href="https://github.com/NearCai" title="NearCai"><img src="https://github.com/NearCai.png?size=80" width="40" height="40" alt="NearCai"></a>
  <a href="https://github.com/pinelliazz" title="pinelliazz"><img src="https://github.com/pinelliazz.png?size=80" width="40" height="40" alt="pinelliazz"></a>
  <a href="https://github.com/Suzukitakeko" title="Suzukitakeko"><img src="https://github.com/Suzukitakeko.png?size=80" width="40" height="40" alt="Suzukitakeko"></a>
  <a href="https://github.com/fanglaosi" title="fanglaosi"><img src="https://github.com/fanglaosi.png?size=80" width="40" height="40" alt="fanglaosi"></a>
  <a href="https://github.com/nanyeglm" title="nanyeglm"><img src="https://github.com/nanyeglm.png?size=80" width="40" height="40" alt="nanyeglm"></a>
  <a href="https://github.com/YL1N" title="YL1N"><img src="https://github.com/YL1N.png?size=80" width="40" height="40" alt="YL1N"></a>
  <a href="https://github.com/shingoxy" title="shingoxy"><img src="https://github.com/shingoxy.png?size=80" width="40" height="40" alt="shingoxy"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev"><img src="https://github.com/davidfu-dev.png?size=80" width="40" height="40" alt="davidfu-dev"></a>
  <a href="https://github.com/xavix-bit" title="xavix-bit"><img src="https://github.com/xavix-bit.png?size=80" width="40" height="40" alt="xavix-bit"></a>
  <a href="https://github.com/molo-wzq" title="molo-wzq"><img src="https://github.com/molo-wzq.png?size=80" width="40" height="40" alt="molo-wzq"></a>
  <a href="https://github.com/c30w" title="c30w"><img src="https://github.com/c30w.png?size=80" width="40" height="40" alt="c30w"></a>
  <a href="https://github.com/Boyi-Yu" title="Boyi-Yu"><img src="https://github.com/Boyi-Yu.png?size=80" width="40" height="40" alt="Boyi-Yu"></a>
  <a href="https://github.com/lautumn1990" title="lautumn1990"><img src="https://github.com/lautumn1990.png?size=80" width="40" height="40" alt="lautumn1990"></a>
  <a href="https://github.com/JacyWang1128" title="JacyWang1128"><img src="https://github.com/JacyWang1128.png?size=80" width="40" height="40" alt="JacyWang1128"></a>
  <a href="https://github.com/mbzmr" title="mbzmr"><img src="https://github.com/mbzmr.png?size=80" width="40" height="40" alt="mbzmr"></a>
  <a href="https://github.com/Leo-John233" title="Leo-John233"><img src="https://github.com/Leo-John233.png?size=80" width="40" height="40" alt="Leo-John233"></a>
  <a href="https://github.com/wyl2607" title="wyl2607"><img src="https://github.com/wyl2607.png?size=80" width="40" height="40" alt="wyl2607"></a>
  <a href="https://github.com/rikfish163-rgb" title="rikfish163-rgb"><img src="https://github.com/rikfish163-rgb.png?size=80" width="40" height="40" alt="rikfish163-rgb"></a>
  <a href="https://github.com/Cshvee" title="Cshvee"><img src="https://github.com/Cshvee.png?size=80" width="40" height="40" alt="Cshvee"></a>
  <a href="https://github.com/keaihh0325" title="keaihh0325"><img src="https://github.com/keaihh0325.png?size=80" width="40" height="40" alt="keaihh0325"></a>
  <a href="https://github.com/wenbaolu6666-design" title="wenbaolu6666-design"><img src="https://github.com/wenbaolu6666-design.png?size=80" width="40" height="40" alt="wenbaolu6666-design"></a>
  <a href="https://github.com/awasllll0317" title="awasllll0317"><img src="https://github.com/awasllll0317.png?size=80" width="40" height="40" alt="awasllll0317"></a>
  <a href="https://github.com/EucalyZ" title="EucalyZ"><img src="https://github.com/EucalyZ.png?size=80" width="40" height="40" alt="EucalyZ"></a>
</p>

## Author

[ELVISCHEN](https://github.com/elviscjn-cjn).
