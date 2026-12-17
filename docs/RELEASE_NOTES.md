# v1.0.40

**简体中文** · [English](#v1040-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.40_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.40_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.40_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.40.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **引入 Rust 原生辅助引擎 `acv-native` 与 Python 双轨平滑回退机制**. 在 Windows x64 安装包与插件包中随附静态编译的 `acv-native.exe`, 原生支持压缩后回水 Hook、防长链静默汇报 Hook 与本地附件扫描. 未安装 Python 3.10+ 的 Windows 环境也能直接开启两项 Hook 并完成图片、文本及 PDF 页数 Token 估算.
- **原生与 Python 兼容隔离设计**. 二进制独立落盘至用户状态目录与 `~/.gemini/config/hooks/` 下的内容寻址副本, 不写入 `app.asar`, 升级换名回收并自动清理旧副本. 保留原有 `.py` 脚本部署与校验, Office 文档与已安装 Python 时的 PDF 文本层统计继续优先走 Python, 原生引擎不可用或版本指纹变化时自动回退 Python, 并支持通过 `AG_METER_NATIVE=0` 全局切换回 Python.
- **设置面板原生引擎就绪状态与 21 语言补齐**. 面板自动识别原生引擎就绪状态, 无 Python 时不再拦截开启开关, 同时同步补齐全部 21 种语言包文案与 6 平台交叉构建工作流.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1040-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.40_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.40_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.40_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.40.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Introduce Rust Native Engine `acv-native` with Dual-Track Python Fallback**. Ships a statically linked `acv-native.exe` in Windows x64 and plugin bundles covering post-compact rehydration, anti-silence progress nudge, and local attachment scanning. Windows environments without Python 3.10+ can now enable both hooks directly and scan images, text files, and PDF page counts.
- **Isolated Native Storage and Smooth Compatibility**. Native binaries deploy to content-addressed paths under the user state directory and `~/.gemini/config/hooks/` outside `app.asar` to avoid Windows file lock conflicts on upgrade. Existing `.py` deployment and verification remain intact, Office files and PDF text extraction keep using Python when available, parity pin mismatches fall back automatically to Python, and `AG_METER_NATIVE=0` disables native routing on demand.
- **Panel Native Ready State and 21-Language Parity**. Settings UI now unlocks hook switches whenever the native engine is ready, updates status text across all 21 locales, and adds a 6-platform cross-build workflow.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
