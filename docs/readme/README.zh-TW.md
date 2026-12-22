<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../assets/icon-light.png" />
    <img src="../../assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;label=%E2%98%85&amp;color=3375cb" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat-square&amp;color=16866d" alt="Latest Release" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <a href="#configure"><img src="https://img.shields.io/badge/UI-21%20languages-6863c7?style=flat-square" alt="21 UI languages" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
  <a href="https://x.com/nan_elvis"><img src="https://img.shields.io/badge/%40nan__elvis-000000?style=flat-square&amp;logo=x&amp;logoColor=white" alt="X @nan_elvis" /></a>
</p>

<p align="center">
  <sub>
    <a href="../../README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <b>繁體中文</b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">看清每一輪請求佔用了多少上下文</h2>

<p align="center">在 Antigravity 工作階段查看原文與快取命中. 從本地帳本追蹤用量、額度與模型速度.</p>

<p align="center"><b><a href="#install">快速安裝</a> &nbsp; · &nbsp; <a href="#tour">功能導覽</a> &nbsp; · &nbsp; <a href="#configure">配置速查</a> &nbsp; · &nbsp; <a href="#agents">交給 AI 安裝</a> &nbsp; · &nbsp; <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases">下載發行包</a></b></p>

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/hero.webp" width="1040" alt="同一工作階段的精簡概覽與十二卡工作台" /></a></p>

<a id="tour"></a>

## 功能導覽

演示圖使用虛構帳號與工作階段. 點擊圖片可檢視大圖.

### 01　從上下文佔用追到原文

精簡概覽與頂欄常駐遙測膠囊即時呈現 5 分鐘快取倒數、TTFT 首字延遲、串流速度與距 97% 壓縮線的餘量. 開啟上下文解剖直讀技能、規則與檔案原文. 在請求流譜中點選單步或拖選區間. 十二卡工作台支援自由自訂卡片、聯動篩選與本地產生交接提示詞.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-context.webp" width="960" alt="從上下文佔用追到原文" /></a></p>

### 02　判斷本週額度能否撐到重置

對照共享池的 5H 與 7D 雙視窗. 結合本地消耗估算剩餘 Token 與提前耗盡時間. 從左側欄帳號卡片一鍵展開多帳號快捷切號浮窗. 檢視 Pro 與 Ultra 方案快照與自動切號規則. 按多檔日期視窗對比各模型首字延遲與串流速度.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-usage-quota.webp" width="960" alt="判斷本週額度能否撐到重置" /></a></p>

### 03　從一天的用量定位到工作階段

頂部五格指標條與四大週期匯總卡並列呈現累計、今日、本月與年度體量. 在跨工作階段匯總中按日期範圍、專案、工具、技能或命令篩選工作階段. 在六大分析子頁中核查按模型分布、API 參考價值、請求級明細台帳、快取記錄與多幣種訂閱實付核算.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-analytics-cost.webp" width="960" alt="從一天的用量定位到工作階段" /></a></p>

### 04　五大週期多維讀透 Token 活動

涵蓋每天（52 週經典熱力圖、近 19 週熱力+柱圖、近四月日曆）、每週趨勢與七日拆解、每月三視圖（脈衝波形、週際山脊、月相刻盤）、今年 12 個月年度全景與累計總量全週期演進曲線. 活躍熱力圖五檔色階支援逐格獨立自訂.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-monthly-charts.webp" width="960" alt="換個角度讀月度趨勢" /></a></p>

### 05　在對話中繼續工作

輸入框支援四色極光流光與即時打字幽靈預測（Tab 一鍵採納）. 左側欄支援工作階段快捷置頂小圖釘與九態即時狀態膠囊. 折疊長程式碼區塊、右鍵定位本地檔案或從任意回覆一鍵分支. 支援精選輪次匯出 Markdown、PDF 或 HTML，並以獨立 cli-ui 看板並排監控多命令列工作階段.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-interactions.webp" width="960" alt="在對話中繼續工作" /></a></p>

### 06　按工作區配置面板

分別儲存精簡與完整模式的預設. 在宿主設定管理模型預算、本地代理、壓縮後記憶回注、更新恢復與介面語言. 桌面端專屬能力與適用條件見下方說明.

<p align="center"><a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/feature-settings.webp" width="960" alt="按工作區配置面板" /></a></p>

<details>
<summary><b>展開高清介面總覽</b></summary>

<a href="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp"><img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.97-live/zh-CN/overview-grid.webp" width="100%" alt="全部功能畫面" /></a>

</details>

<a id="configure"></a>

## 架構與配置速查

| 要檢視或調整的內容 | 入口 | 資料來源與邊界 |
| --- | --- | --- |
| 單次請求 | 工作階段頂欄 → 上下文解剖 / 請求流譜 | 使用本次工作階段請求與可用原文. 快取倒數為估算值. |
| 歷史用量 | 個人主頁 → 上下文彙總 | 本地 SQLite 帳本. API 參考價值不代表實際扣款. |
| 額度與帳號 | 設定 → 帳號與額度 | 以用戶端回傳快照為準. 備用帳號資料可能滯後. 自動切換受用戶端限制. |
| 模型預算 | 設定 → 模型 → 依模型分別設定 | 本地 CloudCode 代理依模型套用配置. 實際上限由用戶端與伺服器決定. |
| 壓縮恢復 | 設定 → Context Viewer → 壓縮與核心 | Rehydrate 從本地紀錄回注最多 45 KB. 需可用 Python 環境. |
| 介面 | 設定 → Context Viewer → 語言與關於 | 面板支援 21 種語言. 可選深色、淺色或跟隨宿主. |

## 使用邊界、平台相容性與介面語言

- **上下文與代理邊界**：上下文設定的實際生效範圍取決於模型、用戶端與伺服器端限制，並非所有模型都能無限擴容. 模型清單僅用於設定上下文預算，不會替代用戶端切換目前對話模型. 免 TUN 模式需搭配可用的本機代理，並非免費網路服務.
- **外掛面板 21 種語言**：面板與 VS Code 擴充套件內建 **21 種介面語言**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål），支援即時切換與持久化儲存，涵蓋所有頁籤、圖表、費用估算與設定頁面（`src/renderer/i18n.js`）.
- **用戶端中文化與授權說明**：桌面端介面語言支援切換 **簡體中文** 或 **英文原版**. Antigravity 介面中文化基於 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（在 Release `v2.34.0` 基礎上增量合併至 `v2.39.0+`），感謝 aabbWei 與 antigravity-cn-community 社群貢獻者. 完整 MIT 授權條款與版權聲明詳見隨附的 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). 由於外部繁體詞典倉庫 `qqxpee/antigravity2-cn` 未聲明開源授權，本版本未內建用戶端繁體詞典，繁體中文選項僅套用於外掛面板本身.

<details>
<summary><b>2.34.0–2.40.0+ 平台相容與 macOS 簽章保護邊界說明</b></summary>

已在 Windows 桌面用戶端實機驗證標準版、原生外掛版與 VS Code 擴充套件，並為 macOS / Linux 提供跨平台守護與免改碟執行期支援：

- **Antigravity `2.34.0–2.40.0+` 核心相容**：完整適配 `2.34.0` 視窗載入錨點（`loadHubWindowUrl`）、`2.39.0` 合併權限選單與 5 小時滾動限額、`2.40.0` 雙槽位憑證（`slottedTokenStorage`）原子切換與三欄並排縮放. 內建高密度 PDF 學術文件滿幀順滑豁免（Issue #265）、Windows `BaseWindow + WebContentsView` 頂欄空白區 DPI 安全拖曳與雙擊最大化（Issue #266），以及 macOS `LaunchAgent` `Interactive` 防小核限頻（Issue #246）.
- **macOS `ElectronAsarIntegrity` 與套件簽章**：`node cli.js check` 會預先檢查簽章與 ASAR 完整性. 對啟用 `ElectronAsarIntegrity` 或帶有發行方簽章的 `.app`，建議優先採用**官方原生外掛模式**或免改碟 **`node cli.js watch`**，避免改寫 `app.asar` 影響代碼簽章與排程任務.
- **CDP 免改碟執行期中文化限制**：透過原生外掛 Sidecar、`watch` / `live --chinese` 或 `chinese:enable --live` 注入的中文化完全運行於本機回環 CDP 渲染層，不修改 `app.asar` 與 `language_server`. Electron 原生頂欄選單、系統匣選單與作業系統原生彈窗無法透過 CDP 中文化；關閉後重新整理（`Cmd/Ctrl+R`）或重啟視窗即可恢復英文原版 DOM.
- **macOS 單原版 Dock 圖示 + LaunchAgent 自動接管**：如希望 Dock 僅保留官方 `Antigravity` 圖示，可執行 `node cli.js launcher:remove` 後啟用常駐 LaunchAgent：`node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force`. 點擊原版圖示自動帶除錯埠掛載，按 `Cmd+Q` 退出不會自動重開.

</details>

---

<a id="agents"></a>

## 給 AI 代理的一鍵安裝指令 (For AI Agents)

如果你將本倉庫交給 AI 助手安裝，只需對 AI 說：**「讀取倉庫裡的 `AGENTS.md` 或 `README.md`，幫我安裝這個上下文檢視器與 Token 看板」**.

AI 代理可在倉庫根目錄依需求選擇官方原生外掛模式（免改碟首選）或標準 ASAR 持久化安裝，**涉及主行程／預載／新模組升級時必須完全重啟用戶端**：

```bash
# 方式 A（推薦）：安裝為官方原生外掛（免改碟，不修改 app.asar）
node cli.js install-plugin

# 方式 B：標準 ASAR 持久化安裝與常駐守護
node cli.js install

# 完全結束所有 Antigravity 視窗（含系統匣中的「退出」）並重新開啟後驗證狀態
node cli.js status
```

> [!IMPORTANT] **AI 代理執行與驗證邊界規範（見 [`AGENTS.md`](../../AGENTS.md)）**：
> - **無需外部相依**：內建純原生 Node.js ASAR 解包／封包引擎（[`lib/asar-engine.js`](../../lib/asar-engine.js)），無需執行 `npm install`.
> - **`node cli.js live` 驗證範圍說明**：CDP 免改碟熱注入僅能載入前端渲染層檢查 UI 排版與文案，無法更新執行中行程的主行程鉤子（`lib/meter-main.js`）、預載橋接介面或新背景模組，切勿將其當作完整升級驗證.
> - **請勿在對話內強殺宿主行程**：在 Antigravity 工作階段內執行時，切勿關閉或強制結束 `Antigravity.exe`；持久化安裝後由使用者手動退出並重啟用戶端再核查 `status`.
> - **中文化與上下文邊界**：安裝器會檢查未修改檔案的 SHA-256 以偵測對其他補丁的意外修改. 顯示預算變更與補丁載入均不等於真實超長請求已被伺服器端通過.

---

<a id="install"></a>

## 快速開始 (Quick Start)

選擇一種方式即可. 只想在桌面端檢視用量時優先選原生外掛.

<details open>
<summary><b>01　原生外掛 · 保持 app.asar 原樣</b></summary>

- **手動解壓安裝**：前往 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下載 `antigravity-context-viewer_<版本號>_plugin.zip`，將其中的 `context-viewer` 資料夾解壓至 `~/.gemini/config/plugins/`，並在 Antigravity 左側 `Customizations / Plugins` 啟用.
- **命令列一鍵安裝與解除安裝**：在倉庫根目錄或解壓目錄執行：

```bash
# 安裝官方原生外掛（同步寫入 ~/.gemini/config/plugins/context-viewer）
node cli.js install-plugin

# 解除安裝官方原生外掛並清理啟動參數
node cli.js uninstall-plugin
```

</details>

<details>
<summary><b>02　安裝腳本 · 持久安裝與更新恢復</b></summary>

- **Windows**：安裝／更新雙擊執行 [`install.bat`](../../install.bat)；解除安裝／還原雙擊執行 [`uninstall.bat`](../../uninstall.bat). 宿主官方更新後由常駐守護在安全視窗自動備份新版並恢復外掛.
- **macOS / Linux**：安裝／更新執行 `./install.sh`（[`install.sh`](../../install.sh)）；解除安裝／還原執行 `./uninstall.sh`（[`uninstall.sh`](../../uninstall.sh)）.

</details>

<details>
<summary><b>03　命令列 · 預檢、臨時掛載與還原</b></summary>

```bash
# 1. 環境健康預檢（自動偵測 Node、Antigravity 路徑、CDP 連接埠與 Python）
node cli.js check

# 2. 官方原生外掛安裝／解除安裝（免改碟首選）
node cli.js install-plugin
node cli.js uninstall-plugin

# 3. 標準 ASAR 一鍵安裝（持久化注入 + 即時熱生效）與無損還原
node cli.js install
node cli.js restore

# 4. CDP 免改碟熱掛載與背景常駐守護
node cli.js live
node cli.js live --relaunch
node cli.js watch --live-only
node cli.js watch --chinese
node cli.js stop-watch

# 5. 檢視狀態、終端機用量統計與按指定帳號隔離啟動 agy CLI
node cli.js status
node cli.js usage
node cli.js launch-cli --account <email>

# 6. 檢查更新與免改碟執行期簡體中文開關
node cli.js update --check-only
node cli.js update
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 7. 指定自訂路徑安裝與系統增強管理
node cli.js install --path "<path-to-app.asar>" --pure-meter-only
node cli.js enhance-status
node cli.js enhance --tier 3 --title on --brand english
node cli.js enhance-restore
```

如果舊版外掛目錄裡的 `cli.js` 不認識 `update` 或 `install-plugin`，請從 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) 下載最新版本解壓後執行. 外掛更新與 Antigravity 用戶端更新彼此獨立. macOS 簽章若已受損，請先換回官方用戶端後再使用原生外掛或 `watch`.

</details>

<details>
<summary><b>04　VS Code · 在編輯器中檢視工作區</b></summary>

已在 **Visual Studio Code** 完成實測，支援 21 種介面語言與多視窗工作區嚴格隔離.

- **從 Release 安裝**：下載 `antigravity-context-viewer_<版本號>.vsix` 並執行 `code --install-extension antigravity-context-viewer_<版本號>.vsix`，或在 VS Code 擴充功能面板選擇「從 VSIX 安裝」.
- **從原始碼建置**：執行 `npm run build:renderer && node scripts/build-vscode.js`，產出的 `.vsix` 位於 `dist/vscode/`.
- **功能邊界**：支援於 VS Code 狀態列、左側活動列視圖與獨立編輯器分頁檢視目前工作區的 Antigravity 上下文、Token 歷史與模型額度，支援工作階段匯出與按編號開啟本機記憶、技能與 MCP 文件. 僅適用桌面用戶端之功能在 VS Code 擴充套件中不顯示亦不執行.

</details>


---

## 🧪 自動化測試 (Testing)

```bash
npm test
```

執行 `npm test` 運行全量回歸與清潔檢查，涵蓋雙形態面板、SQLite 帳本、多帳號雙槽位切換、原生外掛遷移、VS Code 擴充套件、發佈包平鋪相容與渲染層互動. 附件掃描測試可執行 `python -m unittest tests/attachment_scan_test.py`. 自動化測試不替代宿主用戶端中的安裝與介面驗證.

---

## 📁 倉庫結構 (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                                  # 統一命令列總入口（自動適配原始碼 lib/ 與發佈包平鋪雙佈局）
├── package.json / plugin.json / mcp_config.json # 清單與官方外掛中繼資料
├── AGENTS.md                               # AI 代理安裝、開發與驗證規範
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # 主說明文件、開源授權與第三方聲明
├── install.bat / install.sh / uninstall.*  # 跨平台一鍵安裝與還原指令碼
├── lib/                                    # 內部執行期模組（40 個核心 JS/PY，打包時自動平鋪向後相容）
│   ├── asar-engine.js                      # 純原生 Node.js ASAR 解包／封包引擎
│   ├── install.js / restore.js / host-guard.js # ASAR 安裝、無損還原與宿主更新常駐守護
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # 官方外掛部署、回環橋接與執行期中文化
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # 主行程鉤子、分詞與 SQLite 帳本
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # 雙槽位原子切換、Webhook 與單號隔離 CLI
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # 工作階段匯出、解鎖與系統增強
│   ├── meter-renderer.js                   # 渲染層建置產物（由 src/renderer/ 建置產生）
│   └── attachment_scan.py                  # 全格式附件唯讀分析腳本（Office / PDF / Code）
├── src/renderer/                           # 渲染層原始碼（精簡面板、12 卡完整面板、21 語 locales/ 等）
├── sidecars/panel/                         # Antigravity 官方 Sidecar 面板與輕量 MCP 保活入口
├── ide/vscode/                             # VS Code 擴充套件原始碼與 21 語 package.nls.*.json
├── i18n/                                   # 用戶端簡體中文詞典與執行期引擎
├── autoguard/ / rehydrate/ / unlock/       # 護欄 Hook、壓縮恢復 Hook 與上下文解鎖工具鏈
├── scripts/                                # 建置、6 平台+外掛+VSIX 打包、靜態門禁與 scripts/installers/
├── tests/                                  # 全部 143 個自動化回歸測試與 Python 附件掃描測試
├── assets/                                 # 品牌深淺圖示與擴充素材
└── docs/                                   # 設計文件、更新日誌、貢獻者名單與 20 語 docs/readme/
```

---

## 🛡️ 安全說明與原生視窗輔助程式 (Security & Transparency)

- **用途說明**：Windows 發佈包中的可選元件 `scripts/cli-window-helper.exe`（唯一原始碼 [`scripts/cli-window-helper.cs`](../../scripts/cli-window-helper.cs)）僅用於從面板一鍵啟動 `agy` CLI 時定位新主控台視窗、依工作區置中並啟用前景焦點，不含任何聯網、持久化或背景常駐邏輯.
- **建置來源可追溯（Git 無預編譯二進位）**：原始碼倉庫不追蹤預編譯 `scripts/cli-window-helper.exe`. 發佈產物僅透過 GitHub Actions（`.github/workflows/release.yml`）在 `windows-latest` 以 `.NET Framework 4.0` 現場編譯並核對 `.sha256`，或於本機打包／安裝時呼叫 `csc.exe` 編譯至系統暫存目錄.
- **手動重編指令**：可隨時審計原始碼並以 Windows 內建 `.NET Framework 4.0` 本機重編：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **安全軟體提示與降級方案**：因約 15 KB 的未簽章原生程式呼叫視窗前景控制 API，部分防毒引擎可能觸發啟發式警告. 若不希望保留 `.exe`，無需關閉防毒，直接刪除 `scripts/cli-window-helper.exe` 或 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` 即可，`lib/meter-cli-launcher.js` 會自動降級為標準 `cmd.exe /d /k`，CLI 功能維持正常.

---

## 🤝 社群、貢獻署名與支援 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**：本專案支持並認可 LINUX DO 社群，歡迎各位社群夥伴交流探討.
- **上下文解鎖原方案**：感謝 **Linux.do @23375** 公布的上下文長度限制分析與修補思路（<https://linux.do/t/topic/3117832>）.
- **PR #3（多模式上下文解鎖 & agy CLI 工具鏈）**：感謝 **[@anyu0804](https://github.com/anyu0804)** 貢獻 `ORIG / CONST / DYN` 模式、實驗覆蓋門禁分析、`cli_serializer_max_ctx` 對齊及跨平台 `unlock/` 工具與文件.
- **PR #4（系統增強中心與防幻覺提示詞）**：感謝 **[@Jia131313](https://github.com/Jia131313)** 貢獻系統提示詞 `0~4` 檔位精簡、防幻覺約束、中文工作階段標題、品牌顯示與推薦設定體系.
- **PR #7 / #12（模型剩餘配額圓環、雙視窗與主題/Opt-in 保護）**：感謝 **[@Azreal2021](https://github.com/Azreal2021)** 與 **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9（2.31+ 模型計價、共享池比對與三源帳本即時同步）**：感謝 **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11（沙盒 Preload 中文化設定門禁安全讀取）**：感謝 **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13（彈窗動態錨點定位與展開防抖動）**：感謝 **[@nocoo](https://github.com/nocoo)**.
- **PR #14（macOS 相容適配評估參考）**：感謝 **[@nokiy](https://github.com/nokiy)**.
- **Issue #17（`cli-window-helper` VirusTotal 偵測溯源、文件透明度與 Windows CI 原始碼建置建議）**：感謝 **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21（繁體中文面板譯文精細最佳化）**：感謝 **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22（GitHub API 限流時官方 Atom/Web 更新回退方案）**：感謝 **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **v0.9.0 程式碼合入貢獻者**：感謝 **[@Tswatery](https://github.com/Tswatery)**（[PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)）、**[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**（[PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)）與 **[@yuanyang749](https://github.com/yuanyang749)**（[PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)）.
- **v0.9.0 採納方案與相容性貢獻者**：感謝 **[@JYPYYy](https://github.com/JYPYYy)**（[PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)）、**[@Nymph-Beta](https://github.com/Nymph-Beta)**（[Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)）、**[@Staaaying](https://github.com/Staaaying)**（[PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)）、**[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**（[PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)）、**[@Fengsuid](https://github.com/Fengsuid)**（[PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)）、**[@1-pluto1](https://github.com/1-pluto1)**（[PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)）、**[@lllhhhh](https://github.com/lllhhhh)**（[PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)）、**[@unie774](https://github.com/unie774)**（[PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)）、**[@XiangZheng2283](https://github.com/XiangZheng2283)**（[Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)）、**[@BetterThanAny](https://github.com/BetterThanAny)**（[Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)）、**[@jinyue806](https://github.com/jinyue806)**（[Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)）、**[@Jeffgithub0029](https://github.com/Jeffgithub0029)**（[Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)）、**[@x1051445024](https://github.com/x1051445024)**（[PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)）、**[@Hirasawa8](https://github.com/Hirasawa8)**（[PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)）、**[@shixin08052](https://github.com/shixin08052)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Xuhang0607](https://github.com/Xuhang0607)**（[PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)）、**[@Jemiking](https://github.com/Jemiking)**（[PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)）與 **[@awu5425](https://github.com/awu5425)**（[PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)），以及 **[@MoiraToki](https://github.com/MoiraToki)**（[PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)）.
- **早期 PR 貢獻者補充署名**：感謝 **[@Lopution](https://github.com/Lopution)**（[PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)）、**[@huron09280](https://github.com/huron09280)**（[PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)）、**[@kyrie21z](https://github.com/kyrie21z)**（[PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)）、**[@startips](https://github.com/startips)**（[PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)）、**[@LC9999216](https://github.com/LC9999216)**（[PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)）、**[@zaneS085](https://github.com/zaneS085)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Minggle](https://github.com/Minggle)**（[PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)）、**[@Evander-8](https://github.com/Evander-8)**（[PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)）、**[@lilicocon](https://github.com/lilicocon)**（[PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)）、**[@Radiummm](https://github.com/Radiummm)**（[PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)）、**[@ltppp](https://github.com/ltppp)**（[PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)）、**[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**（[PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)）、**[@specific-person](https://github.com/specific-person)**（[PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)）、**[@Viel0320](https://github.com/Viel0320)**（[PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)）與 **[@Uki1206](https://github.com/Uki1206)**（[PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)）.
- **v0.9.4 週期 PR 貢獻者**：感謝 **[@YL1N](https://github.com/YL1N)**（[PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)）、**[@c30w](https://github.com/c30w)**（[PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)）、**[@molo-wzq](https://github.com/molo-wzq)**（[PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)）、**[@xavix-bit](https://github.com/xavix-bit)**（[PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)）、**[@shingoxy](https://github.com/shingoxy)**（[PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)）、**[@nanyeglm](https://github.com/nanyeglm)**（[PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)）、**[@NearCai](https://github.com/NearCai)**（[PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)）、**[@Suzukitakeko](https://github.com/Suzukitakeko)**（[PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)）、**[@fanglaosi](https://github.com/fanglaosi)**（[PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)）、**[@deity6](https://github.com/deity6)**（[PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)）、**[@lzk1999](https://github.com/lzk1999)**（[PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)）與 **[@Boyi-Yu](https://github.com/Boyi-Yu)**（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)）.
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **v1.0.2–v1.0.23 週期 PR 與問題定位貢獻者**：感謝 **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)**（[PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)）、**[@XiangYu-BD](https://github.com/XiangYu-BD)**（[PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)）、**[@china-ztl](https://github.com/china-ztl)**（[PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)）、**[@ofri-peretz](https://github.com/ofri-peretz)**（[PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)）、**[@keaihh0325](https://github.com/keaihh0325)**（[PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)）、**[@c30w](https://github.com/c30w)**（[PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)）、**[@Blackwatch927](https://github.com/Blackwatch927)**（[PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)）、**[@Jia131313](https://github.com/Jia131313)**（[PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)）、**[@EucalyZ](https://github.com/EucalyZ)**（[PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)）、**[@Norman-w](https://github.com/Norman-w)**（[PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)）、**[@Cloudy0717](https://github.com/Cloudy0717)**（[PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)）、**[@2730184513](https://github.com/2730184513)**（[PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)）、**[@M-Yi-M](https://github.com/M-Yi-M)**（[Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)）、**[@RingoCrystal](https://github.com/RingoCrystal)**（[Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)）、**[@songerzj](https://github.com/songerzj)**（[Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)）、**[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)**（[Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)）與 **[@xinluoxueyuan](https://github.com/xinluoxueyuan)**（[Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)）.
- **用戶端介面中文化上游**：Antigravity 介面中文化基於 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（Release `v2.34.0`），感謝 aabbWei 與 antigravity-cn-community 貢獻者.授權與版權聲明見 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

### 👥 貢獻者頭像牆 (Contributor Avatars)

依首筆 PR 或問題貢獻順序排列. 點擊頭像前往對應 GitHub 主頁.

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

## 作者

[ELVISCHEN](https://github.com/elviscjn-cjn) · [X @nan_elvis](https://x.com/nan_elvis).
