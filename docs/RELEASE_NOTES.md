# v1.0.27

**简体中文** · [English](#v1027-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.27_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.27_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.27_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.27.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复 Antigravity `2.40.0` Unified 账号切换后退回登录页 (#275)**. 补齐写入系统凭据 `gemini:antigravity-unified` 时的 `unified: true` 与 43 字符 base64url `writer_id` 字段, 并在 Windows 超过 `2500` 字节省略 `id_token` 的回退分支中同样完整保留上述字段. 解析与导入已有 Unified 系统凭据时自动识别保留合法 `writer_id` 与 `auth_method`, 同时保持 Classic 槽位数据结构不变.
- **全新 3D 纯英文母版 21 国语言宣传图与说明文档 (#274)**. 同步升级根目录 `README.md` 与 `docs/readme/` 下全部 20 份多语言说明文档的 3D 视觉宣传图与全周期导览说明.

### 致谢

- 感谢 @KyoukoHanst 对 `#275` 的根因分析与 Windows 11 + Antigravity `2.40.0` 实机验证.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1027-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.27_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.27_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.27_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.27.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix Antigravity `2.40.0` Unified account switch returning to sign-in (#275)**. Writes `unified: true` and a 43-character base64url `writer_id` into the `gemini:antigravity-unified` credential slot, preserving both fields even when Windows trims `id_token` over the `2500`-byte limit. Existing `writer_id` and `auth_method` values are retained across Unified imports and switches while keeping the Classic slot payload untouched.
- **3D English-master 21-language promo visuals and README refresh (#274)**. Updates the root `README.md` and all 20 localized guides under `docs/readme/` with the new 3D full-lifecycle feature visuals.

### Credits

- Thanks to @KyoukoHanst for the root-cause analysis and real-device verification of `#275` on Windows 11 + Antigravity `2.40.0`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
