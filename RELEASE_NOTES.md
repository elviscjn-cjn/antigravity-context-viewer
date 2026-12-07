# v1.0.13

**简体中文** · [English](#v1013-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.13_native-plugin.zip`. 跨平台通用，解压至 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **标准版** `antigravity-context-viewer_1.0.13_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.

### 修复与改进

- **修复「添加当前账号」总读取旧账号的问题（#218）**. 导入当前客户端账号改为按单一来源整组提取邮箱与凭据，不再优先读取 `state.vscdb` 中残留的旧账号，也不跨来源混拼 token 与邮箱. 运行中客户端与系统凭据不一致时会直接提示在客户端重新登录后再添加. 同时在活跃账号检测中接入系统凭据并增加 30 秒内存缓存，切号或导入成功后立即清空缓存.
- **修复 Windows 缺少 .NET Framework 4.x 时反复弹出 `cli-window-helper.exe` 错误框的问题（#219）**. 在调用 Windows 11 DWM 外框同步、启动 CLI 终端及安装部署前增加 .NET Framework 4.5+ 只读注册表预检与进程级缓存; 检测到运行时不可用时自动跳过辅助程序，CLI 直接改用标准控制台启动. 同时为 DWM 同步增加单飞门控与失败自动熔断机制，去掉失败后反复重试逻辑，避免切窗口或切主题时持续弹窗.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.
- 感谢提交 #218、#219 复现信息与截图的社区用户.

</details>

<details id="v1013-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.13_native-plugin.zip`. Cross-platform bundle that extracts into `~/.gemini/config/plugins/` and activates from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Standard Edition** `antigravity-context-viewer_1.0.13_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.

### Fixes & Improvements

- **Fixed "Add Current Account" reading stale accounts (#218)**. Client account import now extracts email and tokens from a single matching source instead of preferring stale `state.vscdb` entries or mixing fields across sources. When the running client disagrees with OS credentials, import is rejected with a clear prompt to sign in again. Active account detection now falls back to OS credentials with a 30-second in-memory cache that clears immediately after account switch or import.
- **Fixed repeated `cli-window-helper.exe` error dialogs on Windows without .NET Framework 4.x (#219)**. Added a read-only registry check for .NET Framework 4.5+ with process-level caching before Win11 DWM border sync, CLI launch, and installer deployment. When unavailable, the helper is skipped and CLI launches directly in the standard console. Added in-flight gating and failure circuit-breaking to DWM border sync so errors stop retrying across focus and theme events.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.
- Thanks to the community members who reported #218 and #219.

</details>
