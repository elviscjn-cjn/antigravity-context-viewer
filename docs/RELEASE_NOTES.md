# v1.0.24

**简体中文** · [English](#v1024-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.24_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.24_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.24_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.24.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 问题修复与兼容改进

- **修复原生插件模式下宿主恢复守护状态误判、手动误开启导致双后台 CDP 抢注 `403 Forbidden` 并新增启动自动自愈 (#268)**. 在 `lib/live-host.js` 的 `/host-guard-status` 与 `/host-guard-action` 路由补传 `isNativePlugin` 标记, 原生插件模式下返回 `official_plugin_managed` 托管状态并在服务端与 `lib/host-guard.js` 底层双重拦截 `enable` 与 `recover` 误操作. 在 `sidecars/panel/main.mjs` 启动期新增自动自愈流程, 自动停用并清理旧版残留的外置守护进程、`host-guard-launcher.vbs`、Windows 登录自启、`guard.lock` 与失效 `.live-session.json`, 并将 `hostGuard` 恢复为干净默认态. 同步在设置页将原生插件模式的宿主守护开关置灰只读、展示官方插件托管说明并补齐全部 21 种语言词典.
- **修复插件版安装或在线更新重启后因缺少 `meter-webhook.js` 导致账号无法识别并报错的问题 (#267)**. 在 `lib/native-plugin-installer.js` 的 `NATIVE_PLUGIN_FILES` 清单中补齐 `meter-webhook.js`, 避免 `_plugin.zip`、`install-plugin` 与应用内自动更新漏拷该模块. 同时在 `lib/meter-accounts.js` 与 `lib/meter-collector.js` 中为 `./meter-webhook` 增加安全容错降级加载, 保障从 `1.0.20–1.0.23` 直接在线升级的存量用户在模块缺失时账号识别、快捷切号与设置读写仍正常运行. 在 `applyUpdateAsync` 原生插件更新分支新增新版包内安装器优先委托机制, 并把 `native-plugin-installer.js` 与 `restore.js` 一并纳入发布清单静态门禁检查.
- **修复回复底部操作栏「分享 / 导出」图标明暗不一致的问题**. 移除该按钮额外叠加的 `0.72` 透明度与次级暗色覆盖样式, 使其颜色、字重与左侧原生复制、分支、点赞按钮保持一致.

### 仓库结构与文档更新

- **规范化收拢源码仓库根目录结构**. 将 `138+` 个测试套件统一归入 `tests/`、`40` 个内部运行时模块归入 `lib/`、多语种与二级文档归入 `docs/`, 同时保持所有发布压缩包 `.zip` 内部平铺结构与历史版本应用内自动更新兼容.
- **同步更新全仓 21 种语言 README 文档**. 更新至最新功能架构、官方原生插件安装指引与 Antigravity `2.34.0–2.40.0+` 兼容说明, 补齐完整版挪威语 Bokmål `README.nb-NO.md`, 并补充 `v1.0.2–v1.0.23` 社区贡献者署名.

### 致谢

- 感谢 @TimeseekerKK 在 `#268` 精准定位原生插件模式下宿主守护状态误判与双后台 CDP 通信冲突 `Forbidden` 问题.
- 感谢 @xiaohaocn 在 `#267` 及时反馈插件版更新重启后账号识别异常问题并附上完整报错截图.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1024-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.24_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.24_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.24_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.24.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### Fixes & Compatibility

- **Fixed host-guard state misdetection in native plugin mode, prevented dual-backend CDP `403 Forbidden` conflicts, and added startup self-healing (#268)**. Passed `isNativePlugin` in `lib/live-host.js` `/host-guard-status` and `/host-guard-action` routes so native plugin installs report `official_plugin_managed` and block manual `enable` or `recover` calls in both the bridge and `lib/host-guard.js`. Added startup self-healing in `sidecars/panel/main.mjs` to stop and clean up legacy external guard processes, `host-guard-launcher.vbs`, Windows autostart entries, `guard.lock`, and stale `.live-session.json` files while resetting `hostGuard` to a clean default state. Updated the settings UI to render the switch as disabled and plugin-managed across all 21 supported languages.
- **Fixed account detection error after native plugin install or in-app auto-update due to missing `meter-webhook.js` (#267)**. Added `meter-webhook.js` to `NATIVE_PLUGIN_FILES` in `lib/native-plugin-installer.js` so `_plugin.zip`, `install-plugin`, and in-app updates always deploy the module. Added safe fallback loading for `./meter-webhook` in `lib/meter-accounts.js` and `lib/meter-collector.js` so existing `1.0.20–1.0.23` plugin users upgrading in-app continue to detect accounts, switch accounts, and read or save settings without crashing. Updated `applyUpdateAsync` to prefer the verified installer bundled inside the extracted update archive, and added `native-plugin-installer.js` and `restore.js` to the release manifest static gate.
- **Fixed inconsistent color and opacity on the turn-footer Share / Export icon**. Removed the extra `0.72` opacity and secondary dim color override so the icon matches the adjacent native Copy, Branch, and Vote buttons in tone and weight.

### Repository Layout & Documentation

- **Reorganized the source repository root**. Moved `138+` test suites into `tests/`, `40` internal runtime modules into `lib/`, and multi-language plus secondary docs into `docs/`, while keeping the flat layout inside all `.zip` release bundles compatible with historical in-app auto-updaters.
- **Updated all 21 README translations**. Refreshed feature architecture, native plugin installation steps, and Antigravity `2.34.0–2.40.0+` compatibility notes, completed the Norwegian Bokmål translation `README.nb-NO.md`, and updated `v1.0.2–v1.0.23` community contributor credits.

### Credits

- Thanks to @TimeseekerKK for accurately reporting the native plugin host-guard misdetection and dual-backend CDP `Forbidden` conflict in `#268`.
- Thanks to @xiaohaocn for the timely report and full error details in `#267`.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
