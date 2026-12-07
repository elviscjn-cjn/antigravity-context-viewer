# v1.0.14

**简体中文** · [English](#v1014-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供两个发行版本

- **插件版** `antigravity-context-viewer_1.0.14_native-plugin.zip`. 跨平台通用，解压至 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可，客户端升级后无需重新安装. 支持仅使用右侧辅助栏与 Plugins 面板，也可按需开启主窗口界面挂载.
- **标准版** `antigravity-context-viewer_1.0.14_<os>_<arch>.zip`. 保持原有安装与使用方式，适合继续沿用旧版工作流的用户.

### 新功能与改进

- **账号菜单新增 20 种面板语言选择器（#221）**. 在左下角账号上拉菜单中新增「语言」入口，点击可打开模态语言选择框，展示全部 20 种面板语言并勾选当前语言. 支持按语言代码、本地名称与英文名称搜索，选择后立即生效并持久化保存. 适配深色、浅色主题以及阿拉伯语从右到左布局，按 Esc 仅关闭语言选择框和账号菜单并将焦点返回至打开菜单的元素. 侧栏展开态单击头像保持直达个人用量页，折叠态单击头像打开账号菜单.
- **设置快捷跳转目标新增动态高亮提示（#223）**. 通过快捷入口定位到设置区块或设置项时，为目标元素展示约 1.9 秒的渐变流光描边与柔和呼吸光晕，连续跳转仅高亮最后一个目标并在定时结束后自动清除. 将 `@property` 注册至文档头部以支持 Shadow DOM 内渐变角度平滑旋转，避免覆盖目标元素原有的定位方式与伪元素，系统开启减少动态效果时仅显示静态描边.

### 致谢

- 感谢 NUTTCHGROUP 提交 #221 与 #223 贡献.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1014-en">
<summary><b>English</b></summary>

### Two Editions Included

- **Plugin Edition** `antigravity-context-viewer_1.0.14_native-plugin.zip`. Cross-platform bundle that extracts into `~/.gemini/config/plugins/` and activates from Antigravity Customizations / Plugins, surviving client updates. Works in sidebar-only mode or with full main-window UI enabled.
- **Standard Edition** `antigravity-context-viewer_1.0.14_<os>_<arch>.zip`. Preserves the existing installation flow and behavior for users who prefer the classic setup.

### New Features & Improvements

- **Added a 20-language picker to the sidebar account menu (#221)**. Added a Language entry inside the bottom-left account menu that opens a searchable modal dialog listing all 20 supported panel languages with the active language marked. Supports searching by language code, native name, and English name, applies and persists changes immediately, and works across dark, light, and Arabic RTL layouts. Pressing Escape closes only the language picker and account menu while restoring focus to the menu opener. Clicking the avatar in the expanded sidebar continues to open the personal usage page directly, while clicking it in the collapsed sidebar opens the account menu.
- **Added animated destination highlighting for settings shortcuts (#223)**. Jumping to a settings target now highlights the destination element for approximately 1.9 seconds with a rotating gradient border and subtle glow, clearing previous targets on rapid jumps and removing the highlight after expiry. Registered the `@property` angle definition in `document.head` so Shadow DOM targets animate smoothly, preserved existing target positioning and pseudo-elements, and fell back to a static outline when reduced motion is enabled.

### Credits

- Thanks to NUTTCHGROUP for contributing #221 and #223.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
