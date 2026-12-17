# v1.0.43

**简体中文** · [English](#v1043-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.43_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.43_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.43_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.43.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **设置分类导航栏与分段选择器升级为药丸型液态玻璃滑动设计**. 移除顶部五分类设置导航栏原有的硬角方框与紫色描边底线, 统一重设计为完整胶囊圆角 `999px` 半透明凹槽轨道与带边缘镜面高光的液态玻璃药丸滑块, 同步升级页面内全部 `.ag-ns-seg` 与模式预设分段胶囊并适配深浅双主题及窄窗口紧凑布局.
- **支持点按弹簧滑动与按住左右拖拽透镜交互**. 点击任意分类标签时采用可打断二阶弹簧平滑过渡, 按住药丸滑块直接左右拖动时支持实时跟手滑行、边界橡皮筋阻尼与途径标签透镜浮起微放大视觉反馈, 松手后按速度动量自动吸附落位并在静止后立即停止动画帧以保持空闲零帧率消耗.
- **完整保留键盘漫游与无障碍降级支持**. 兼容左右方向键、`Home`、`End` 键盘导航以及系统减弱动效、减弱透明度与高对比度偏好自动降级.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1043-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.43_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.43_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.43_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.43.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Redesign Settings Navigation and Segmented Controls as Liquid Glass Pill Tabs**. Replaces the rectangular purple-bordered category tabs with a full-capsule `999px` recessed glass track and a specular-rimmed floating glass pill indicator across both the top five-category bar and all `.ag-ns-seg` segmented controls in dark, light, and narrow responsive layouts.
- **Support Interruptible Click Spring Motion and Pointer Drag Lens Scrubbing**. Clicking any tab glides smoothly via interruptible second-order spring physics, while pressing and dragging scrubs the floating glass lens across labels with rubber-band edge damping, passing-label lens magnification, velocity-projected snap on release, and zero idle `requestAnimationFrame` usage once settled.
- **Preserve Full Keyboard Navigation and Accessibility Fallbacks**. Retains `ArrowLeft`, `ArrowRight`, `Home`, and `End` keyboard roving focus alongside automatic fallbacks for `prefers-reduced-motion`, `prefers-reduced-transparency`, and `prefers-contrast`.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
