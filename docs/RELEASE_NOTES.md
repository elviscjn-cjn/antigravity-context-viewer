# v1.0.35

**简体中文** · [English](#v1035-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.35_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.35_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.35_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.35.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **精准修复上下文面板「记忆文件」真源采集, 全局 `GEMINI.md` 识别与已禁用插件过滤 (Issue #292)**.
  - **补齐全局 `GEMINI.md` 扫描与安全预览**. 新增对全局 `~/.gemini/GEMINI.md` (`scope: 'user'`) 的环境扫描, 并在上下文面板内支持安全点击预览.
  - **过滤已禁用插件规则与即时缓存失效**. 读取 `~/.gemini/config/config.json` 严格跳过 `enabled === false` 的已禁用插件规则目录, 并将 `GEMINI.md` 与 `config.json` 指纹纳入缓存键实现改动即时生效.
  - **真源提取宿主实际注入规则与明确回退标注**. 直接从当前会话数据库 `gen_metadata` 提取宿主实际注入的 `<RULE[...]>` 列表, 包含 `<RULE[user_global]>` 与当前工作区 `AGENTS.md`, 并按字节比例分摊宿主实报 `Rules` Token 数. 当回退至本机静态扫描时, 在 21 国语言下明确标注 `本机扫描 · 未确认加载` / `Local scan · unconfirmed`.

### 致谢

- 感谢 Satleixn 提交详细最小复现脚本并协助定位 Issue #292.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1035-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.35_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.35_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.35_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.35.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Accurate Context Panel "Memory Files" Ground-Truth Collection, Global `GEMINI.md` Detection, and Disabled Plugin Filtering (Issue #292)**.
  - **Global `GEMINI.md` Scanning and Safe Preview**. Adds environment scanning for global `~/.gemini/GEMINI.md` (`scope: 'user'`) with safe in-panel click-to-preview support.
  - **Disabled Plugin Rule Filtering and Instant Cache Invalidation**. Reads `~/.gemini/config/config.json` to strictly skip rule directories of plugins where `enabled === false`, and includes both `GEMINI.md` and `config.json` fingerprints in the cache key so changes take effect immediately.
  - **Host-Injected Rule Ground Truth and Explicit Fallback Labeling**. Extracts the exact host-injected `<RULE[...]>` list directly from the current session database `gen_metadata`, including `<RULE[user_global]>` and the active workspace `AGENTS.md`, allocating the host-reported `Rules` token count proportionally by byte size. When falling back to local static scanning, explicitly labels entries as `Local scan · unconfirmed` / `本机扫描 · 未确认加载` across all 21 languages.

### Credits

- Thanks to Satleixn for providing a detailed minimal reproduction script and helping pinpoint Issue #292.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
