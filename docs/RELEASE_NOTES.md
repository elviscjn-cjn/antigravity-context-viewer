# v1.0.42

**简体中文** · [English](#v1042-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.42_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.42_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.42_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.42.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **新增实时工作步骤与思考过程汉化引擎**. 在对话执行流中实时汉化 `Thought`、`Running`、`Ran`、`Started`、`Message from`、`Working` 等动作状态词、工具执行摘要与展开后的英文思考碎碎念, 并自动同步 `GEMINI.md` 中文步骤摘要规则引导新对话直接输出中文步骤.
- **免额外购买翻译 API 的多通道回退与技术实体保护**. 内置免 Key 代理穿透翻译、已配置外部轻量模型与账号内置低档模型三级回退以及本地持久化 LRU 缓存, 翻译前自动锁定文件名、路径、时间戳、环境变量、命令行参数、反引号代码与编号不被误翻, 同时严格隔离正式回复 Markdown 正文与代码块.
- **外观与语言设置新增独立开关与无损还原**. 在设置页客户端界面语言与品牌卡片新增实时工作步骤与思考过程汉化开关并补齐 21 种语言文案, 中文客户端默认开启, 关闭开关时立即将页面已翻译步骤无损还原为原始英文并同步移除规则标记块.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1042-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.42_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.42_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.42_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.42.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Add Live Work Steps and Thought Process Chinese Localization**. Translates live agent execution steps including `Thought`, `Running`, `Ran`, `Started`, `Message from`, `Working`, dynamic tool summaries, and expanded English thought blocks in place, while syncing a managed `GEMINI.md` rule block so new turns emit Chinese step summaries natively.
- **Zero-Key Multi-Channel Fallback with Technical Token Preservation**. Combines proxy-aware keyless translation, configured external lightweight models, and built-in low-tier model fallback with persistent LRU caching. Masks file paths, filenames, timestamps, environment variables, CLI flags, inline code, and issue numbers before translation while leaving assistant Markdown replies and code blocks untouched.
- **Dedicated Settings Switch and Lossless English Restoration**. Adds a toggle under Client UI Language and Brand across all 21 locales, enabled by default when Chinese UI localization is active, and restores original English DOM text and cleans up the `GEMINI.md` rule block immediately when turned off.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
