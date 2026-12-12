# v1.0.19

**简体中文** · [English](#v1019-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.19_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.19_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.19_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.19.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用，并写入同一份 `checksums.txt`.

### Antigravity 2.40.0 全面适配与 #251 根治

- **全面适配 Antigravity 2.40.0 双槽位凭据存储与跨版本升级**. 完整支持 `2.40.0` `slottedTokenStorage` 双槽位（`gemini:antigravity` Classic 与 `gemini:antigravity-unified` Unified）及 `~/.gemini/antigravity-unified-session` 标志文件的凭据读写、导入、原子回滚与 `app_storage.json` 账号标识同步. 优化 `hostPid` 进程变更后的切号核验收敛与过期自愈，消除重启后卡死「待重启生效」. 同步修复跨宿主版本升级时 `install.js` 复用旧版原版备份的隐患，并核准 `2.40.0` `language_server.exe` 提示词档位、中文会话标题与上下文解锁全链路兼容.
- **修复 Windows 添加账号 OAuth 链接截断报错（#251）**. Windows 端打开外部登录链接改用 `rundll32.exe url.dll,FileProtocolHandler` 并在异常时通过环境变量 `AG_OPEN_URL` 回退 PowerShell `Start-Process`，全面弃用会截断 `&` 查询参数的 `cmd /c start`，消除 Google 登录页缺失 `response_type` 报错.

### 完整面板实时自适应与交界零色差融合

- **拖拽分栏与窗口缩放每帧实时自适应零虚空**. 移除拖拽期间对完整上下文面板的更新屏蔽与 `.fsp-card` 屏外强制隐藏，改为同帧同步流式重排与内置 `ResizeObserver` 自驱动闭环，拖拽过程中禁用卡片过渡延迟并在停止后平滑恢复. 拉宽或缩放窗口全程实时重排网格档位并同步拉伸重绘可见图表，消除拖拽右侧空白虚空与松手跳变，同时保持高频拖拽流畅度门禁全绿.
- **交界紧凑对齐与常规/动态背景零色差融合**. 收紧辅助栏完整面板与主会话区交界留白至 `6px` 基准并保持顶栏、搜索栏与卡片左边缘严格垂直对齐. 常规深浅主题动态采样主会话画布色写入 `--ag-host-chat-bg`，实现面板外围底色与左侧会话零色差融合. 开启动态光学背景时外围画布全透明穿透，粘性顶栏切换半透毛玻璃质感，消除交界深黑竖带.

### 全量设置项交互合理性重构

- **压缩与内核交互闭环重构**. 修复 `Auto 智能审批护栏` 徽章卡死「读取中…」并在已开启态支持点击档位即刻切换生效，未安装态自动置灰停用与卸载按钮. 消除「回答与工具使用规则」双重数字前缀，主按钮升级为「应用并重启语言服务」并在徽章旁提供醒目「立即重启语言服务」按钮（默认排除独立 CLI 进程保护会话不中断），同时打通「自动生成简体中文会话标题」开关即拨即写入并重启生效. 移除顶部重复的压缩进度跳转空卡，给自动压缩阈值补齐内嵌 `%` 单位与失焦回车夹紧保存，为免 TUN 代理待重启态补齐一键「立即重启客户端」按钮，并在自动探测态自动置灰安装路径清除按钮.
- **顶栏合并、父子从属置灰与视觉参数智能折叠**. 将冲突的「主窗五槽位胶囊」开关与「右上角用量呈现」合并为单一三态分段器并保持底层双向兼容. 为「面板与顶栏」「侧栏与对话」补齐全部父子从属置灰联动. 「打字预测光效」与「动态光学背景」在总开关关闭时自动折叠冗长子参数并保留独立常驻的「迎接界面彩色 Logo」开关，开启总开关或设置搜索直达子项时自动展开定位.
- **语言与关于、账号与额度及模型设置细节完善**. 客户端界面语言在选中当前已生效语言时按钮自动置灰显示「当前已生效」防止误点重启. 「账号与额度」页移除与 4 池多选芯片重复的单选下拉框，补齐阈值 `%` 单位、规则无变更置灰「已保存」与待重启一键重启客户端条. 「模型设置」页状态条与反馈区补齐一键「立即重启语言服务」按钮.

### 致谢

- 感谢社区反馈 Issue `#251` 帮助定位 Windows OAuth 外部链接截断与 `Antigravity 2.40.0` 双槽位凭据兼容问题.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1019-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.19_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.19_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.19_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.19.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Antigravity 2.40.0 Compatibility & Fix #251

- **Full Antigravity 2.40.0 dual-slot credential support and cross-version upgrade safety**. Added full read/write/import/rollback support for `2.40.0` `slottedTokenStorage` (`gemini:antigravity` Classic and `gemini:antigravity-unified` Unified) along with the `~/.gemini/antigravity-unified-session` flag file and `app_storage.json` last-login synchronization. Improved post-restart account convergence via `hostPid` tracking to prevent stale "Pending Restart" states, hardened `install.js` against reusing older host backups across host upgrades, and verified prompt tiers, Chinese session titles, and context unlock compatibility on `2.40.0` `language_server.exe`.
- **Fixed Windows OAuth URL truncation on Add Account (#251)**. Replaced bare `cmd /c start` (which truncated `&` query parameters and triggered missing `response_type` errors) with `rundll32.exe url.dll,FileProtocolHandler` and an environment-variable-passed PowerShell `Start-Process` fallback.

### Real-Time Panel Reflow & Seamless Seam Integration

- **Frame-by-frame real-time reflow during panel dragging with zero right-side void**. Removed drag-time layout skipping and offscreen card hiding on the Full Session Panel, synchronizing split-drag frames directly into single-frame reflow alongside an internal `ResizeObserver` loop. Cards and visible Canvas charts now reflow and redraw continuously during drags and window resizes while keeping high-frequency drag layout counts tightly bounded.
- **Tighter auxiliary seam and zero-delta background blending**. Tightened the auxiliary full-panel seam padding to `6px` with strict vertical alignment across the header, filter bar, and cards. Standard light and dark themes sample the live conversation canvas background into `--ag-host-chat-bg` for seamless zero-delta blending, while active Dynamic Optical Background renders the outer panel canvas transparent with frosted glass sticky headers.

### Comprehensive Settings UX Overhaul

- **Compaction & Core closed-loop interactions**. Fixed the `Auto Approval Guard` status badge stuck on "Reading…", enabled instant mode switching when already active, and disabled irrelevant controls when uninstalled. Removed duplicated numeric prefixes in prompt tier pills, upgraded the primary button to "Apply & Restart LS" alongside a dedicated "Restart LS Now" button (excluding standalone CLI processes by default), and wired the Chinese title toggle to apply and restart immediately. Removed the duplicate top compaction-progress card, added an inline `%` unit suffix with blur/Enter clamping to the auto-compact threshold, added a one-click "Restart Client Now" button for pending proxy restarts, and disabled clear/save actions when unchanged.
- **Unified topbar selector, parent-child dimming, and smart FX collapsing**. Consolidated the conflicting 5-slot capsule toggle and topbar usage selector into one three-way segmented control with full backward compatibility. Added consistent parent-child disabled dimming across Panel & Topbar and Sidebar & Chat controls. Automatically collapsed Typing Prediction Glow and Dynamic Optical Background sub-parameters when disabled while keeping the Welcome Color Logo switch always visible, with automatic expansion on enable or settings search navigation.
- **Language, Accounts, and Model Settings refinements**. Disabled the client language apply button as "Currently Active" when matching the live host language to prevent unnecessary restarts. Removed the redundant single-select dropdown in Accounts & Quota in favor of the 4-pool multi-select chips, added `%` unit suffix, dirty-state "Saved" button gating, and a pending-restart bar. Added one-click "Restart LS Now" actions next to Model Settings status and feedback bars.

### Credits

- Thanks to the community report on Issue `#251` for helping isolate Windows OAuth URL truncation and `Antigravity 2.40.0` dual-slot credential compatibility.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
