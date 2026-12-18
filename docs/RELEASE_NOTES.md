# v1.0.53

**简体中文** · [English](#v1053-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.53_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.53_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.53_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.53.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **统一预测推理后端下拉菜单与输入框原生视觉组件**. 将「打字预测光效」中的「预测推理后端」、「指定预测模型」以及设置页其余下拉框统一接入药丸形 `.ag-ns-dd-wrap` 深浅自适应圆角对勾浮层菜单, 消除深色模式下浏览器原生白底浅字 `<option>` 弹窗与粗紫焦点框, 同时统一自定义端点输入框至 `.ag-ns-input` 规范并修复 Shadow DOM 下互斥条件行 `[hidden]` 收起样式优先级.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1053-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.53_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.53_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.53_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.53.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Unified Pill Popover Dropdowns and Input Controls for Prediction Backends**. Integrates the `Prediction Inference Backend`, `Prediction Model`, and remaining Settings `<select>` controls into the unified pill-shaped `.ag-ns-dd-wrap` theme-adaptive popover listbox with checkmark indicators, eliminating native white `<option>` popups and raw focus outlines in dark mode while aligning custom endpoint inputs with `.ag-ns-input` and fixing `.ag-ns-row[hidden]` collapsing specificity in Shadow DOM.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
