# v1.0.52

**简体中文** · [English](#v1052-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.52_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.52_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.52_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.52.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **智能预测独立推理后端解耦与主账号严格隔离**. 采纳社区 `#161` 留言板建议, 在「外观 -> 打字预测光效」中为实时打字续写与空框下一句预测新增四档独立推理后端选择, 支持直接复用「模型提供方」已录入的轻量外部模型且无需开启全局槽位替换、独立配置 OpenAI Chat Completions 兼容端点及本地免 Key `Ollama` 或 `LM Studio` 离线运行、仅开启第 `1` 层本地瞬时前缀补全零网络请求模式以及兼容当前主账号模式. 选择外部模型提供方或自定义端点后默认开启「严格隔离主账号」锁, 超时或异常时直接静默弃权并禁止回退调用 `CloudCode` 或宿主 `GetModelResponse`, 同时开启下一句预测不再强制要求开启 Google 直连接口开关, 消除主账号风控与额度消耗顾虑.

### 致谢

- 感谢社区用户 EnchantedCrystalSword 在 `#161` 留言板提出的智能预测后端解耦与严格隔离方案建议.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community contributors.

</details>

<details id="v1052-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.52_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.52_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.52_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.52.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Decoupled Prediction Inference Backends and Strict Host Account Isolation**. Adopting community feedback from `#161`, adds four selectable inference backends under `Appearance -> Typing Prediction Glow` for both inline typeahead continuation and empty-box next-prompt prediction. Supports reusing lightweight models already configured in `Model Providers` without enabling global slot replacement, configuring an independent OpenAI-compatible endpoint or keyless local `Ollama` and `LM Studio` instance, running a zero-request `Local Only` tier-1 completion mode, or keeping the default host account backend. Enables `Strict Host Account Isolation` by default on external and custom backends so timeouts or errors silently abstain without falling back to `CloudCode` or `GetModelResponse`, and skips the Google direct-API risk prompt when Google endpoints are untouched.

### Credits

- Thanks to EnchantedCrystalSword for proposing the decoupled prediction inference backend design in `#161`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
