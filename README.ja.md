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
    <a href="README.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <b>日本語</b> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Antigravity のコンテキストとトークン消費を、ひと目で把握。</h2>

<p align="center">
  Antigravity デスクトップクライアントに、コンテキスト監視・モデルクォータボード・生成速度比較・使用量アナリティクス・ネイティブ設定拡張を統合。<br />
  外部依存ゼロですぐに使え、永続インストールとディスク非改変のランタイム実行の両方に対応します。
</p>

<h3 align="center">
  <a href="#-クイックスタート-quick-start"><ins>クイックスタート</ins></a>
  &nbsp;·&nbsp;
  <a href="#-ai-エージェント向けワンクリック導入-for-ai-agents"><ins>AI ワンクリック導入</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Release をダウンロード →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/hero.webp" alt="Antigravity Context Viewer 詳細コンテキストと使用量オーバービュー" width="960" />
</p>

## 主な機能 (Features)

<table>
<tr>
<td width="46%" valign="middle">

### セッションパネルとモデル別コンテキスト設定

プリセットまたはカスタムレイアウトで、トークン内訳・レイテンシ・推移・実行トレースを一画面に集約。モデルごとにコンテキスト上限を保存でき、設定値とサーバー側の実効上限を明確に区別しながら、専用タブで圧縮の進行状況も追跡できます。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-context.webp" alt="セッションパネル、モデル別コンテキスト設定、圧縮進捗のデモ" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 使用量ホーム・クォータボード・速度ベンチマーク

累計・今日・今月・今年の単位でデスクトップ版と CLI の使用量を一元表示し、5 段階ヒートマップを段階ごとに自在に配色。共有プールの 5 時間／週間クォータ残量とリセットまでのカウントダウンをトップバーとボードにリアルタイム表示し、ローカル履歴からモデル別の生成速度（tok/s）と初回トークン遅延（TTFT）を比較できます。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-usage-quota.webp" alt="使用量ホーム、クォータボード、速度ベンチマークのデモ" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### モデル別アナリティクス・参考コスト・キャッシュ節約

モデルごとに新規入力・キャッシュ読み取り・ヒット率を可視化。記録された使用量から API 参考コストを試算してサブスクリプション費用と比較できます（参考値であり実際の請求額ではありません）。リアルタイムのリクエスト履歴とキャッシュ再利用による節約効果も 1 件ずつ確認可能です。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-analytics-cost.webp?v=2" alt="モデル別アナリティクス、API 参考コスト、リアルタイムリクエストとキャッシュ節約のデモ" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 月間トレンドビジュアライゼーション

デイリーパルス・ウィークリーリッジライン・マンスリーラジアルダイヤルの 3 つの統計ビューを内蔵。日々の変動、週ごとの活動分布、月内のピーク消費を一画面で見渡せます。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-monthly-charts.webp?v=2" alt="デイリーパルス、ウィークリーリッジライン、マンスリーラジアルダイヤルのデモ" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### グロー演出・ラジアルメニュー・快適な対話フロー

カスタマイズ可能な 4 色コンポーザーグロー演出と、トップバーのリングから開くラジアルクイックメニューを搭載。任意の返信から「新しいチャットへ分岐」して文脈を保ったまま別案を試せ、入力欄で `Tab` を押せば次のプロンプト候補をそのまま補完できます。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-interactions.webp?v=2" alt="コンポーザーグロー演出、ラジアルクイックメニュー、チャット分岐、Tab プロンプト補完のデモ" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### ネイティブ設定ハブとマルチアカウント管理

9 つの設定カテゴリを Antigravity のネイティブ設定サイドバーにシームレスに統合。外観と言語、5 スロットのトップバーとカプセル、ボトムバーと返信統計、マルチアカウントのクォータ管理、圧縮・応答ルール、TUN 不要のローカルプロキシ、更新復旧・診断まで一括で管理できます。

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/feature-settings.webp?v=2" alt="ネイティブ設定サイドバー、外観と言語、トップバーカプセル、マルチアカウント管理、圧縮ルール、ローカルプロキシのデモ" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>全機能の UI オーバービューを表示</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ja/overview-grid.webp?v=2" alt="Antigravity Context Viewer 全機能 UI オーバービュー" width="100%" />
</p>
</details>

---

## 利用上の境界・プラットフォーム互換性・表示言語

- **コンテキストとプロキシの境界**：実際のコンテキスト上限はモデル・クライアント・サーバー側の制限に左右され、すべてのモデルで無制限に拡張できるわけではありません。モデル設定リストはコンテキスト予算を構成するためのもので、チャットで使用するモデル自体の切替には対応しません。TUN 不要プロキシはお手元のローカルプロキシを経由する仕組みであり、無料のネットワークサービスではありません。
- **21 言語対応のプラグインパネル**：パネル内に **21 種類の UI 言語**（简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski、Norsk bokmål）を内蔵し、全タブ・グラフ・コスト計算・設定画面で即時切替と永続保存に対応します（`src/renderer/i18n.js`）。
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **クライアント中国語化とライセンス帰属**：デスクトップクライアント本体の UI 言語は **簡体字中国語** と **英語オリジナル** を切り替えられます。Antigravity UI の中国語化は [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（同梱ツールキット Release `v2.34.0`）に基づいており、aabbWei および antigravity-cn-community の貢献者に感謝します。完全な MIT ライセンスおよび著作権表示は同梱の [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) を参照してください。外部の繁体字辞書リポジトリ `qqxpee/antigravity2-cn` にオープンソースライセンスの記載がないため、本バージョンにはクライアント用繁体字辞書を同梱しておらず、繁体字中国語オプションはプラグイン自身のパネルにのみ適用されます。

<details>
<summary><b>macOS 署名保護とディスク非改変ランタイム中国語化の境界</b></summary>

現在は主に Windows デスクトップクライアントの実機で検証しています。macOS の互換性と整合性の境界は以下のとおりです。

- **2.34.0 ウィンドウ読み込みアンカー (`loadHubWindowUrl`)**：対応済みで、クロスプラットフォームの導入・更新・復元自動テストを通過しています。
- **macOS `ElectronAsarIntegrity` とアプリバンドル署名**：`node cli.js check` でコード署名と ASAR 整合性を事前チェックします。`ElectronAsarIntegrity` が有効、または配布元署名付きの `.app` では、`install` と `recover` が既定でディスク改変をブロックし、非改変モード **`node cli.js watch`** を推奨します。`app.asar` を書き換えると署名検証が失敗し、クライアントや定期タスクの `language_server` が起動できなくなる場合があります。
- **CDP 非改変ランタイム中国語化の制限**：`watch` / `live --chinese` / `chinese:enable --live` または非改変モードの Context Viewer 設定トグルによる中国語化は、ローカルループバックの CDP レンダラー層のみで動作し、`app.asar` や `language_server` を変更しません。既定ではメインレンダラーウィンドウと Antigravity 内蔵ホワイトリストの `plugin://` サブフレームのみに注入されます（サードパーティ Marketplace UI プラグインや独自 MCP App には影響しません）。**Electron ネイティブメニューバー（File/Edit/View）、システムトレイメニュー、OS ネイティブダイアログ** は CDP 経由では翻訳できません。無効化後は再読み込み（`Cmd/Ctrl+R`）またはウィンドウ再起動で英語オリジナル DOM に戻ります。公式署名を保ったまま完全に停止・アンインストールするには `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` を実行してください。
- **実機未検証の範囲**：本ビルド作成時に macOS 物理実機がなかったため、macOS でのコールドスタート、Keychain/TCC 署名の挙動、実機での `watch` 動作はコミュニティからのフィードバック待ちです。IDE 専用サポートも計画中です。

</details>

---

## 🤖 AI エージェント向けワンクリック導入 (For AI Agents)

本リポジトリを AI アシスタントに渡して導入する場合は、AI にこう伝えてください：**「リポジトリ内の `AGENTS.md` または `README.md` を読んで、このコンテキストビューアとトークンダッシュボードをインストールして」**。

AI エージェントはリポジトリルートで以下のコマンドを実行するだけで永続インストールを完了できます。**メインプロセス／プリロード／新規モジュールを含むアップグレード時はクライアントの完全再起動が必須です**：

```bash
# 1. ASAR および全プラグインモジュールを永続書き込み
node cli.js install

# 2. すべての Antigravity ウィンドウを完全終了（システムトレイアイコンの「終了」を含む）して再起動

# 3. 再起動後にインストール状態とモジュール動作を確認
node cli.js status
```

> [!IMPORTANT] **AI エージェントの実行・検証ルール（詳細は [`AGENTS.md`](AGENTS.md) を参照）**：
> - **外部依存不要**：純粋な Node.js ネイティブ ASAR 展開／パックエンジン（[`asar-engine.js`](asar-engine.js)）を内蔵しているため、`npm install` は不要です。
> - **`node cli.js live` の検証範囲**：CDP 非改変ホット注入（およびインストーラー付属のホットアタッチ）は **フロントエンドのレンダラー層のみを読み込み、UI レイアウトや静的／描画テキストを確認するためのもの** です。稼働中プロセスのメインプロセスフック (`meter-main.js`)、プリロードブリッジ (`preload`)、新規バックグラウンドモジュール (`meter-enhance.js`) は更新できないため、`live` 注入を完全なアップグレード検証とみなさないでください。
> - **会話内からホストプロセスを強制終了しないこと**：Antigravity セッション内で実行している間は、`Antigravity.exe` を閉じたり強制終了したりしないでください。永続インストール後はユーザー自身が手動で完全終了・再起動してから `status` を確認してください。
> - **中国語化とコンテキストの境界**：インストーラーは未改変ファイルの SHA-256 を検証し、他パッチへの意図しない変更を検知します。表示上の予算変更やパッチ読み込み成功は、実際の超長文リクエストがサーバーに受理されることを保証するものではありません。

---

## 🚀 クイックスタート (Quick Start)

### 方法 1：ワンクリックスクリプト（普段の手動導入向け）

- **Windows**：
  - インストール／更新：[`install.bat`](install.bat) をダブルクリック
  - アンインストール／復元：[`uninstall.bat`](uninstall.bat) をダブルクリック
- **macOS / Linux**：
  - インストール／更新：`./install.sh`
  - アンインストール／復元：`./uninstall.sh`

### 方法 2：CLI コマンドラインマネージャー

```bash
# 1. 環境ヘルスチェック（Node、Antigravity パス、CDP ポート、Python を自動検出）
node cli.js check

# 2. ワンクリック導入（ASAR 永続注入 + 稼働中ウィンドウへの CDP 即時ホット適用）
node cli.js install

# 3. 稼働中ウィンドウのみへの CDP 非改変ホットアタッチ（未起動時はデバッグポート付きで自動起動；v2.33.0+ で通常起動済みの場合は外部ターミナルから --relaunch で安全に再起動可能）
node cli.js live
node cli.js live --relaunch

# 3b. ディスク非改変バックグラウンド監視モード（macOS 推奨、公式署名を維持；再読み込み時に自動再接続し、終了時に自動停止）
#     chinese:enable --live で永続有効化済み（または --chinese を指定）の場合、ローカル CDP 経由でクライアント簡体字中国語 UI（内蔵 plugin:// サブフレーム含む）を自動注入
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. クライアント簡体字中国語の非改変 ON/OFF（macOS 署名保護下では app.asar を改変せず CDP ランタイム方式で動作）
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. 非改変アップデートの確認とダウンロード（検証済みの新バージョンを watch が引き継ぎ）
node cli.js update --check-only
node cli.js update

# 4. 現在のインストール状態とリアルタイムのコンテキスト使用量を確認
node cli.js status

# 5. インストール前のオリジナル app.asar を無劣化復元
node cli.js restore

# 6. カスタムクライアントパスを指定してインストール
node cli.js install --path "<path-to-app.asar>"

# 7. システム拡張の確認／適用／復元（プロンプト段階、中国語タイトル、クライアント言語、ブランド表示）
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

旧バージョンのプラグインディレクトリにある `cli.js` が `update` を認識しない場合は、[GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) から該当コマンドを含むパッケージをダウンロードして新しいディレクトリへ展開し、そこで `node cli.js watch` を実行してください。プラグインの更新は Antigravity クライアント本体の更新とは独立しています。macOS の署名がすでに破損している場合は、先に公式クライアントへ戻して定期タスクの動作を確認してから `watch` を使用してください。

---

## 🧪 自動テスト (Testing)

```bash
npm test
```

トークン重複排除、サーバー上限超過、セッション切替、ストレージ障害、プロキシ設定、サブスクリプション設定、レンダラー状態を網羅しています。添付ファイルスキャンのテストは `python -m unittest attachment_scan_test.py` で個別に実行できます。自動テストはホストクライアント実機でのインストールおよび UI 検証を代替するものではありません。

---

## 📁 リポジトリ構成 (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # ブランドアイコンとプロモーション用アニメーション素材
│   ├── icon-dark.png / icon-light.png      # ダーク／ライトテーマ適応アイコン
│   └── promo/                              # README Hero 画像と 6 種の Animated WebP 機能デモ
├── asar-engine.js                          # 外部依存ゼロの純粋 Node.js ネイティブ ASAR 展開／パックエンジン
├── cli.js                                  # 統合 CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # ASAR 注入およびランタイムホットアタッチ制御
├── restore.js                              # 原本バックアップ検証と無劣化復元制御
├── meter-main.js                           # Electron メインプロセスウィンドウフックと読み取り専用 IPC チャネル
├── meter-core.js                           # コンテキスト推定・トークン集計・トークナイザーエンジン
├── meter-context-unlock.js                 # デスクトップ／CLI コンテキスト長モード書換と安全復元エンジン
├── meter-enhance.js                        # システムプロンプト 0~4 段階・ハルシネーション抑制・中国語タイトル等長置換エンジン
├── i18n/                                   # クライアント簡体字中国語辞書とランタイム (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # PR #3 クロスプラットフォームアンロックツールとドキュメント (language-server & agy-cli)
├── meter-renderer.js                       # レンダラー層のビルド済みバンドル
├── src/renderer/                           # レンダラー層のソースコード
├── scripts/                                # ビルド・リリースパッケージング・ベンチマーク
├── meter-collector.js                      # ローカルセッションアーカイブ読込と添付ファイル抽出コレクター
├── attachment_scan.py                      # 全形式添付ファイルの読み取り専用解析スクリプト (Office / PDF / Code)
├── AGENTS.md                               # AI エージェント専用ワンクリック導入・検証ガイド
├── install.bat / install.sh                # ワンクリック導入スクリプト
└── uninstall.bat / .sh                     # ワンクリックアンインストール・復元スクリプト
```

---

## 🛡️ セキュリティとネイティブウィンドウ補助ツール (Security & Transparency)

- **用途**：Windows リリースパッケージ内の任意コンポーネント `scripts/cli-window-helper.exe`（唯一のソース：[scripts/cli-window-helper.cs](scripts/cli-window-helper.cs)）は、プラグインポップオーバーから `agy` CLI をワンクリック起動した際に新しいコンソールウィンドウを検出し、現在のワークスペース中央へ配置して前面フォーカスを当てるためだけに使用されます。通信・永続化・常駐処理は一切含みません。
- **ビルド来歴の追跡可能性（Git 内にコンパイル済みバイナリなし）**：コンパイル済みの `scripts/cli-window-helper.exe` は Git 追跡から除外済みです。リリース同梱バイナリは以下の 2 経路でのみ `scripts/cli-window-helper.cs` から都度ビルドされ、SHA-256 で検証されます：
  1. GitHub Actions（`.github/workflows/release.yml`）が `windows-latest` ランナー上で `.NET Framework 4.0` を用いてその場でコンパイルし、`.sha256` チェックサムを生成・ジョブ間一致検証したうえで Windows ZIP に同梱；
  2. ローカルで `node scripts/package-release.js` またはソースツリーから `node cli.js install` を実行する際、ローカルの `csc.exe` でシステム一時ディレクトリへ直接コンパイル（作業ツリーには書き込まず、残留 `.exe` も再利用しません）。
- **ツールチェーンと手動再ビルドコマンド**：Windows 標準搭載の `.NET Framework 4.0` でビルドされており、いつでもソースを監査してローカル再ビルドできます：
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **セキュリティソフトの誤検知について**：約 15 KB の未署名ネイティブ補助バイナリであり、`keybd_event`・`AttachThreadInput`・`AllowSetForegroundWindow`・`CreateToolhelp32Snapshot`・`Process.Start("cmd.exe")` を呼び出すため、一部のウイルス対策エンジンでヒューリスティック警告が出ることがあります（CI での都度ビルドは来歴の透明性を確保するものであり、**すべてのウイルス対策エンジンで警告が消えることを保証するものではありません**）。
- **セキュリティソフトを無効化せずに使えるフォールバック**：`.exe` を残したくない場合やセキュリティソフトにブロックされた場合でも、対策ソフトの無効化や署名証明書の購入は不要です。`cli-window-helper.exe`（インストール先の `scripts/cli-window-helper.exe` または `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`）をそのまま削除してください。`meter-cli-launcher.js` が helper の不在または失敗を検知すると、標準の Windows コンソール `cmd.exe /d /k` を直接起動するよう自動フォールバックし、CLI の起動と対話は通常どおり機能します（自動中央配置と強制前面表示のみ省略されます）。

---

## 🤝 コミュニティ・謝辞 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**：本プロジェクトは LINUX DO コミュニティを支持・尊重しています。コミュニティの皆様の議論と交流を歓迎します。
- **コンテキストアンロック原案**：コンテキスト長制限の解析とパッチ手法を公開してくださった **Linux.do @23375** 氏に感謝します（<https://linux.do/t/topic/3117832>）。
- **PR #3（マルチモードコンテキストアンロック & agy CLI ツールチェーン）**：`ORIG / CONST / DYN` モード、実験上書きゲート解析、`cli_serializer_max_ctx` 整合、クロスプラットフォーム `unlock/` ツールおよびドキュメントを貢献してくださった **[@anyu0804](https://github.com/anyu0804)** 氏に感謝します。
- **PR #4（システム拡張ハブとハルシネーション抑制プロンプト）**：システムプロンプト `0~4` 段階の簡素化、ハルシネーション抑制制約、中国語セッションタイトル、ブランド表示、推奨構成体系を貢献してくださった **[@Jia131313](https://github.com/Jia131313)** 氏に感謝します。
- **PR #7 / #12（モデル残量クォータリング・デュアルウィンドウ・テーマ／Opt-in 保護）**：**[@Azreal2021](https://github.com/Azreal2021)** 氏および **[@Andrew-liu](https://github.com/Andrew-liu)** 氏に感謝します。
- **PR #9（2.31+ モデル料金計算・共有プール照合・3 ソース台帳リアルタイム同期）**：**[@MoiraToki](https://github.com/MoiraToki)** 氏に感謝します。
- **PR #11（サンドボックス Preload での中国語化設定ゲート安全読込）**：**[@yinshengphy](https://github.com/yinshengphy)** 氏に感謝します。
- **PR #13（ポップオーバー動的アンカー配置と展開時ジッター防止）**：**[@nocoo](https://github.com/nocoo)** 氏に感謝します。
- **PR #14（macOS 互換性評価リファレンス）**：**[@nokiy](https://github.com/nokiy)** 氏に感謝します。
- **Issue #17（`cli-window-helper` VirusTotal 検証・透明性ドキュメント・Windows CI ソースビルド提案）**：**[@riandycandra](https://github.com/riandycandra)** 氏に感謝します。
- **PR #21（繁体字中国語パネル翻訳の精緻化）**：**[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)** 氏に感謝します。
- **Issue #22（GitHub API レート制限時の公式 Atom/Web 更新フォールバック案）**：**[@zhao33079-zhao](https://github.com/zhao33079-zhao)** 氏に感謝します。
- **v0.9.0 マージ済みコード貢献者**：**[@Tswatery](https://github.com/Tswatery)**（[PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)）、**[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**（[PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)）、**[@feizaodemon](https://github.com/feizaodemon)**（[PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)）、**[@yuanyang749](https://github.com/yuanyang749)**（[PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)）の各氏に感謝します。
- **v0.9.0 採用案・互換性貢献者**：**[@JYPYYy](https://github.com/JYPYYy)**（[PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)）、**[@Nymph-Beta](https://github.com/Nymph-Beta)**（[Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)）、**[@Staaaying](https://github.com/Staaaying)**（[PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)）、**[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**（[PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)）、**[@Fengsuid](https://github.com/Fengsuid)**（[PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)）、**[@1-pluto1](https://github.com/1-pluto1)**（[PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)）、**[@lllhhhh](https://github.com/lllhhhh)**（[PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)）、**[@unie774](https://github.com/unie774)**（[PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)）、**[@XiangZheng2283](https://github.com/XiangZheng2283)**（[Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)）、**[@BetterThanAny](https://github.com/BetterThanAny)**（[Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)）、**[@jinyue806](https://github.com/jinyue806)**（[Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)）、**[@Jeffgithub0029](https://github.com/Jeffgithub0029)**（[Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)）、**[@x1051445024](https://github.com/x1051445024)**（[PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)）、**[@Hirasawa8](https://github.com/Hirasawa8)**（[PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)）、**[@shixin08052](https://github.com/shixin08052)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Xuhang0607](https://github.com/Xuhang0607)**（[PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)）、**[@Jemiking](https://github.com/Jemiking)**（[PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)）、**[@awu5425](https://github.com/awu5425)**（[PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)）、**[@MoiraToki](https://github.com/MoiraToki)**（[PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)）の各氏に感謝します。
- **初期 PR 貢献者**：**[@Lopution](https://github.com/Lopution)**（[PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)）、**[@huron09280](https://github.com/huron09280)**（[PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)）、**[@kyrie21z](https://github.com/kyrie21z)**（[PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)）、**[@startips](https://github.com/startips)**（[PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)）、**[@LC9999216](https://github.com/LC9999216)**（[PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)）、**[@zaneS085](https://github.com/zaneS085)**（[PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)）、**[@Minggle](https://github.com/Minggle)**（[PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)）、**[@Evander-8](https://github.com/Evander-8)**（[PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)）、**[@lilicocon](https://github.com/lilicocon)**（[PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)）、**[@Radiummm](https://github.com/Radiummm)**（[PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)）、**[@ltppp](https://github.com/ltppp)**（[PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)）、**[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**（[PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)）、**[@specific-person](https://github.com/specific-person)**（[PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)）、**[@Viel0320](https://github.com/Viel0320)**（[PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)）、**[@Uki1206](https://github.com/Uki1206)**（[PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)）の各氏に感謝します。
- **v0.9.4 サイクル PR 貢献者**：**[@YL1N](https://github.com/YL1N)**（[PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)）、**[@c30w](https://github.com/c30w)**（[PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)）、**[@molo-wzq](https://github.com/molo-wzq)**（[PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)）、**[@xavix-bit](https://github.com/xavix-bit)**（[PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)）、**[@davidfu-dev](https://github.com/davidfu-dev)**（[PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)）、**[@shingoxy](https://github.com/shingoxy)**（[PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)）、**[@nanyeglm](https://github.com/nanyeglm)**（[PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)）、**[@NearCai](https://github.com/NearCai)**（[PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)）、**[@Suzukitakeko](https://github.com/Suzukitakeko)**（[PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)）、**[@pinelliazz](https://github.com/pinelliazz)**（[PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)）、**[@fanglaosi](https://github.com/fanglaosi)**（[PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)）、**[@deity6](https://github.com/deity6)**（[PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)）、**[@lzk1999](https://github.com/lzk1999)**（[PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)）、**[@Boyi-Yu](https://github.com/Boyi-Yu)**（[PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)）の各氏に感謝します。
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **クライアント UI 中国語化アップストリーム**：Antigravity UI の中国語化は [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（Release `v2.34.0`）に基づいており、aabbWei および antigravity-cn-community の貢献者に感謝します。ライセンスおよび著作権表示は [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) を参照してください。

### 👥 貢献者アバター一覧 (Contributor Avatars)

最初の PR 提出順に表示しています。アバターをクリックすると各 GitHub プロフィールへ移動します。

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
