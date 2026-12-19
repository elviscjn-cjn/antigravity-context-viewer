# v1.0.58

**简体中文** · [English](#v1058-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.58_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.58_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.58_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.58.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复按 Tab 采纳预测输入时偶发重复填入两遍的问题**. 在 Lexical 受控输入框中优先通过无 DOM 污染的单次粘贴事务原子写入预测文本并保留单次撤销栈, 消除 `execCommand` 直接改动受控节点引发异步对账与跨帧保底补写叠加导致同一预测句重复出现两遍的问题, 同时新增单次建议周期跨引擎幂等锁、长按连发拦截与双写自愈校准.
- **开启右侧内置浏览器分屏时的会话名称栏通透融合与窄栏排版优化**. 完善开启内置浏览器分屏时主会话名称栏在深浅主题与动态背景下的通透融合及会话标题搜索框自然贴合收宽.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1058-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.58_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.58_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.58_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.58.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fixed Duplicate Text Insertion When Accepting Tab Predictions**. Routes Lexical composer acceptance through a single non-mutating paste command transaction before falling back to native `execCommand`, eliminating asynchronous `MutationObserver` reconciliation races that caused the post-frame fallback verifier to insert the same predicted prompt twice back-to-back, reinforced by per-suggestion idempotency locking, key-repeat filtering, and multi-frame double-write self-healing.
- **Session Titlebar Seamless Surface Fusion When Built-In Browser Is Open**. Keeps main session headers seamlessly fused and naturally sized in split-browser layouts across dark and light themes.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
