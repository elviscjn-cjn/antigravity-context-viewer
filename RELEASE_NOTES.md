# v0.9.9

**简体中文** · [English](#v099-en)

<details open>
<summary><b>简体中文</b></summary>

### 真实聊天输入框四色环绕流光

- 灵感取自 Google AI 时代视觉语言, 以 Energy 隐喻与 hue-shifting 渐变光感为核心, 将四色环绕流光与发送加速收束集成至真实聊天输入框边缘.
- 基于 WebGL 逐像素圆角矩形 SDF 着色器实现连续周期四色光谱、线性 RGB 混色与二维高斯扩散外晕, 深浅双主题自适应混合无暗色底板, 在 WebGL 不可用或上下文丢失时自动切换至纯 CSS 兜底并在恢复后无缝切回.
- 跟随宿主 Enter 与 Ctrl+Enter 发送偏好并内置输入法组合态及 Shift+Enter 换行防误触, 支持多窗格独立响应、侧栏拖动实时同步、非激活淡出自动停帧与系统减弱动效静态降级, 悬停底栏信息或右上角额度圆环时常驻光环保持显示与持续旋转.

### 原生设置独立页面「输入框流光」

- 在原生设置左侧「账号与额度」之后、「项目列表」之前新增独立配置页「输入框流光」, 顶部内置同源实时预览框与「测试发送」入口, 调整参数与切换主题即时可见.
- 首屏提供总开关、「去除光晕」纯线条开关、流光彗星 / 整圈流光 / 轻呼吸光晕、仅发送时 / 有字待发时 / 输入框聚焦时 / 常驻流光四种触发时机, 以及 Google、冷调克制、四角星原标与自定义配色预设.
- 下方默认收起「高级光学与配色参数」, 展开后支持调节四色归一化权重、环绕周期、光带占比、灯丝线宽、外晕强度 0.00x 至 2.00x 联动扩散收紧、打字微脉冲及一键恢复默认, 常驻模式下打开设置时背景真实输入框同步保持常亮.

### 输入框底栏状态条对齐方式自选

- 在 Context Meter 设置页新增「底栏对齐方式」, 默认改为「居中」, 支持「铺开」「居中」「靠右」三态即时切换与持久化保存, 同步适配分屏多窗格底栏与窄宽自动换行布局.

### 个人用量配色持久化修复

- 修复 Antigravity 重启切换本地随机端口后个人 Token 用量热力图配色、额度池自定义色与月度视图偏好丢失并回退默认蓝色的问题, 现已同步写入硬盘配置并在冷启动首帧自动恢复.

Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v099-en">
<summary><b>English</b></summary>

### Ambient Four-Color Composer Border Glow

- Inspired by Google in the AI Era visual language, centered on the Energy visual metaphor and hue-shifting gradient luminescence, bringing a four-color ambient border glow and send-burst animation directly to the real chat composer.
- Rendered with a per-pixel WebGL rounded-rectangle SDF shader featuring a continuous periodic four-color spectrum, linear RGB blending, and 2D isotropic Gaussian bloom across dark and light themes without dark backdrop artifacts, with automatic pure-CSS fallback and seamless recovery on WebGL context loss.
- Follows host Enter and Ctrl+Enter send preferences while guarding against Shift+Enter newlines and IME composition commits, with split-pane isolation, live sidebar-resize geometry sync, zero-frame idle rAF shutdown, reduced-motion static fallback, and stacking protection so hover cards on the status bar or topbar quota ring never hide an always-on glow.

### Dedicated Native Settings Page: Composer Glow

- Added a standalone "Composer Glow" page in native Settings between "Accounts & Quota" and "Projects", featuring a live shader-backed preview card and "Test send" trigger at the top for immediate feedback across themes.
- First screen includes master toggle, "Remove outer halo" line-only toggle, three glow styles (Comet, Full Ring, Soft Breathe), four trigger modes (On Send, Has Text, On Focus, Always On), and Google, Cool Restraint, Sparkle Original, and Custom color presets.
- Collapsible "Advanced optics and color tuning" exposes normalized four-color weight sliders, cycle period, arc coverage, filament width, outer glow intensity from 0.00x to 2.00x with dynamic spread tightening, typing pulse, and one-click reset; when Always On is enabled, the background composer glow stays illuminated while tuning settings.

### Configurable Bottom Status Bar Alignment

- Added "Bottom bar alignment" in Context Meter settings with Spread, Center (new default), and Right options, persisted across restarts and synced across split-pane composer bars and narrow wrapping layouts.

### Persistent Personal Usage Palette Fix

- Fixed personal Token Usage heatmap palettes, custom pool colors, and monthly view preferences resetting to default blue after restarting Antigravity on a new random local port; preferences now persist to disk settings and hydrate cleanly on startup.

Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>
