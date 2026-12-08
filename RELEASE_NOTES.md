# v1.0.14

**简体中文** · [English](#v1014-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.14_plugin.zip`. 跨平台通用，解压后目录名为 `context-viewer`，放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.14_native-plugin.zip`. 供 v1.0.13 及留在 `context-meter` 文件夹的插件版应用内自动更新使用，手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.14_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.

### 改名与迁移说明

- **插件目录与产品名称统一为 Context Viewer**. 界面、命令行与文档中不再使用旧名 Context Meter，新安装插件的文件夹名改为 `context-viewer`（界面显示名仍为 `AGY-Context`）.
- **旧版应用内自动更新说明**. 通过应用内自动更新升级后，插件会继续留在原 `context-meter` 文件夹内运行，后续应用内更新也在原文件夹内完成，功能、设置、账号与历史用量不受影响.
- **手动迁移到新文件夹**. 如需将旧文件夹换成 `context-viewer`，请先完全退出 Antigravity 客户端，再下载上方的 `_plugin.zip` 解压后运行 `install-plugin` 自动备份并迁移. 请勿直接把 `context-viewer` 文件夹复制到 `plugins` 目录与旧 `context-meter` 文件夹并存.

### 新功能与改进

- **账号菜单新增 20 种面板语言选择器（#221）**. 在左下角账号上拉菜单中新增「语言」入口，点击可打开模态语言选择框，展示全部 20 种面板语言并勾选当前语言. 支持按语言代码、本地名称与英文名称搜索，选择后立即生效并持久化保存. 适配深色、浅色主题以及阿拉伯语从右到左布局，按 Esc 仅关闭语言选择框和账号菜单并将焦点返回至打开菜单的元素. 侧栏展开态单击头像保持直达个人用量页，折叠态单击头像打开账号菜单.
- **设置快捷跳转目标新增动态高亮提示（#223）**. 通过快捷入口定位到设置区块或设置项时，为目标元素展示约 1.9 秒的渐变流光描边与柔和呼吸光晕，连续跳转仅高亮最后一个目标并在定时结束后自动清除. 将 `@property` 注册至文档头部以支持 Shadow DOM 内渐变角度平滑旋转，避免覆盖目标元素原有的定位方式与伪元素，系统开启减少动态效果时仅显示静态描边.
- **多语言与交互细节修复**. 修复精简模式下切换面板语言后个人用量主页未即时刷新的问题. 为语言选择框及全部插件浮层补齐标题栏防拖动与外侧点击关闭交互，放大关闭按钮点击区域. 修正侧栏收起与悬停滑出状态下点击头像的行为，保持卡片完整外观并直达账号菜单. 补齐全部 20 种语言在悬浮卡片、请求记录表、热力图、侧栏面板与设置页中的遗漏译文，并防止客户端界面汉化误改插件外语文字. 将自定义回复指令纳入设置搜索，确保全部插件设置均可按当前语言检索并直达定位.

### 使用提示

- **设置搜索直达**. 自 v1.0.0 起，全部插件设置（含外层设置分类、账号与额度、输入框流光、压缩进度与自定义回复指令）均可在 Antigravity 设置窗口顶部的搜索栏中直接搜索并一键跳转高亮定位.

### 致谢

- 感谢 NUTTCHGROUP 提交 #221 与 #223 贡献.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1014-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.14_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.14_native-plugin.zip`. Used for in-app auto-updates from v1.0.13 and plugins remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.14_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.

### Rename & Migration Notes

- **Unified Product & Plugin Folder Name (`context-viewer`)**. User-facing UI, CLI messages, and documentation now consistently use Context Viewer instead of Context Meter, and fresh plugin installs use the `context-viewer` folder (displayName remains `AGY-Context`).
- **In-App Auto-Updates from Legacy Folder**. Updating from inside the app keeps the plugin in its original `context-meter` folder, and future in-app updates continue updating in place with all features, settings, accounts, and usage history unaffected.
- **Switching to the New Folder**. To migrate to `context-viewer`, quit Antigravity completely first, then extract `_plugin.zip` and run `install-plugin` to safely back up and migrate. Do not copy `context-viewer` directly into `plugins/` alongside an existing `context-meter` folder.

### New Features & Improvements

- **Added a 20-language picker to the sidebar account menu (#221)**. Added a Language entry inside the bottom-left account menu that opens a searchable modal dialog listing all 20 supported panel languages with the active language marked. Supports searching by language code, native name, and English name, applies and persists changes immediately, and works across dark, light, and Arabic RTL layouts. Pressing Escape closes only the language picker and account menu while restoring focus to the menu opener. Clicking the avatar in the expanded sidebar continues to open the personal usage page directly, while clicking it in the collapsed sidebar opens the account menu.
- **Added animated destination highlighting for settings shortcuts (#223)**. Jumping to a settings target now highlights the destination element for approximately 1.9 seconds with a rotating gradient border and subtle glow, clearing previous targets on rapid jumps and removing the highlight after expiry. Registered the `@property` angle definition in `document.head` so Shadow DOM targets animate smoothly, preserved existing target positioning and pseudo-elements, and fell back to a static outline when reduced motion is enabled.
- **Localization and interaction fixes**. Fixed personal usage home not updating immediately after switching panel language in compact mode. Added titlebar drag protection and safe outside-click dismissal to the language dialog and plugin overlays with an enlarged close button hit area. Fixed avatar click behavior when the sidebar is collapsed or peeking on hover so the card stays intact and opens the account menu. Completed missing translations across all 20 languages for hover cards, the requests table, heatmaps, the sidecar panel, and settings, while preventing host Chinese localization from overwriting non-Chinese plugin text. Added custom reply instructions to settings search so every plugin setting can be found and jumped to directly.

### Usage Tips

- **Direct Settings Search**. Available since v1.0.0: every plugin setting (including general categories, Accounts & Quota, Composer Glow, Compaction Progress, and Custom Reply Instructions) can be searched directly in the Antigravity Settings search bar to jump straight to and highlight the destination.

### Credits

- Thanks to NUTTCHGROUP for contributing #221 and #223.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
