# v1.0.46

**简体中文** · [English](#v1046-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.46_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.46_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.46_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.46.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **彻底根除设置页快速切换标签页与切换深浅色模式误关弹窗问题**. 按下瞬间即刻锁定指针捕获并交由浏览器隐式释放, 在窗口捕获阶段吸收本手势杂散鼠标与点击事件及切页后 `320ms` 幽灵点击, 动态避让宿主右上角关闭按钮热区并保持吸顶滚动偏移恒定不跳变, 为全部分段胶囊与太阳月亮主题球补齐点击收敛与延后提交, 同时新增设置弹窗打开期间对左上角顶栏三态日夜开关的遮罩穿透转发与 `1.5s` 主题翻转挂载护栏.
- **重构深色与浅色纯透明光学凸透镜放大镜 Liquid Glass 标签栏与分段胶囊**. 采用超椭圆球冠中心 `1.32x` 连续可导凸透镜放大叠加胶囊边缘 Snell 斜面挤压弯曲与仅限边缘圆弧斜面带加权的三通道棱镜色散, 实现中心文字零彩边与零未折射残影及零内胶囊双轮廓, 并将深色模式全面重标定为无底槽灰雾与无竖纹栅格的纯透明水晶毛玻璃按钮, 直接透出客户端设置页原生深色底景, 仅靠精细物理法线镜面折射亮边与深色悬浮投影成形.
- **补充光学位移场与防关窗自动化测试矩阵**. 新增连续球冠放大位移场、边缘斜面色散权重、Backdrop 压平防残影、滤镜与贴图 LRU 缓存回收、快速连点与越界拖拽防关窗及顶栏日夜开关遮罩穿透转发等全套回归测试.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1046-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.46_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.46_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.46_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.46.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Eliminated Accidental Settings Modal Closure During Rapid Tab and Theme Switching**. Locks pointer capture immediately on press with browser-managed implicit release, absorbs gesture-stray mouse and click events plus `320ms` post-switch ghost clicks at the window capture layer, dynamically clears the host top-right close button hit zone while preserving sticky scroll offsets, unifies click containment and deferred selection across all segmented controls and the theme orb, and adds backdrop pass-through forwarding for the top-left menubar tri-state theme switch alongside a `1.5s` theme-flip mount guard.
- **Crystal-Transparent Optical Magnifying Lens Liquid Glass Tabs and Segmented Pills**. Introduces a `1.32x` C1-continuous superellipse dome magnifying displacement field with capsule-edge Snell bezel squeeze and rim-weighted chromatic dispersion for zero center text fringing, zero unrefracted edge ghosting, and zero inner-pill double outlines, while recalibrating dark mode to a crystal-transparent frost-free and grid-free glass button that reveals the native `#181818` host surface framed by crisp specular Fresnel rims.
- **Expanded Optical and Modal-Safety Automated Test Coverage**. Adds regression tests covering dome displacement continuity, rim-only dispersion weighting, backdrop alpha flattening, LRU filter eviction, rapid tab and theme switching, and menubar tri-switch backdrop pass-through.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>
