# v1.0.60

**简体中文** · [English](#v1060-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.60_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.60_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.60_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.60.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **完整跟随 Antigravity 主题配色文件与第三方主题扩展**. 支持自动读取 `~/.gemini/config/config.json` 中的 `customThemeSeedsDark` / `customThemeSeedsLight` 与已启用 JSONC 主题插件的完整表面色、前景色和边框种子, 兼容 CSS Color 4 空格分隔 `hsl()` 与 `oklch()` 语法, 修复开启 Nord、One Light 等非纯黑或非纯白主题时设置页与个人主页仍回退纯黑白底色的问题, 并支持主题变更免重启实时同步.
- **经典热力图默认对齐自适应相对分位并支持档位阈值自定义与图例区间提示**. 经典热力图默认按历史活跃日相对分位动态划档, 解决高用量套餐与高缓存会话下活跃日全部拍平为最高档颜色的问题. 在色阶自定义抽屉中新增自动分位与固定阈值切换、三档分界值编辑及轻量 / 标准 / 重度 Ultra 快捷预设, 并在底部 5 档色块图例上实时展示各档对应的真实 Token 区间, 完整覆盖 21 国界面语言.
- **精简右栏模式切换入口统一**. 移除右栏精简模式卡片内部重复的完整模式切换按钮, 统一保留客户端右上角唯一的概览模式切换键.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1060-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.60_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.60_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.60_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.60.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Full Antigravity Theme Seed & Theme Plugin Surface Sync**. Reads complete `customThemeSeedsDark` / `customThemeSeedsLight` fields from `~/.gemini/config/config.json` alongside enabled JSONC theme plugin `seeds`, adds CSS Color 4 space-separated `hsl()` and `oklch()` parsing, and removes hardcoded pure-black / pure-white surface overrides across settings and profile pages so themes such as Nord and One Light stay seamlessly unified without restarting.
- **Adaptive Quantile Bucketing, Custom Threshold Presets & Explicit Legend Ranges for Classic Heatmap**. Aligns Classic Heatmap with adaptive relative quantiles by default so high-volume active days remain clearly differentiated, adds an Automatic Quantile vs. Fixed Threshold switcher with editable cutoffs and Light / Standard / Ultra presets in the palette drawer, and displays exact token ranges on the 5-step legend across all 21 UI languages.
- **Streamlined Compact Mode Switch Entry**. Removes redundant in-card Full Mode buttons inside the compact right pane, keeping the single mode toggle in the top-right overview header.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

## v1.0.61 (2026-12-20)

### 简体中文
- 新增「使用情况和计费」全功能中心. 同时挂载于 Antigravity 设置页左侧导航栏与个人用量详细主页顶部页签. 涵盖概览与分析双视图. 5 小时与每周套餐限额同时展示下次重置倒计时及上次重置精确时刻. 提供近 30 天重置历史记录、近期套餐消耗走势、7 天与 30 天多维圆角堆叠柱状图、各重置周期消耗明细表以及本地聊天用量排行榜. 完整覆盖 21 国界面语言.
- 修复 Antigravity v2.42.0 下 AI 接管操作内置浏览器期间右侧网页区域黑屏的问题 (#354). 工作区底色统一规则与全屏动态背景画布现已严格避让 `.browser-hole-ancestor` 与激活的 `[data-browser-hole]` 透明挖洞链路, 确保底层网页画面全程透出零黑屏.
- 修复原生语音输入与输入框预测提示字重叠的问题. 补齐编辑器微任务级文本变更监听与麦克风录音态识别, 点击语音按钮或语音首字上屏瞬间预测字即刻 0 延迟清除.
- 修复企业订阅账号在无个人重置窗口时底栏偶发显示 `7D 1%` 占位值的问题, 并在精简模式右侧上下文标题栏补充一键导出会话入口 (#161).

### English
- Added the full **Usage & Billing** center in both the Antigravity Settings sidebar and the Personal Usage Profile header tabs. Includes Overview and Analytics views, 5-hour and weekly quota bars displaying both next-reset countdowns and exact last-reset timestamps, a 30-day reset history journal, recent consumption trajectory, 7-day / 30-day rounded stacked bar charts (grouped by Interface, Model, Thinking Effort, or Token Breakdown), per-period consumption history, and a local chat usage leaderboard across all 21 UI locales.
- Fixed right-pane built-in browser blackout while AI controls the browser on Antigravity v2.42.0 (#354). Workspace surface color rules and the full-viewport dynamic background canvas now preserve `.browser-hole-ancestor` transparency and punch an `evenodd` hole over active `[data-browser-hole]` bounds.
- Fixed inline prediction ghost text overlapping with native voice dictation. Added microtask Lexical DOM mutation tracking and active microphone detection so predictions clear immediately (`0ms`) when voice input starts or emits its first character.
- Filtered out `<= 1%` placeholder sentinel values on enterprise shared quota pools without individual reset buckets, and added a quick session export icon to the Compact right-pane Context header (#161).

