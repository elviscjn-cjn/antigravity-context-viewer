# v1.0.36

**简体中文** · [English](#v1036-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.36_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.36_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.36_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.36.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复外部模型编排器与执行器角色运行一段时间后自动消失 (PR #295)**. 在 `custom-models.js` 重写 `/v1internal:listExperiments` 响应时强制关闭 `use-aicode-mendel` 与 `shadow-call-aicode-mendel` 路由实验开关, 防止 `language_server` 周期性 Mendel 轮询直连远端覆盖已注入的自定义外部模型角色.
- **修复主进程账号 OAuth 授权唤起浏览器报错 `shell is not defined` (Issue #296)**. 在 `meter-main.js` 补齐 `electron.shell` 安全声明绑定并保留纯 Node 系统回退分支, 修复点击添加账号或重新授权时触发主进程未捕获异常的问题.
- **根治空会话完整上下文面板浅色灰底撕裂并统一语义图表色板与克制动效**. 修复浅色主题开启极光动态背景时空会话卡片落入暗色半透明背景与表头白条断层的问题, 修正 `0` 请求空会话下 `距上次请求` 空转读秒、`估算费用` 误显 `无费率` 及悬空空白画布问题, 同时新增 `chart-palette.js` 将完整上下文面板图表语义色与宿主外观强调色彻底解耦并收敛发光动效.

### 致谢

- 感谢 `AizawaHikaru233` 定位 Mendel 路由切换根因并贡献 `PR #295`.
- 感谢 `Mr-chen-05` 反馈并协助定位 `Issue #296` 账号授权弹窗异常.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1036-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.36_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.36_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.36_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.36.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix External Model Orchestrator and Worker Roles Disappearing After Runtime (PR #295)**. Force-disables `use-aicode-mendel` and `shadow-call-aicode-mendel` routing experiment flags when `custom-models.js` rewrites `/v1internal:listExperiments` responses, preventing periodic `language_server` Mendel polling from connecting directly to remote endpoints and overwriting injected custom external model roles.
- **Fix Main-Process Account OAuth Browser Launch `shell is not defined` Error (Issue #296)**. Restores safe `electron.shell` binding in `meter-main.js` while retaining the pure Node system fallback branch, fixing the uncaught main-process exception when clicking Add Account or Re-authorize.
- **Fix Light-Theme Empty-Session Full Context Panel Surface Tearing and Unify Semantic Chart Palette with Restrained Motion**. Fixes light-theme sessions with Aurora dynamic background enabled falling back to dark translucent card surfaces and header white-bar seam breaks, fixes `0`-request empty sessions ticking `Since last request`, mislabeling `Est. Cost` as `No rate`, and showing floating blank canvases, and adds `chart-palette.js` to decouple Full Session Panel semantic chart colors from host appearance accent colors with restrained glow motion.

### Credits

- Thanks to `AizawaHikaru233` for pinpointing the Mendel routing switch root cause and contributing `PR #295`.
- Thanks to `Mr-chen-05` for reporting and helping diagnose the `Issue #296` account authorization browser-launch error.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
