# v1.0.38

**简体中文** · [English](#v1038-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.38_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.38_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.38_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.38.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复 macOS 原生插件版点击重启客户端后掉钥匙串登录态的问题并补齐免 TUN 代理环境变量透传**. 关联 Issue #304 与 PR #305. 在 `launcher-config.js` 的 macOS `relaunchDesktopHost` 中优先经 `open -a` 通过系统 Launch Services 拉起 `.app` 应用包以保留完整 Bundle 身份与 `Antigravity Safe Storage` 钥匙串读取权限, 开启免 TUN 代理时通过 `open --env` 透传代理环境变量并提供三级安全回退, 同时用子 shell 包裹后台 `nohup` 回退分支消除 POSIX shell 语法报错隐患并补齐真实 `sh -n` 静态语法回归测试.

### 致谢

- 感谢 `Cshvee` 定位 `Issue #304` macOS Launch Services 钥匙串上下文根因并贡献 `PR #305`.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1038-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.38_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.38_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.38_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.38.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix macOS Keychain Login State Loss on Plugin Client Relaunch and Pass No-TUN Proxy Variables via `open --env`**. Related to Issue #304 and PR #305. Updates macOS `relaunchDesktopHost` in `launcher-config.js` to prefer launching the `.app` bundle via `open -a` through Launch Services so full bundle identity and `Antigravity Safe Storage` Keychain access are preserved, passes no-TUN proxy environment variables through `open --env` with three-tier fallback, and wraps the background `nohup` fallback in a subshell verified by real `sh -n` syntax regression tests.

### Credits

- Thanks to `Cshvee` for pinpointing the `Issue #304` macOS Launch Services Keychain context root cause and contributing `PR #305`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
