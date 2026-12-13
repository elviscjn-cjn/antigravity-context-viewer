<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../assets/icon-light.png" />
    <img src="../../assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;label=%E2%98%85&amp;color=08C" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;color=2EA043" alt="Latest Release" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/downloads/elviscjn-cjn/antigravity-context-viewer/total?style=flat&amp;color=08C" alt="Total Downloads" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
</p>

<p align="center">
  <sub>
    <a href="../../README.md">简体中文</a> · <b>繁體中文</b> · <a href="../../README.en.md">English</a> · <a href="../../README.ja.md">日本語</a> · <a href="../../README.ko.md">한국어</a> · <a href="../../README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">即時掌握 Antigravity 的每一筆上下文與 Token。</h2>

<p align="center">
  為 Antigravity 桌面用戶端補齊上下文監控、模型額度看板、生成速度對比、歷史用量分析與原生設定整合。<br />
  開箱即用，零外部相依，支援持久化安裝與免改碟即時執行。
</p>

<h3 align="center">
  <a href="#-快速開始-quick-start"><ins>快速安裝</ins></a>
  &nbsp;·&nbsp;
  <a href="#-給-ai-代理的一鍵安裝指令-for-ai-agents"><ins>AI 一鍵安裝</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>下載 Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/hero.webp" alt="Antigravity Context Viewer 詳細上下文與用量總覽" width="960" />
</p>

## 核心功能 (Features)

<table>
<tr>
<td width="46%" valign="middle">

### 工作階段面板與模型上下文設定

透過預設或自訂版面，將 Token 構成、延遲、趨勢與執行軌跡集中檢視。可依模型分別儲存上下文預算，明確區分本機設定與伺服器實際額度，並在獨立頁籤追蹤上下文壓縮進度。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-context.webp" alt="工作階段面板、模型上下文設定與壓縮進度示範" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 個人用量總覽、額度看板與速度對比

依累計、今日、本月與年度檢視桌面端與 CLI 用量，內建 5 階活躍熱力圖並支援逐格自訂配色。頂欄與看板即時顯示共享額度池的 5 小時與每週餘量及重置倒數，同時依據本機紀錄對比各模型的輸出速度（`tok/s`）與首字延遲（`TTFT`）。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-usage-quota.webp" alt="個人用量總覽、模型額度看板與速度對比示範" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 模型用量拆解、費用估算與快取效益

按模型細分新增輸入、快取讀取與命中率。依紀錄用量換算 API 參考費用並與訂閱成本對照（僅供參考，非實際帳單）。支援逐筆檢視即時請求與快取重用帶來的節省。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-analytics-cost.webp?v=2" alt="模型用量拆解、API 參考費用、即時請求與快取紀錄示範" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 月度趨勢視覺化

內建三種月度視覺化圖表：每日脈衝折線圖、每週分布山脊圖與月度循環刻盤。一覽每日用量起伏、每週活躍規律與單月高消耗尖峰。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-monthly-charts.webp?v=2" alt="月度趨勢視覺化：每日脈衝折線圖、每週分布山脊圖與月度循環刻盤示範" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 氛圍流光、環形快捷選單與流暢對話

自訂四色輸入框氛圍流光，並從頂欄圓環展開環形快捷選單。可在任意回覆處一鍵「分支到新聊天」延續上文另闢思路，輸入時按 `Tab` 即可接受下一句輸入建議。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-interactions.webp?v=2" alt="四色輸入框氛圍流光、環形快捷選單、分支到新聊天與下一句輸入建議示範" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 原生設定中心與多帳號管理

9 大設定分類直接整合進 Antigravity 原生設定目錄，涵蓋外觀與多語系、五槽位頂欄與膠囊、底欄與回覆統計、多帳號額度管理、壓縮與回覆規則、免 TUN 本機代理，以及更新還原與故障診斷。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/feature-settings.webp?v=2" alt="原生設定中心、外觀語系、頂欄膠囊、多帳號管理、壓縮規則與本機代理示範" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>展開檢視完整功能介面總覽</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/zh-TW/overview-grid.webp?v=2" alt="Antigravity Context Viewer 全套介面總覽" width="100%" />
</p>
</details>

---

## 使用邊界、平台相容性與介面語言

- **上下文與代理邊界**：上下文設定的實際生效範圍取決於模型、用戶端與伺服器端限制，並非所有模型都能無限擴容。模型清單僅用於設定上下文預算，不會替代用戶端切換目前對話模型。免 TUN 模式需搭配可用的本機代理，並非免費網路服務。
- **外掛面板 21 種語言**：內建 **21 種介面語言**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål），支援即時切換與持久化儲存，完整涵蓋所有頁籤、圖表、費用估算與設定頁面（`src/renderer/i18n.js`）。
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **用戶端中文化與授權說明**：桌面端介面語言支援切換 **簡體中文** 或 **英文原版**。Antigravity 介面中文化基於 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（內建本機工具包 Release `v2.34.0`），感謝 aabbWei 與 antigravity-cn-community 社群貢獻者。完整 MIT 授權條款與版權聲明詳見隨附的 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)。由於外部繁體詞典倉庫 `qqxpee/antigravity2-cn` 未聲明開源授權，本版本未內建用戶端繁體詞典，繁體中文選項僅套用於外掛面板本身。

<details>
<summary><b>macOS 簽章保護與免改碟即時中文化邊界說明</b></summary>

目前主要在 Windows 桌面用戶端完成實機驗證，macOS 相容性與完整性校驗邊界如下：

- **2.34.0 視窗載入錨點 (`loadHubWindowUrl`)**：已完成適配，並通過跨平台安裝／升級／還原自動化測試。
- **macOS `ElectronAsarIntegrity` 與 `.app` 套件簽章**：`node cli.js check` 會預先檢查簽章與 ASAR 完整性。對啟用 `ElectronAsarIntegrity` 或帶有發行方簽章的 `.app`，`install` 與 `recover` 預設攔截改碟寫入並建議改用免改碟模式 **`node cli.js watch`**。改寫 `app.asar` 會破壞簽章驗證，可能導致用戶端或排程任務的 `language_server` 無法啟動。
- **CDP 免改碟即時中文化限制**：透過 `watch` / `live --chinese` / `chinese:enable --live` 或免改碟模式下 Context Viewer 設定開關注入的中文化，完全運行於本機回環 CDP 渲染層，不修改 `app.asar` 與 `language_server`。預設僅套用於主渲染視窗與 Antigravity 內建白名單 `plugin://` 子框架（不影響第三方 Marketplace UI 外掛與自訂 MCP App）；**Electron 原生頂欄選單（File/Edit/View）、系統匣選單與作業系統原生彈窗** 無法透過 CDP 中文化；關閉後需重新整理（`Cmd/Ctrl+R`）或重啟視窗以恢復英文原版 DOM；執行 `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` 即可完整移除，官方簽章始終保持原樣。
- **實機未涵蓋範圍**：本版本建置期間無 macOS 實體機，macOS 真實冷啟動、Keychain/TCC 簽章表現與實機 `watch` 互動仍待社群回饋驗證。IDE 專屬支援正在規劃開發中。

</details>

---

## 🤖 給 AI 代理的一鍵安裝指令 (For AI Agents)

如果你將本倉庫交給 AI 助手安裝，只需對 AI 說：**「讀取倉庫裡的 `AGENTS.md` 或 `README.md`，幫我安裝這個上下文檢視器與 Token 看板」**。

AI 代理只需在倉庫根目錄執行以下指令完成持久化安裝，**涉及主行程／預載／新模組升級時必須完全重啟用戶端**：

```bash
# 1. 持久化寫入 ASAR 與全部外掛模組
node cli.js install

# 2. 完全結束所有 Antigravity 視窗（含系統匣圖示中的「退出」）並重新開啟

# 3. 重啟後驗證安裝與模組運行狀態
node cli.js status
```

> [!IMPORTANT] **AI 代理執行與驗證邊界規範（見 [`AGENTS.md`](../../AGENTS.md)）**：
> - **無需外部相依**：內建原生 Node.js ASAR 解包／封包引擎（[`asar-engine.js`](../../asar-engine.js)），無需執行 `npm install`。
> - **`node cli.js live` 驗證範圍說明**：CDP 免改碟熱注入（以及安裝器附帶的熱掛載）**僅能載入前端渲染層，用來檢查 UI 排版與靜態／渲染文案**；無法更新運行中行程的主行程鉤子 (`meter-main.js`)、預載橋接介面 (`preload`) 或新背景模組 (`meter-enhance.js`)，切勿把 `live` 熱注入當作完整升級驗證。
> - **請勿在對話內強殺宿主行程**：在 Antigravity 工作階段內執行時，切勿關閉或強制結束 `Antigravity.exe`；持久化安裝後需由使用者手動完全退出並重啟用戶端後再核查 `status`。
> - **中文化與上下文邊界**：安裝器會檢查未修改檔案的 SHA-256，以偵測對其他補丁內容的意外修改。顯示預算變更與補丁載入均不等於真實超長請求已被伺服器端通過。

---

## 🚀 快速開始 (Quick Start)

### 方式一：一鍵指令碼（適合日常手動安裝）

- **Windows**：
  - 安裝／更新：雙擊執行 [`install.bat`](../../install.bat)
  - 解除安裝／還原：雙擊執行 [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**：
  - 安裝／更新：`./install.sh`
  - 解除安裝／還原：`./uninstall.sh`

### 方式二：CLI 命令列管理器

```bash
# 1. 環境健康預檢（自動偵測 Node、Antigravity 安裝路徑、CDP 連接埠與 Python）
node cli.js check

# 2. 一鍵安裝（ASAR 持久化注入 + 目前運行視窗 CDP 即時熱生效）
node cli.js install

# 3. 僅對目前運行視窗進行 CDP 免改碟熱掛載（用戶端未運行時支援自動帶除錯連接埠啟動；v2.33.0+ 已裸開時外部終端支援 --relaunch 優雅重開）
node cli.js live
node cli.js live --relaunch

# 3b. 免改碟背景常駐模式（macOS 推薦，保留官方原始簽章；隨視窗重新整理自動重掛，關閉後自動結束）
#     若已執行 chinese:enable --live 持久化開啟（或加上單次參數 --chinese），會自動透過本機 CDP 執行期注入用戶端簡體中文介面（含內建 plugin:// 子框架）
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. 免改碟開啟／關閉用戶端簡體中文（macOS 簽章保護下自動走 CDP 執行期模式，不修改 app.asar）
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. 檢查並下載免改碟更新，watch 會接手驗證後的新版本
node cli.js update --check-only
node cli.js update

# 4. 檢視目前安裝狀態與即時工作階段上下文用量
node cli.js status

# 5. 一鍵無損還原安裝前的原始 app.asar
node cli.js restore

# 6. 指定自訂用戶端路徑安裝
node cli.js install --path "<path-to-app.asar>"

# 7. 檢視／套用／還原系統增強（提示詞檔位、中文標題、用戶端語言與品牌顯示）
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

如果舊版外掛目錄裡的 `cli.js` 不認識 `update`，請從 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下載包含該指令的外掛包，解壓縮到新目錄後在該目錄執行 `node cli.js watch`。外掛更新與 Antigravity 用戶端更新各自獨立。macOS 簽章已經損壞時，請先換回官方用戶端並確認排程任務可正常運行，再使用 `watch`。

---

## 🧪 自動化測試 (Testing)

```bash
npm test
```

測試涵蓋 Token 去重、伺服器端超限、工作階段切換、儲存失敗、代理設定、訂閱設定與渲染層狀態。附件掃描測試可單獨執行 `python -m unittest attachment_scan_test.py`。自動化測試不替代宿主用戶端中的安裝與介面驗證。

---

## 📁 倉庫結構 (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # 品牌圖示與宣傳動圖素材
│   ├── icon-dark.png / icon-light.png      # 深淺主題自適應圖示
│   └── promo/                              # README Hero 主圖與 6 組 Animated WebP 功能示範
├── asar-engine.js                          # 無需外部相依的純原生 Node.js ASAR 打包／解包引擎
├── cli.js                                  # 統一命令列介面 (install / live / watch / status / check / restore / enhance*)
├── install.js                              # ASAR 注入與執行期熱掛載排程器
├── restore.js                              # 原始備份校驗與無損還原排程器
├── meter-main.js                           # Electron 主行程視窗鉤子與唯讀 IPC 通道
├── meter-core.js                           # 上下文估算、Token 統計與分詞引擎
├── meter-context-unlock.js                 # 桌面端／CLI 上下文長度模式改寫與安全還原引擎
├── meter-enhance.js                        # 系統提示詞 0~4 檔、防幻覺與中文標題等長替換引擎
├── i18n/                                   # 用戶端簡體中文化詞典與執行期 (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # PR #3 跨平台解鎖工具與文件 (language-server & agy-cli)
├── meter-renderer.js                       # 渲染層建置產物
├── src/renderer/                           # 渲染層原始碼
├── scripts/                                # 建置、發佈打包與效能基準測試
├── meter-collector.js                      # 本機工作階段歸檔讀取與附件擷取收集器
├── attachment_scan.py                      # 全格式附件唯讀分析核心指令碼 (Office / PDF / Code)
├── AGENTS.md                               # AI 代理專用一鍵安裝與校驗指南
├── install.bat / install.sh                # 一鍵安裝入口指令碼
└── uninstall.bat / .sh                     # 一鍵解除安裝與還原入口指令碼
```

---

## 🛡️ 安全說明與原生視窗輔助程式 (Security & Transparency)

- **用途說明**：Windows 發佈包中的選用元件 `scripts/cli-window-helper.exe`（唯一原始碼 [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)）僅用於從外掛彈窗一鍵啟動 `agy` CLI 時定位新主控台視窗、依目前工作區置中並啟用前景焦點，不包含任何聯網、持久化或背景常駐邏輯。
- **建置來源可追溯（Git 零預編譯二進位檔）**：原始碼倉庫已將預編譯的 `scripts/cli-window-helper.exe` 移出 Git 追蹤。發佈產物中的二進位檔僅透過以下兩種途徑從 `scripts/cli-window-helper.cs` 現場建置並做 SHA-256 校驗：
  1. GitHub Actions（`.github/workflows/release.yml`）在 `windows-latest` 執行器上使用 `.NET Framework 4.0` 現場編譯並產生 `.sha256` 校驗檔，跨作業校驗一致後打入 Windows ZIP 包；
  2. 本機執行 `node scripts/package-release.js` 或從原始碼工作樹執行 `node cli.js install` 時，直接呼叫本機 `csc.exe` 將原始碼編譯到系統暫存目錄（不寫入工作樹、不使用殘留 `.exe`）。
- **工具鏈與手動重編指令**：基於 Windows 內建 `.NET Framework 4.0` 編譯，可隨時自行稽核原始碼並本機重編：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **常見安全軟體偵測說明**：由於該程式是約 15 KB 的未數位簽章原生輔助二進位檔，且呼叫了 `keybd_event`、`AttachThreadInput`、`AllowSetForegroundWindow`、`CreateToolhelp32Snapshot` 與 `Process.Start("cmd.exe")`，部分防毒引擎可能回報啟發式可疑告警（註：CI 現場編譯旨在確保建置來源可追溯，但**不代表所有防毒引擎一定會停止觸發告警**）。
- **無需關閉防毒軟體的選用降級**：如果您不希望保留任何 `.exe` 或其遭安全軟體攔截，無需關閉安全軟體，也無需購買簽章憑證，可直接刪除 `cli-window-helper.exe`（位於安裝目錄 `scripts/cli-window-helper.exe` 或 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`）。`meter-cli-launcher.js` 偵測到 helper 缺失或失敗時會自動降級為直接啟動標準 Windows 主控台 `cmd.exe /d /k`，CLI 啟動與對話能力完全正常（僅不再自動置中或強制置頂視窗）。

---

## 🤝 社群、貢獻署名與支持 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**：本專案支持並認可 LINUX DO 社群，歡迎各位社群夥伴交流探討。
- **上下文解鎖原方案**：感謝 **Linux.do @23375** 公布的上下文長度限制分析與修補思路（<https://linux.do/t/topic/3117832>）。
- **PR #3（多模式上下文解鎖 & agy CLI 工具鏈）**：感謝 **[@anyu0804](https://github.com/anyu0804)** 貢獻 `ORIG / CONST / DYN` 模式、實驗覆蓋門禁分析、`cli_serializer_max_ctx` 對齊及跨平台 `unlock/` 工具與文件。
- **PR #4（系統增強中心與防幻覺提示詞）**：感謝 **[@Jia131313](https://github.com/Jia131313)** 貢獻系統提示詞 `0~4` 檔位精簡、防幻覺約束、中文工作階段標題、品牌顯示與推薦設定體系。
- **PR #7 / #12（模型剩餘配額圓環、雙視窗與主題/Opt-in 保護）**：感謝 **[@Azreal2021](https://github.com/Azreal2021)** 與 **[@Andrew-liu](https://github.com/Andrew-liu)**。
- **PR #9（2.31+ 模型計價、共享池比對與三源帳本即時同步）**：感謝 **[@MoiraToki](https://github.com/MoiraToki)**。
- **PR #11（沙盒 Preload 中文化設定門禁安全讀取）**：感謝 **[@yinshengphy](https://github.com/yinshengphy)**。
- **PR #13（彈窗動態錨點定位與展開防抖動）**：感謝 **[@nocoo](https://github.com/nocoo)**。
- **PR #14（macOS 相容適配評估參考）**：感謝 **[@nokiy](https://github.com/nokiy)**。
- **Issue #17（`cli-window-helper` VirusTotal 偵測溯源、文件透明度與 Windows CI 原始碼建置建議）**：感謝 **[@riandycandra](https://github.com/riandycandra)**。
- **PR #21（繁體中文面板譯文精細最佳化）**：感謝 **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**。
- **Issue #22（GitHub API 限流時官方 Atom/Web 更新回退方案）**：感謝 **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**。
- **v0.9.0 程式碼合入貢獻者**：感謝 **[@Tswatery](https://github.com/Tswatery)**（[PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)）、**[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**（[PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)）與 **[@yuanyang749](https://github.com/yuanyang749)**（[PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)）。
- **v0.9.0 採納方案與相容性貢獻者**：感謝 **[@JYPYYy](https://github.com/JYPYYy)**（[PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)）、**[@Nymph-Beta](https://github.com/Nymph-Beta)**（[Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)）、**[@Staaaying](https://github.com/Staaaying)**（[PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)）、**[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**（[PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)）、**[@Fengsuid](https://github.com/Fengsuid)**（[PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)）、**[@1-pluto1](https://github.com/1-pluto1)**（[PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)）、**[@lllhhhh](https://github.com/lllhhhh)**（[PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)）、**[@unie774](https://github.com/unie774)**（[PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)）、**[@XiangZheng2283](https://github.com/XiangZheng2283)**（[Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)）、**[@BetterThanAny](https://github.com/BetterThanAny)**（[Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)）、**[@jinyue806](https://github.com/jinyue806)**（[Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)）、**[@Jeffgithub0029](https://github.com/Jeffgithub0029)**（[Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)）、**[@x1051445024](https://github.com/x1051445024)**（[PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)）、**[@Hirasawa8](https://github.com/Hirasawa8)**（[PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)）、**[@shixin08052](https://github.com/shixin08052)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Xuhang0607](https://github.com/Xuhang0607)**（[PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)）、**[@Jemiking](https://github.com/Jemiking)**（[PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)）與 **[@awu5425](https://github.com/awu5425)**（[PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)），以及 **[@MoiraToki](https://github.com/MoiraToki)**（[PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)）。
- **早期 PR 貢獻者補充署名**：感謝 **[@Lopution](https://github.com/Lopution)**（[PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)）、**[@huron09280](https://github.com/huron09280)**（[PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)）、**[@kyrie21z](https://github.com/kyrie21z)**（[PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)）、**[@startips](https://github.com/startips)**（[PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)）、**[@LC9999216](https://github.com/LC9999216)**（[PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)）、**[@zaneS085](https://github.com/zaneS085)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Minggle](https://github.com/Minggle)**（[PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)）、**[@Evander-8](https://github.com/Evander-8)**（[PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)）、**[@lilicocon](https://github.com/lilicocon)**（[PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)）、**[@Radiummm](https://github.com/Radiummm)**（[PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)）、**[@ltppp](https://github.com/ltppp)**（[PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)）、**[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**（[PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)）、**[@specific-person](https://github.com/specific-person)**（[PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)）、**[@Viel0320](https://github.com/Viel0320)**（[PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)）與 **[@Uki1206](https://github.com/Uki1206)**（[PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)）。
- **v0.9.4 週期 PR 貢獻者**：感謝 **[@YL1N](https://github.com/YL1N)**（[PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)）、**[@c30w](https://github.com/c30w)**（[PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)）、**[@molo-wzq](https://github.com/molo-wzq)**（[PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)）、**[@xavix-bit](https://github.com/xavix-bit)**（[PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)）、**[@shingoxy](https://github.com/shingoxy)**（[PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)）、**[@nanyeglm](https://github.com/nanyeglm)**（[PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)）、**[@NearCai](https://github.com/NearCai)**（[PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)）、**[@Suzukitakeko](https://github.com/Suzukitakeko)**（[PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)）、**[@fanglaosi](https://github.com/fanglaosi)**（[PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)）、**[@deity6](https://github.com/deity6)**（[PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)）、**[@lzk1999](https://github.com/lzk1999)**（[PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)）與 **[@Boyi-Yu](https://github.com/Boyi-Yu)**（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)）。
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **用戶端介面中文化上游**：Antigravity 介面中文化基於 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（Release `v2.34.0`），感謝 aabbWei 與 antigravity-cn-community 貢獻者。授權與版權聲明見 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)。

### 👥 貢獻者頭像牆 (Contributor Avatars)

按首個 PR 提交順序排列。點擊頭像跳轉對應 GitHub 主頁。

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

## 作者

[ELVISCHEN](https://github.com/elviscjn-cjn).
