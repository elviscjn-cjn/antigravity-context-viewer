# v1.0.12

**简体中文** · [English](#v1012-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.12_native-plugin.zip`. 跨平台通用，解压至 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **标准版** `antigravity-context-viewer_1.0.12_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.

### 新功能与改进

- **新增 Antigravity 插件形态与独立侧栏面板**. 新增 `install-plugin`、`migrate-to-plugin`、`uninstall-plugin`、`plugin-status` 命令及安装脚本，支持从旧版平滑迁移并恢复原始 `app.asar`. 插件可在右侧辅助栏与左侧 Plugins 面板直接查看上下文占用、配额余量、多账号切换与启动设置，支持随时在仅侧栏和主窗口完整界面间切换，并接入独立插件更新检查.
- **新增启动器参数同步与本地上下文上限代理**. 跨平台同步桌面快捷方式与启动器的调试端口和本地代理参数，支持从面板触发客户端重启. 同步提供本地代理模式按模型调整上下文窗口上限，关闭后恢复默认上游地址.
- **补全 Remote SSH 窗口的深度会话扫描与轮次状态链路**. 将调试通道同源请求代理扩展至会话扫描、轮次状态、历史用量、额度刷新与多账号接口，修复远程 SSH 窗口下上下文解剖台、双轨结构、附件统计与执行轨迹因访问本地回环端口失败而为空的问题.
- **修复顶栏胶囊与客户端更新按钮的布局冲突**. 排除右上角更新提示按钮参与插件锚点选择、顶栏玻璃态着色与悬停翻译，避免悬停后更新按钮消失或顶栏图标偏移.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.
- 感谢在 GitHub Issues 与留言板提供复现信息与排查建议的社区用户.

</details>

<details id="v1012-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.12_native-plugin.zip`. Cross-platform bundle that extracts into `~/.gemini/config/plugins/` and activates from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Standard Edition** `antigravity-context-viewer_1.0.12_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.

### New Features & Fixes

- **Added Antigravity Plugin Edition and Sidecar Panel**. Introduced `install-plugin`, `migrate-to-plugin`, `uninstall-plugin`, and `plugin-status` commands along with install scripts and optional legacy `app.asar` restoration. Provides context usage, quota status, account switching, and launcher controls inside the auxiliary pane and Plugins sidebar, with instant toggling between sidebar-only and full main-window UI plus dedicated plugin update checks.
- **Added Cross-Platform Launcher Sync and Local Context Limit Proxy**. Synchronizes debug port and local proxy flags across Windows shortcuts, macOS launcher app, and Linux desktop entries with clean rollback on disable, alongside a local reverse proxy option for adjusting model context limits and restoring the default upstream on exit.
- **Fixed Deep Session Scan and Turn State in Remote SSH Windows**. Extended same-origin DevTools bridge forwarding to session scan, turn state, token history, quota, and account endpoints, resolving `ECONNREFUSED` failures that left context breakdown and execution traces empty in Remote SSH windows.
- **Fixed Topbar Capsule Conflict with the Client Update Button**. Isolated `app-update-button` and `manual-update-button` from topbar capsule anchoring, dynamic background styling, and hover translation so the update button remains visible and aligned.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.
- Thanks to community users who shared reproduction details and diagnostic feedback.

</details>
