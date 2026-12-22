<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/icon-light.png" />
    <img src="assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;label=%E2%98%85&amp;color=3375cb" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer"><img src="https://img.shields.io/badge/Star%20this%20repo-%E2%98%85-d4a537?style=flat-square&amp;logo=github" alt="Star this repo" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;color=16866d" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <a href="#configure"><img src="https://img.shields.io/badge/UI-21%20languages-6863c7?style=flat-square" alt="21 UI languages" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
  <a href="https://x.com/nan_elvis"><img src="https://img.shields.io/badge/%40nan__elvis-000000?style=flat-square&amp;logo=x&amp;logoColor=white" alt="X @nan_elvis" /></a>
</p>

<p align="center">
  <sub>
    <b>English</b> · <a href="docs/readme/README.zh-CN.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="docs/readme/README.ja.md">日本語</a> · <a href="docs/readme/README.ko.md">한국어</a> · <a href="docs/readme/README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">See what fills your context window</h2>

<p align="center">Inspect individual requests in Antigravity. Track token usage, quota and model speed in a local ledger.</p>

<!-- BEGIN_LATEST_RELEASE_MID -->
<p align="center"><b>Latest v1.1.1 (2026-12-22)</b> · Centered draggable/resizable floating Model Quota window . 100% real SQLite quota snapshot timeline . Auto-close right sidebar on compact switch &amp; zero-blue toggle . Host-isolated sliders &amp; native checkboxes . Fix Windows Explorer reveal (#470) &amp; composer drafts (#469) · <a href="docs/RELEASE_NOTES.md">Release Notes</a></p>
<!-- END_LATEST_RELEASE_MID -->

<p align="center"><b><a href="#install">Install</a> &nbsp; · &nbsp; <a href="#tour">Explore</a> &nbsp; · &nbsp; <a href="#configure">Configure</a> &nbsp; · &nbsp; <a href="#agents">Agent setup</a> &nbsp; · &nbsp; <a href="#contributing">Contributing</a> &nbsp; · &nbsp; <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases">Releases</a></b></p>

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/hero.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/hero.webp" width="1040" alt="Live Antigravity desktop three-pane interface with 12-card Full Studio" /></a></p>

<a id="tour"></a>

## Feature tour

All screenshots are 1:1 live captures from the desktop client using fictional accounts and workspaces. Open any image for a larger view.

### 01　Trace a request to its source

Check the five-minute cache timer, titlebar live telemetry capsule (context %, TTFT, streaming t/s, 5H/7D rings), and headroom below the 97% mark. Rearrange and resize cards freely in the 12-card Full Studio, drill down into skills, rules, MCP schemas, and source files via the WizTree Context Inspector treemap, inspect request steps or ranges in Request Ledger, track multi-agent work in the Astro squad view, and copy a local handoff prompt for your next chat.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-context.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-context.webp" width="960" alt="12-card customizable Full Studio with WizTree Context Inspector and Astro squad" /></a></p>

### 02　Check your pace before the next reset

Compare 5H and 7D shared pools with local burn-rate estimates for remaining tokens and depletion timing. Open the multi-account Quick Switch popover straight from the sidebar card, review Pro and Ultra snapshots alongside auto-switch rules, and compare N-v-N model TTFT and streaming throughput across selectable date windows.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-usage-quota.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-usage-quota.webp" width="960" alt="Multi-account quick switch, 5H and 7D quota pace forecast, and N-v-N model speed comparison" /></a></p>

### 03　Go from a busy day to a single session

Compare All Time, Today, This Month, and This Year totals under the five-metric strip. Merge desktop and CLI local ledgers in cross-session summaries, filter by date range, project, tool, skill, or command, and inspect per-model cost breakdowns, API reference value, live request-level audit rows, cache records, and multi-currency subscription tracking.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-analytics-cost.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-analytics-cost.webp" width="960" alt="Usage profile summary, per-model cost distribution, and live request ledger" /></a></p>

### 04　Read token activity across all five periods

Explore Daily (52-week adaptive quantile heatmap, 19W Heatmap + Bars, 4-Month Calendar), Weekly trends with 7-day drilldowns, Monthly three-way charts (pulse waveform, weekly ridgeline, circular dial), This Year 12-month overview, and Cumulative growth curves. The heatmap displays exact token ranges across all five intensity levels and lets you customize each color slot independently.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-monthly-charts.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-monthly-charts.webp" width="960" alt="52-week adaptive quantile heatmap with five-tier token ranges and monthly pulse chart" /></a></p>

### 05　Work directly from a reply

Wrap your composer in four-color aurora glow with inline Tab ghost predictions and optional draft recovery. Browse local images inline through the four-tier responsive media gallery and zoom lightbox, fold long code blocks, locate files from replies, and branch any completed turn. Pin priority chats with 45-degree sidebar quick-pin buttons, track nine-state session status pills, export selected turns to Markdown/PDF/HTML, and monitor parallel CLI sessions in cli-ui.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-interactions.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-interactions.webp" width="960" alt="Aurora composer glow, Tab ghost predictions, folded code blocks, and responsive local media gallery" /></a></p>

### 06　Set up your workspace and external models

Configure everything inside the native Context Viewer settings section with separate presets for Compact and Full modes. Manage the external model API hub (auto-mounting 11 official provider brand icons with subagent routing), per-model context budgets, post-compaction memory rehydration, automatic WSL2 remote host bridging, two-phase atomic online self-healing updates, the 24K Founders Gold look with 5K Cyber Nameplate, and 21 panel languages. See the platform notes below for desktop requirements.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-settings.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/feature-settings.webp" width="960" alt="Native settings integration, 11-brand external model API hub, per-model budgets, and 24K Founders Gold" /></a></p>

<details>
<summary><b>Open the full interface gallery</b></summary>

<a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/overview-grid.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/en/overview-grid.webp" width="100%" alt="Live Antigravity Context Viewer interface overview" /></a>

</details>

<a id="configure"></a>

## Architecture and configuration

| Task | Where to look | Source and limits |
| --- | --- | --- |
| Inspect a request | Session header → Context Anatomy or Turn Stream | Current session data and available source text. Cache time is an estimate. |
| Review usage | Usage profile and Context Summary | Local SQLite ledger. API reference values are estimates, not charges. |
| Check quota | Settings → Accounts & Quota | Client snapshots may be stale for inactive accounts. Automatic switching depends on client support. |
| External models | Settings → Models → External Model APIs | Auto-mounts 11 official provider presets with subagent routing. Billing follows each upstream API provider. |
| Set a budget | Settings → Models → Per-Model Separate Settings | The local CloudCode proxy applies overrides within client and server limits. |
| Recover context | Settings → Context Viewer → Compaction & Core | Rehydrate uses Python to restore up to 45 KB from local history. |
| Remote & updates | Settings → Context Viewer → Language & About | WSL2 remote mode bridges to the Windows host ledger automatically. Online updates use two-phase atomic switching with verification recovery. |
| Change the interface | Settings → Context Viewer → Language & About | Choose among 21 panel languages. Use dark, light, system, or 24K Founders Gold appearance. |

## Scope, Platform Compatibility & UI Languages

- **Context & Proxy Boundaries**: Actual context capacity depends on model, client, and server limits—not every model can expand indefinitely. Per-model settings configure context budgets without changing the active chat model. The TUN-free proxy routes through your own local proxy and is not a free network service.
- **21 Built-In Panel & Extension Languages**: Both the desktop panel and VS Code extension include **21 UI languages** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) with instant switching across all tabs, charts, cost calculators, and settings (`src/renderer/i18n.js`).
- **Client Localization & Attribution**: The desktop UI switches cleanly between **Simplified Chinese** and **Original English**, built on [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (incrementally merged from Release `v2.34.0` through `v2.39.0+`). See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for MIT license and copyright notices. Because `qqxpee/antigravity2-cn` lacks an open-source license, Traditional Chinese applies only to the plugin panel.

<details>
<summary><b>2.34.0–2.40.0+ Compatibility & macOS Signature Protection</b></summary>

Standard, Native Plugin, and VS Code editions are verified on Windows desktop, with cross-platform daemon and non-destructive runtime support for macOS and Linux:

- **Antigravity `2.34.0–2.40.0+` Compatibility**: Supports `2.34.0` `loadHubWindowUrl`, `2.39.0` merged permissions & 5H rolling limits, and `2.40.0` dual-slot `slottedTokenStorage` atomic switching & 3-column layouts. Includes dense PDF academic document smooth-frame exemption (Issue #265), Windows `BaseWindow + WebContentsView` DPI-safe top-bar blank-area drag & double-click maximize (Issue #266), and macOS `LaunchAgent` `Interactive` priority to avoid E-core throttling (Issue #246).
- **macOS `ElectronAsarIntegrity` & Code Signing**: `node cli.js check` verifies signatures and ASAR integrity. On signed `.app` bundles, use the **Official Native Plugin Mode** or non-destructive **`node cli.js watch`** so `app.asar` and `language_server` signatures stay untouched.
- **CDP Non-Destructive Runtime Localization**: Runtime localization via Native Plugin Sidecar, `watch`, or `chinese:enable --live` operates strictly in the local loopback CDP renderer without patching `app.asar`. Native OS menu bar items, tray menus, and OS dialogs remain in host language; reload (`Cmd/Ctrl+R`) after disabling to restore the English DOM.
- **macOS Single Dock Icon + LaunchAgent Mode**: To keep only the official `Antigravity` icon in the Dock, run `node cli.js launcher:remove` then `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force`. Clicking the official Dock icon attaches automatically while `Cmd+Q` exits cleanly.

</details>

---

<a id="agents"></a>

## One-Click Install for AI Agents

If you hand this repository to an AI assistant, simply say: **"Read `AGENTS.md` or `README.md` in this repo and install this context viewer and token dashboard for me."**

The agent can install the official native plugin (disk-free, recommended) or apply a persistent ASAR install. **Always fully restart Antigravity after upgrading main-process, preload, or background modules:**

```bash
# Option A (Recommended): Official native plugin (no app.asar patching)
node cli.js install-plugin

# Option B: Persistent ASAR installation + update recovery guard
node cli.js install

# Fully quit all Antigravity windows (including system tray) and reopen, then verify:
node cli.js status
```

> [!IMPORTANT] **AI Agent Execution & Verification Boundaries (see [`AGENTS.md`](AGENTS.md))**:
> - **Zero external dependencies**: Uses the built-in pure Node.js ASAR engine ([`lib/asar-engine.js`](lib/asar-engine.js)); no `npm install` required.
> - **Scope of `node cli.js live`**: CDP hot injection only updates the frontend renderer for UI inspection; it does not reload main-process hooks (`lib/meter-main.js`), preload bridges, or backend modules.
> - **Do not force-kill the host from inside a chat**: Never terminate `Antigravity.exe` from an agent session inside Antigravity; let the user restart manually before verifying `status`.
> - **Integrity & context limits**: The installer validates SHA-256 hashes of unmodified files. Budget changes and patch loading do not guarantee server acceptance of oversized contexts.

---

<a id="install"></a>

## Quick Start

Choose one route. Start with the native plugin for desktop usage tracking.

<details open>
<summary><b>01　Native plugin · Leave app.asar unchanged</b></summary>

- **Manual Install**: Download `antigravity-context-viewer_<version>_plugin.zip` from [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), extract the `context-viewer` folder into `~/.gemini/config/plugins/`, and enable it under **Customizations / Plugins** in Antigravity.
- **One-Command CLI Install / Uninstall**: Run in the repository root or extracted folder:

```bash
# Install official native plugin into ~/.gemini/config/plugins/context-viewer
node cli.js install-plugin

# Uninstall native plugin and clean up launch flags
node cli.js uninstall-plugin
```

- **WSL2 Remote Mode**: When switching to a WSL2 remote workspace in Antigravity 2.x, extract the release package inside your WSL2 terminal and run `./install-plugin.sh` (or `node cli.js install-plugin`) once to deploy the plugin to `~/.gemini/config/plugins/context-viewer/` inside WSL. At runtime, the sidecar automatically detects WSL2 and bridges to the Windows host usage ledger, multi-account list, host AppData, and settings. If your Windows user profile or drive uses a custom mount path, set `AG_METER_WIN_USERPROFILE` or `AG_METER_STATE_DIR`.

</details>

<details>
<summary><b>02　Installer scripts · Persistent ASAR install and recovery</b></summary>

- **Windows**: Double-click [`install.bat`](install.bat) to install/update, or [`uninstall.bat`](uninstall.bat) to restore. Includes automatic persistent recovery after official host updates.
- **macOS / Linux**: Run `./install.sh` ([`install.sh`](install.sh)) to install/update, or `./uninstall.sh` ([`uninstall.sh`](uninstall.sh)) to restore.

</details>

<details>
<summary><b>03　CLI · Check, attach or restore</b></summary>

```bash
# 1. Preflight check (Node, Antigravity path, CDP port, Python)
node cli.js check

# 2. Official native plugin install / uninstall (no app.asar patching)
node cli.js install-plugin
node cli.js uninstall-plugin

# 3. Standard persistent ASAR install & lossless restore
node cli.js install
node cli.js restore

# 4. Non-destructive CDP hot-attach & background watch daemon
node cli.js live
node cli.js live --relaunch
node cli.js watch --live-only
node cli.js watch --chinese
node cli.js stop-watch

# 5. Status, terminal usage summary & account-isolated agy CLI launch
node cli.js status
node cli.js usage
node cli.js launch-cli --account <email>

# 6. Check/apply updates & toggle runtime Simplified Chinese
node cli.js update --check-only
node cli.js update
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 7. Custom ASAR path & system enhancements (prompt tier, Chinese titles, language, brand)
node cli.js install --path "<path-to-app.asar>" --pure-meter-only
node cli.js enhance-status
node cli.js enhance --tier 3 --title on --brand english
node cli.js enhance-restore
```

If an older `cli.js` does not recognize `update` or `install-plugin`, download the latest release from [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), extract it, and run from the new directory. Plugin updates are independent of Antigravity updates. If a macOS signature was previously modified, reinstall the official app first.

</details>

<details>
<summary><b>04　VS Code · Inspect the current workspace</b></summary>

Verified on **Visual Studio Code** with 21 UI languages and strict per-workspace session isolation.

- **Install from Release**: Download `antigravity-context-viewer_<version>.vsix` from [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) and run `code --install-extension antigravity-context-viewer_<version>.vsix`, or pick **Install from VSIX...** in the Extensions view.
- **Build from Source**: Run `npm run build:renderer && node scripts/build-vscode.js`; output is placed in `dist/vscode/`.
- **Feature Boundaries**: Provides a status bar indicator, Activity Bar sidebar, and full editor-tab dashboard for context, token history, quotas, session export, and direct opening of local memory/skill/MCP files. Desktop-only features (`app.asar` patching, desktop localization, auto account switching, TUN-free proxy, kernel enhance, context unlock) are excluded.

</details>


---

## Testing

```bash
npm test
```

Run `npm test` to execute the full regression suite and release hygiene check covering dual-mode panels, SQLite ledger, dual-slot account switching, native plugin migration, VS Code VSIX, flat release zip compatibility, and renderer interactions. Run attachment scanner tests via `python -m unittest tests/attachment_scan_test.py`. Automated tests do not replace real-client verification.

---

## Repository Structure

```text
antigravity-context-viewer/
├── cli.js                                  # Unified CLI entry (dual-mode compatible with repo lib/ & flat release zips)
├── package.json / plugin.json / mcp_config.json # Package & official plugin manifests
├── AGENTS.md                               # AI agent installation, development & verification guide
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # Primary README, MIT license & third-party notices
├── install.bat / install.sh / uninstall.*  # Cross-platform one-click install & restore scripts
├── lib/                                    # 40 internal runtime modules (auto-flattened in release archives)
│   ├── asar-engine.js                      # Zero-dependency pure Node.js ASAR pack/unpack engine
│   ├── install.js / restore.js / host-guard.js # ASAR installer, lossless restore & persistent update guard
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # Native plugin deployer, loopback bridge & CDP i18n
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # Main hooks, tokenizer & SQLite ledger
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # Dual-slot switching, webhooks & isolated CLI
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # Session export, unlock & enhancements
│   ├── meter-renderer.js                   # Built renderer bundle (compiled from src/renderer/)
│   └── attachment_scan.py                  # Read-only attachment analyzer (Office / PDF / Code)
├── src/renderer/                           # Modular renderer source (compact, 12-card full panel, 21 locales/)
├── sidecars/panel/                         # Official Antigravity Sidecar panel & lightweight MCP keepalive
├── ide/vscode/                             # VS Code extension source & 21-language package.nls.*.json
├── i18n/                                   # Desktop Simplified Chinese dictionary & runtime engine
├── autoguard/ / rehydrate/ / unlock/       # PreToolUse guard hook, post-compact rehydration & unlock toolkit
├── scripts/                                # Build, 6-platform/plugin/VSIX packager, static gates & scripts/installers/
├── tests/                                  # All 143 automated regression tests & Python attachment tests
├── assets/                                 # Dark/light icons and extension brand assets
└── docs/                                   # Design docs, release notes, contributors & 21-language docs/readme/
```

---

## Security & Transparency

- **Purpose**: The optional `scripts/cli-window-helper.exe` in Windows releases (single source [`scripts/cli-window-helper.cs`](scripts/cli-window-helper.cs)) only locates, centers, and focuses the newly opened `agy` CLI console window. It contains no networking, persistence, or background logic.
- **Verifiable Provenance (No Prebuilt Binaries in Git)**: No prebuilt `.exe` is tracked in Git. Release binaries are compiled directly from source on `windows-latest` via `.github/workflows/release.yml` (`.NET Framework 4.0`) with `.sha256` verification, or compiled into OS temp dir on local packaging/install.
- **Rebuild Manually**: Audit the C# source and rebuild anytime using built-in Windows `.NET Framework 4.0`:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Antivirus Alerts & Safe Fallback**: Because this ~15 KB unsigned helper calls foreground-window Win32 APIs, some AV scanners may emit heuristic alerts. You do not need to disable antivirus—simply delete `scripts/cli-window-helper.exe` or `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`, and `lib/meter-cli-launcher.js` will seamlessly fall back to standard `cmd.exe /d /k`.

---

<a id="contributing"></a>

## Contributing & Pull Request Guidelines

Every piece of real-world feedback and well-crafted code is warmly welcome:

- **Report Bugs & Share Ideas (No Coding Needed)**: Feel free to open an [Issue](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues) or post on the [#161 Community Board](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161) whenever something feels off or could work better.
- **Submit a Pull Request (Read the Guide First)**: Before writing code, please read **[`CONTRIBUTING.md`](CONTRIBUTING.md)** and [`AGENTS.md`](AGENTS.md) carefully to align with the architecture and our six merge criteria (automated tests, 21-language i18n, adaptive themes, zero runtime npm bloat, hidden-tab & disk-write hygiene, and clean check). Keep work-in-progress PRs as **Draft** while testing, and switch to **Ready for review** once verified. Every merged contributor is credited in Release Notes and the Contributor Wall below.

---

## Community & Acknowledgements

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
- **v1.0.2–v1.0.23 PR & Issue Contributors**: Thanks to **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)** ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)), **[@XiangYu-BD](https://github.com/XiangYu-BD)** ([PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)), **[@china-ztl](https://github.com/china-ztl)** ([PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)), **[@ofri-peretz](https://github.com/ofri-peretz)** ([PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)), **[@c30w](https://github.com/c30w)** ([PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)), **[@Blackwatch927](https://github.com/Blackwatch927)** ([PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)), **[@Jia131313](https://github.com/Jia131313)** ([PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)), **[@EucalyZ](https://github.com/EucalyZ)** ([PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)), **[@Norman-w](https://github.com/Norman-w)** ([PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)), **[@Cloudy0717](https://github.com/Cloudy0717)** ([PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)), **[@2730184513](https://github.com/2730184513)** ([PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)), **[@M-Yi-M](https://github.com/M-Yi-M)** ([Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)), **[@RingoCrystal](https://github.com/RingoCrystal)** ([Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)), **[@songerzj](https://github.com/songerzj)** ([Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)), **[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)** ([Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)), and **[@xinluoxueyuan](https://github.com/xinluoxueyuan)** ([Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)).
- **Upstream Client Localization**: Antigravity UI localization is based on [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), with thanks to aabbWei and the antigravity-cn-community contributors. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for license and copyright notices.

### 👥 Contributor Avatars

Ordered by first PR or issue contribution. Click any avatar to visit their GitHub profile.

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
  <a href="https://github.com/NUTTCHGROUP" title="NUTTCHGROUP"><img src="https://github.com/NUTTCHGROUP.png?size=80" width="40" height="40" alt="NUTTCHGROUP"></a>
  <a href="https://github.com/XiangYu-BD" title="XiangYu-BD"><img src="https://github.com/XiangYu-BD.png?size=80" width="40" height="40" alt="XiangYu-BD"></a>
  <a href="https://github.com/china-ztl" title="china-ztl"><img src="https://github.com/china-ztl.png?size=80" width="40" height="40" alt="china-ztl"></a>
  <a href="https://github.com/ofri-peretz" title="ofri-peretz"><img src="https://github.com/ofri-peretz.png?size=80" width="40" height="40" alt="ofri-peretz"></a>
  <a href="https://github.com/Blackwatch927" title="Blackwatch927"><img src="https://github.com/Blackwatch927.png?size=80" width="40" height="40" alt="Blackwatch927"></a>
  <a href="https://github.com/Norman-w" title="Norman-w"><img src="https://github.com/Norman-w.png?size=80" width="40" height="40" alt="Norman-w"></a>
  <a href="https://github.com/Cloudy0717" title="Cloudy0717"><img src="https://github.com/Cloudy0717.png?size=80" width="40" height="40" alt="Cloudy0717"></a>
  <a href="https://github.com/2730184513" title="2730184513"><img src="https://github.com/2730184513.png?size=80" width="40" height="40" alt="2730184513"></a>
  <a href="https://github.com/M-Yi-M" title="M-Yi-M"><img src="https://github.com/M-Yi-M.png?size=80" width="40" height="40" alt="M-Yi-M"></a>
  <a href="https://github.com/RingoCrystal" title="RingoCrystal"><img src="https://github.com/RingoCrystal.png?size=80" width="40" height="40" alt="RingoCrystal"></a>
  <a href="https://github.com/songerzj" title="songerzj"><img src="https://github.com/songerzj.png?size=80" width="40" height="40" alt="songerzj"></a>
  <a href="https://github.com/Dabuguo9jiaru" title="Dabuguo9jiaru"><img src="https://github.com/Dabuguo9jiaru.png?size=80" width="40" height="40" alt="Dabuguo9jiaru"></a>
  <a href="https://github.com/xinluoxueyuan" title="xinluoxueyuan"><img src="https://github.com/xinluoxueyuan.png?size=80" width="40" height="40" alt="xinluoxueyuan"></a>
</p>

## Author

[ELVISCHEN](https://github.com/elviscjn-cjn) · [X @nan_elvis](https://x.com/nan_elvis).
