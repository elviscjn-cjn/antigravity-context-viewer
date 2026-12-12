# 🙌 贡献者 (Contributors)

[简体中文](#简体中文) · [English](#english)

## v1.0.18

- [@c30w](https://github.com/c30w) · 归一化 Windows `targetKey` 路径大小写以防止同一宿主分裂出重复 `watch` / `live-host` 守护进程. [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)
- [@davidfu-dev](https://github.com/davidfu-dev) · 同步 VS Code 扩展最新能力矩阵、品牌图标、20 语言按需加载与精简 IDE 渲染包构建瘦身. [PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)
- [@Cloudy0717](https://github.com/Cloudy0717) · 防止回复尾部遥测微标在窄栏被挤压为单字竖排并补充独立样式兜底注入. [PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250)

## v1.0.17

- [@Jia131313](https://github.com/Jia131313) · 在宿主或独立 `agy` 更新导致内核补丁漂移丢失时按已保存意图自动补回内核增强. [PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)
- [@Blackwatch927](https://github.com/Blackwatch927) · 同步主窗口上下文预算面板与本地 CloudCode 上下文上限反代运行策略，并参与修复 `SetCloudCodeURL` 与按模型动态/比例上限. [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [Issue #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/239) · [Issue #231](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/231)
- [@EucalyZ](https://github.com/EucalyZ) · 贡献基于 `node:sqlite` 的热账本、冷归档与超出 5000 条窗口的无损速度聚合桶优化. [PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243) · [Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)
- [@Jeffgithub0029](https://github.com/Jeffgithub0029) · 报告 macOS 原生插件启动器漏复制 `icon.icns` 导致 Dock 空白图标问题. [Issue #244](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/244)
- [@Norman-w](https://github.com/Norman-w) · 修复 macOS LaunchAgent 在 `KeepAlive` 下 `ProcessType=Background` 触发能效小核限速并补齐 `AbandonProcessGroup=true` 与旧 plist 原地无损升级. [PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)

## v1.0.2

- [@NUTTCHGROUP](https://github.com/NUTTCHGROUP)（Git 署名 `GigabyteZhang`）· 新增跨项目个人回复指令编辑器与原生 General 设置页持久化接线，并收窄深色模式下聊天输入框外晕与同步设置预览效果. [PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200)
- [@larva2333](https://github.com/larva2333) · 定位自动识别账号切走后缺失 `refreshToken` 导致无法快捷切回且缺少脱敏诊断日志的问题，推动补齐凭据补存、切出前警告、快捷菜单缺失授权提示与脱敏诊断记录. [Issue #201](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/201)

## v1.0.1

- [@wenbaolu6666-design](https://github.com/wenbaolu6666-design) · 适配 Antigravity 2.38.0 右侧辅助栏三层滑动分栏对齐与面板最大化解锁，修复停靠右侧黑洞与半屏锁死/双输入框重叠. [PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)
- [@rikfish163-rgb](https://github.com/rikfish163-rgb) · 保留推断绑定企业账号的 OAuth 客户端回退逻辑，仅在认证失败时展示重新授权文案并区分普通网络或服务异常. [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)
- [@awasllll0317](https://github.com/awasllll0317) · 定位从已有会话切回新建会话首页（含 Obsidian Prism Studio 布局）及右侧概览面板展开时顶部四视角栏遮挡问题. [Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)
- [@EucalyZ](https://github.com/EucalyZ) · 提供百 MB 级 `pricing_ledger_v1.json` 内存占用与读写性能问题定位及数据规模反馈. [Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)

## v1.0.0

- [@Cshvee](https://github.com/Cshvee) · 补全 `meter-task-quota.js` 至发布清单与安装链路，修复发布包缺文件导致模块加载失败的问题. [PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)
- [@keaihh0325](https://github.com/keaihh0325) · 将原生设置页与输入框流光页字体对齐系统默认界面字体并优化字重对比. [PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)
- [@mbzmr](https://github.com/mbzmr) · 为刷新按钮增加圆弧旋转反馈并修复面板隐藏期间悬浮球计时不推进的问题. [PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)
- [@rikfish163-rgb](https://github.com/rikfish163-rgb) · 防止刷新令牌失败时 401 状态掩盖 `invalid_grant` 提示并补充便捷重新授权入口. [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)

## v0.9.6–v0.9.8

- [@rikfish163-rgb](https://github.com/rikfish163-rgb) · 补全 Linux 桌面路径探测、系统密钥环凭据读写与多账号切换支持. [PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184)
- [@mbzmr](https://github.com/mbzmr) · 修复插件设置异步直达、个人用量子页路由与侧栏入口回退挂载挤压. [PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183)
- [@JacyWang1128](https://github.com/JacyWang1128) · 精简侧栏套餐徽章并新增 5h/周双弧配额圆环. [PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)
- [@lautumn1990](https://github.com/lautumn1990) · 修复远程 SSH 窗口 URL 误拦截与胶囊子按钮按压位覆盖. [PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)
- [@feizaodemon](https://github.com/feizaodemon) · 补充无 Open IDE 时的顶栏回退锚点与 WCO 右侧留白扣减. [PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)
- [@Boyi-Yu](https://github.com/Boyi-Yu)、[@Leo-John233](https://github.com/Leo-John233)、[@wyl2607](https://github.com/wyl2607) · 参与 v0.9.6 顶栏分屏对齐与问题定位. [PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)

## v0.9.3

- [@Evander-8](https://github.com/Evander-8) · 定位额度面板异步刷新和更新重载后的滚动跳顶，以及 Antigravity 2.34.0 切号时需要重启客户端才能重新下发凭据. 本版采用滚动位置恢复和切号重启确认. [PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)
- [@zhao33079-zhao](https://github.com/zhao33079-zhao) · 定位输入框状态条的隐藏规则和挂载时序问题. [Issue #101](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/101)
- [@IpiggyI](https://github.com/IpiggyI) · 定位径向菜单顶层容器覆盖 Windows 原生拖动区域，并给出最小修复方案. [Issue #106](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/106)
- [@jzPPP3333](https://github.com/jzPPP3333) · 定位额度圆环右键与宿主菜单冲突，提出左右键分工及对应回归. [Issue #107](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/107)

## v0.9.2

- [@ltppp](https://github.com/ltppp) · 提供 Token 历史、汉化监听和面板重绘的排查及优化方案. 本版补齐按账号识别历史更新，以及隐藏视图的重绘门禁. [PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)
- [@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code) · 提供主进程注入、异步日志与隐藏会话面板的定位和修复. 本版沿用这些修复，验证更新链路与现有注入逻辑的组合. [PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)
- [@Nymph-Beta](https://github.com/Nymph-Beta) · 提供更新链路与陈旧安装清单的复现和修复. 本版采纳磁盘状态核验，并调整桌面应用内更新的交接. [PR #93](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/93)
- [@lllhhhh](https://github.com/lllhhhh) 和 [@Staaaying](https://github.com/Staaaying) · 提供 Windows 和 macOS 卡顿、CPU 占用及滚动回顶的复现. [Issue #85](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/85) · [Issue #89](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/89)

<details open>
<summary><b>简体中文</b></summary>

本名单汇总 GitHub Release 页面中署名的全部社区贡献者，共 73 位（作者与维护者单独标注）. 数据来源为 https://github.com/elviscjn-cjn/antigravity-context-viewer/releases 中每个版本的说明正文.

> 仓库右侧 GitHub 自带的 Contributors 组件由默认分支提交作者自动生成，不读取 Release 说明，也无法手工维护。本文件与各语言 README 的贡献者区块是这部分署名的人工汇总，两者互不冲突。

## 头像墙

<p align="left">
  <a href="https://github.com/elviscjn-cjn" title="elviscjn-cjn · 作者 / author"><img src="https://github.com/elviscjn-cjn.png?size=96" width="48" height="48" alt="@elviscjn-cjn"></a>
  <a href="https://github.com/Tswatery" title="Tswatery · v0.8.8-rc.1"><img src="https://github.com/Tswatery.png?size=96" width="48" height="48" alt="@Tswatery"></a>
  <a href="https://github.com/Kisaragi-Mio-0127" title="Kisaragi-Mio-0127 · v0.8.9"><img src="https://github.com/Kisaragi-Mio-0127.png?size=96" width="48" height="48" alt="@Kisaragi-Mio-0127"></a>
  <a href="https://github.com/feizaodemon" title="feizaodemon · v0.8.9"><img src="https://github.com/feizaodemon.png?size=96" width="48" height="48" alt="@feizaodemon"></a>
  <a href="https://github.com/yuanyang749" title="yuanyang749 · v0.8.9"><img src="https://github.com/yuanyang749.png?size=96" width="48" height="48" alt="@yuanyang749"></a>
  <a href="https://github.com/JYPYYy" title="JYPYYy · v0.8.6"><img src="https://github.com/JYPYYy.png?size=96" width="48" height="48" alt="@JYPYYy"></a>
  <a href="https://github.com/Nymph-Beta" title="Nymph-Beta · v0.8.9"><img src="https://github.com/Nymph-Beta.png?size=96" width="48" height="48" alt="@Nymph-Beta"></a>
  <a href="https://github.com/Fengsuid" title="Fengsuid · v0.9.0"><img src="https://github.com/Fengsuid.png?size=96" width="48" height="48" alt="@Fengsuid"></a>
  <a href="https://github.com/lllhhhh" title="lllhhhh · v0.9.0"><img src="https://github.com/lllhhhh.png?size=96" width="48" height="48" alt="@lllhhhh"></a>
  <a href="https://github.com/Staaaying" title="Staaaying · v0.9.0"><img src="https://github.com/Staaaying.png?size=96" width="48" height="48" alt="@Staaaying"></a>
  <a href="https://github.com/XiangZheng2283" title="XiangZheng2283 · v0.9.0"><img src="https://github.com/XiangZheng2283.png?size=96" width="48" height="48" alt="@XiangZheng2283"></a>
  <a href="https://github.com/x1051445024" title="x1051445024 · v0.8.1"><img src="https://github.com/x1051445024.png?size=96" width="48" height="48" alt="@x1051445024"></a>
  <a href="https://github.com/Hirasawa8" title="Hirasawa8 · v0.9.0"><img src="https://github.com/Hirasawa8.png?size=96" width="48" height="48" alt="@Hirasawa8"></a>
  <a href="https://github.com/shixin08052" title="shixin08052 · v0.9.0"><img src="https://github.com/shixin08052.png?size=96" width="48" height="48" alt="@shixin08052"></a>
  <a href="https://github.com/Xuhang0607" title="Xuhang0607 · v0.9.0"><img src="https://github.com/Xuhang0607.png?size=96" width="48" height="48" alt="@Xuhang0607"></a>
  <a href="https://github.com/Jemiking" title="Jemiking · v0.8.10"><img src="https://github.com/Jemiking.png?size=96" width="48" height="48" alt="@Jemiking"></a>
  <a href="https://github.com/awu5425" title="awu5425 · v0.9.0"><img src="https://github.com/awu5425.png?size=96" width="48" height="48" alt="@awu5425"></a>
  <a href="https://github.com/LC9999216" title="LC9999216 · v0.9.0"><img src="https://github.com/LC9999216.png?size=96" width="48" height="48" alt="@LC9999216"></a>
  <a href="https://github.com/locking-main-163" title="locking-main-163 · v0.8.10"><img src="https://github.com/locking-main-163.png?size=96" width="48" height="48" alt="@locking-main-163"></a>
  <a href="https://github.com/Lopution" title="Lopution · v0.8.8"><img src="https://github.com/Lopution.png?size=96" width="48" height="48" alt="@Lopution"></a>
  <a href="https://github.com/huron09280" title="huron09280 · v0.8.8-rc.1"><img src="https://github.com/huron09280.png?size=96" width="48" height="48" alt="@huron09280"></a>
  <a href="https://github.com/kyrie21z" title="kyrie21z · v0.8.8"><img src="https://github.com/kyrie21z.png?size=96" width="48" height="48" alt="@kyrie21z"></a>
  <a href="https://github.com/startips" title="startips · v0.8.8-rc.1"><img src="https://github.com/startips.png?size=96" width="48" height="48" alt="@startips"></a>
  <a href="https://github.com/nokiy" title="nokiy · v0.8.4"><img src="https://github.com/nokiy.png?size=96" width="48" height="48" alt="@nokiy"></a>
  <a href="https://github.com/Azreal2021" title="Azreal2021 · v0.8.4"><img src="https://github.com/Azreal2021.png?size=96" width="48" height="48" alt="@Azreal2021"></a>
  <a href="https://github.com/MoiraToki" title="MoiraToki · v0.8.4"><img src="https://github.com/MoiraToki.png?size=96" width="48" height="48" alt="@MoiraToki"></a>
  <a href="https://github.com/yinshengphy" title="yinshengphy · v0.8.4"><img src="https://github.com/yinshengphy.png?size=96" width="48" height="48" alt="@yinshengphy"></a>
  <a href="https://github.com/Andrew-liu" title="Andrew-liu · v0.8.4"><img src="https://github.com/Andrew-liu.png?size=96" width="48" height="48" alt="@Andrew-liu"></a>
  <a href="https://github.com/nocoo" title="nocoo · v0.8.4"><img src="https://github.com/nocoo.png?size=96" width="48" height="48" alt="@nocoo"></a>
  <a href="https://github.com/U1tr0n-Lee" title="U1tr0n-Lee · v0.8.4"><img src="https://github.com/U1tr0n-Lee.png?size=96" width="48" height="48" alt="@U1tr0n-Lee"></a>
  <a href="https://github.com/zhao33079-zhao" title="zhao33079-zhao · v0.8.4"><img src="https://github.com/zhao33079-zhao.png?size=96" width="48" height="48" alt="@zhao33079-zhao"></a>
  <a href="https://github.com/git-aa12138" title="git-aa12138 · v0.8.4"><img src="https://github.com/git-aa12138.png?size=96" width="48" height="48" alt="@git-aa12138"></a>
  <a href="https://github.com/anyu0804" title="anyu0804 · v0.8.3"><img src="https://github.com/anyu0804.png?size=96" width="48" height="48" alt="@anyu0804"></a>
  <a href="https://github.com/Jia131313" title="Jia131313 · v0.8.3"><img src="https://github.com/Jia131313.png?size=96" width="48" height="48" alt="@Jia131313"></a>
  <a href="https://github.com/joyshan1986" title="joyshan1986 · v0.8.3"><img src="https://github.com/joyshan1986.png?size=96" width="48" height="48" alt="@joyshan1986"></a>
  <a href="https://github.com/riandycandra" title="riandycandra · v0.8.4"><img src="https://github.com/riandycandra.png?size=96" width="48" height="48" alt="@riandycandra"></a>
  <a href="https://github.com/paojiaoleshenghuo" title="paojiaoleshenghuo · v0.9.0"><img src="https://github.com/paojiaoleshenghuo.png?size=96" width="48" height="48" alt="@paojiaoleshenghuo"></a>
  <a href="https://github.com/1-pluto1" title="1-pluto1 · v0.9.0"><img src="https://github.com/1-pluto1.png?size=96" width="48" height="48" alt="@1-pluto1"></a>
  <a href="https://github.com/unie774" title="unie774 · v0.9.0"><img src="https://github.com/unie774.png?size=96" width="48" height="48" alt="@unie774"></a>
  <a href="https://github.com/zaneS085" title="zaneS085 · v0.9.0"><img src="https://github.com/zaneS085.png?size=96" width="48" height="48" alt="@zaneS085"></a>
  <a href="https://github.com/Minggle" title="Minggle · v0.9.1"><img src="https://github.com/Minggle.png?size=96" width="48" height="48" alt="@Minggle"></a>
  <a href="https://github.com/Evander-8" title="Evander-8 · v0.9.3"><img src="https://github.com/Evander-8.png?size=96" width="48" height="48" alt="@Evander-8"></a>
  <a href="https://github.com/lilicocon" title="lilicocon · v0.9.1"><img src="https://github.com/lilicocon.png?size=96" width="48" height="48" alt="@lilicocon"></a>
  <a href="https://github.com/Radiummm" title="Radiummm · v0.9.1"><img src="https://github.com/Radiummm.png?size=96" width="48" height="48" alt="@Radiummm"></a>
  <a href="https://github.com/ltppp" title="ltppp · v0.9.2"><img src="https://github.com/ltppp.png?size=96" width="48" height="48" alt="@ltppp"></a>
  <a href="https://github.com/tihonovaaybeniz-code" title="tihonovaaybeniz-code · v0.9.2"><img src="https://github.com/tihonovaaybeniz-code.png?size=96" width="48" height="48" alt="@tihonovaaybeniz-code"></a>
  <a href="https://github.com/specific-person" title="specific-person · v0.9.1"><img src="https://github.com/specific-person.png?size=96" width="48" height="48" alt="@specific-person"></a>
  <a href="https://github.com/Viel0320" title="Viel0320 · v0.9.4"><img src="https://github.com/Viel0320.png?size=96" width="48" height="48" alt="@Viel0320"></a>
  <a href="https://github.com/Uki1206" title="Uki1206 · v0.9.4"><img src="https://github.com/Uki1206.png?size=96" width="48" height="48" alt="@Uki1206"></a>
  <a href="https://github.com/lzk1999" title="lzk1999 · v0.9.4"><img src="https://github.com/lzk1999.png?size=96" width="48" height="48" alt="@lzk1999"></a>
  <a href="https://github.com/deity6" title="deity6 · v0.9.4"><img src="https://github.com/deity6.png?size=96" width="48" height="48" alt="@deity6"></a>
  <a href="https://github.com/NearCai" title="NearCai · v0.9.4"><img src="https://github.com/NearCai.png?size=96" width="48" height="48" alt="@NearCai"></a>
  <a href="https://github.com/pinelliazz" title="pinelliazz · v0.9.4"><img src="https://github.com/pinelliazz.png?size=96" width="48" height="48" alt="@pinelliazz"></a>
  <a href="https://github.com/Suzukitakeko" title="Suzukitakeko · v0.9.4"><img src="https://github.com/Suzukitakeko.png?size=96" width="48" height="48" alt="@Suzukitakeko"></a>
  <a href="https://github.com/fanglaosi" title="fanglaosi · v0.9.4"><img src="https://github.com/fanglaosi.png?size=96" width="48" height="48" alt="@fanglaosi"></a>
  <a href="https://github.com/nanyeglm" title="nanyeglm · v0.9.4"><img src="https://github.com/nanyeglm.png?size=96" width="48" height="48" alt="@nanyeglm"></a>
  <a href="https://github.com/YL1N" title="YL1N · v0.9.4"><img src="https://github.com/YL1N.png?size=96" width="48" height="48" alt="@YL1N"></a>
  <a href="https://github.com/shingoxy" title="shingoxy · v0.9.4"><img src="https://github.com/shingoxy.png?size=96" width="48" height="48" alt="@shingoxy"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev · v0.9.4"><img src="https://github.com/davidfu-dev.png?size=96" width="48" height="48" alt="@davidfu-dev"></a>
  <a href="https://github.com/xavix-bit" title="xavix-bit · v0.9.4"><img src="https://github.com/xavix-bit.png?size=96" width="48" height="48" alt="@xavix-bit"></a>
  <a href="https://github.com/molo-wzq" title="molo-wzq · v0.9.4"><img src="https://github.com/molo-wzq.png?size=96" width="48" height="48" alt="@molo-wzq"></a>
  <a href="https://github.com/c30w" title="c30w · v0.9.4"><img src="https://github.com/c30w.png?size=96" width="48" height="48" alt="@c30w"></a>
  <a href="https://github.com/Boyi-Yu" title="Boyi-Yu · v0.9.6"><img src="https://github.com/Boyi-Yu.png?size=96" width="48" height="48" alt="@Boyi-Yu"></a>
  <a href="https://github.com/lautumn1990" title="lautumn1990 · v0.9.6"><img src="https://github.com/lautumn1990.png?size=96" width="48" height="48" alt="@lautumn1990"></a>
  <a href="https://github.com/JacyWang1128" title="JacyWang1128 · v0.9.6"><img src="https://github.com/JacyWang1128.png?size=96" width="48" height="48" alt="@JacyWang1128"></a>
  <a href="https://github.com/mbzmr" title="mbzmr · v0.9.6–v1.0.0"><img src="https://github.com/mbzmr.png?size=96" width="48" height="48" alt="@mbzmr"></a>
  <a href="https://github.com/Leo-John233" title="Leo-John233 · v0.9.6"><img src="https://github.com/Leo-John233.png?size=96" width="48" height="48" alt="@Leo-John233"></a>
  <a href="https://github.com/wyl2607" title="wyl2607 · v0.9.6"><img src="https://github.com/wyl2607.png?size=96" width="48" height="48" alt="@wyl2607"></a>
  <a href="https://github.com/rikfish163-rgb" title="rikfish163-rgb · v0.9.8–v1.0.1"><img src="https://github.com/rikfish163-rgb.png?size=96" width="48" height="48" alt="@rikfish163-rgb"></a>
  <a href="https://github.com/Cshvee" title="Cshvee · v1.0.0"><img src="https://github.com/Cshvee.png?size=96" width="48" height="48" alt="@Cshvee"></a>
  <a href="https://github.com/keaihh0325" title="keaihh0325 · v1.0.0"><img src="https://github.com/keaihh0325.png?size=96" width="48" height="48" alt="@keaihh0325"></a>
  <a href="https://github.com/wenbaolu6666-design" title="wenbaolu6666-design · v1.0.1"><img src="https://github.com/wenbaolu6666-design.png?size=96" width="48" height="48" alt="@wenbaolu6666-design"></a>
  <a href="https://github.com/awasllll0317" title="awasllll0317 · v1.0.1"><img src="https://github.com/awasllll0317.png?size=96" width="48" height="48" alt="@awasllll0317"></a>
  <a href="https://github.com/EucalyZ" title="EucalyZ · v1.0.1–v1.0.17"><img src="https://github.com/EucalyZ.png?size=96" width="48" height="48" alt="@EucalyZ"></a>
  <a href="https://github.com/Blackwatch927" title="Blackwatch927 · v1.0.16–v1.0.17"><img src="https://github.com/Blackwatch927.png?size=96" width="48" height="48" alt="@Blackwatch927"></a>
  <a href="https://github.com/Jeffgithub0029" title="Jeffgithub0029 · v1.0.17"><img src="https://github.com/Jeffgithub0029.png?size=96" width="48" height="48" alt="@Jeffgithub0029"></a>
  <a href="https://github.com/c30w" title="c30w · v1.0.18"><img src="https://github.com/c30w.png?size=96" width="48" height="48" alt="@c30w"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev · v1.0.18"><img src="https://github.com/davidfu-dev.png?size=96" width="48" height="48" alt="@davidfu-dev"></a>
  <a href="https://github.com/Cloudy0717" title="Cloudy0717 · v1.0.18"><img src="https://github.com/Cloudy0717.png?size=96" width="48" height="48" alt="@Cloudy0717"></a>
</p>

## 按版本索引

- **v0.9.0**：[@awu5425](https://github.com/awu5425)、[@feizaodemon](https://github.com/feizaodemon)、[@Fengsuid](https://github.com/Fengsuid)、[@Hirasawa8](https://github.com/Hirasawa8)、[@Jemiking](https://github.com/Jemiking)、[@JYPYYy](https://github.com/JYPYYy)、[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)、[@LC9999216](https://github.com/LC9999216)、[@lllhhhh](https://github.com/lllhhhh)、[@Nymph-Beta](https://github.com/Nymph-Beta)、[@riandycandra](https://github.com/riandycandra)、[@shixin08052](https://github.com/shixin08052)、[@Staaaying](https://github.com/Staaaying)、[@Tswatery](https://github.com/Tswatery)、[@x1051445024](https://github.com/x1051445024)、[@XiangZheng2283](https://github.com/XiangZheng2283)、[@Xuhang0607](https://github.com/Xuhang0607)、[@yuanyang749](https://github.com/yuanyang749)
- **v0.8.10**：[@Jemiking](https://github.com/Jemiking)、[@locking-main-163](https://github.com/locking-main-163)
- **v0.8.9**：[@feizaodemon](https://github.com/feizaodemon)、[@JYPYYy](https://github.com/JYPYYy)、[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)、[@Nymph-Beta](https://github.com/Nymph-Beta)、[@Tswatery](https://github.com/Tswatery)、[@yuanyang749](https://github.com/yuanyang749)
- **v0.8.8**：[@huron09280](https://github.com/huron09280)、[@kyrie21z](https://github.com/kyrie21z)、[@Lopution](https://github.com/Lopution)、[@startips](https://github.com/startips)、[@x1051445024](https://github.com/x1051445024)
- **v0.8.8-rc.1**：[@huron09280](https://github.com/huron09280)、[@nokiy](https://github.com/nokiy)、[@startips](https://github.com/startips)、[@Tswatery](https://github.com/Tswatery)
- **v0.8.6**：[@JYPYYy](https://github.com/JYPYYy)
- **v0.8.4**：[@Andrew-liu](https://github.com/Andrew-liu)、[@Azreal2021](https://github.com/Azreal2021)、[@git-aa12138](https://github.com/git-aa12138)、[@MoiraToki](https://github.com/MoiraToki)、[@nocoo](https://github.com/nocoo)、[@nokiy](https://github.com/nokiy)、[@riandycandra](https://github.com/riandycandra)、[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)、[@yinshengphy](https://github.com/yinshengphy)、[@zhao33079-zhao](https://github.com/zhao33079-zhao)
- **v0.8.3**：[@anyu0804](https://github.com/anyu0804)、[@Jia131313](https://github.com/Jia131313)、[@joyshan1986](https://github.com/joyshan1986)
- **v0.8.1**：[@x1051445024](https://github.com/x1051445024)

其余历史版本（v0.8.7、v0.8.5、v0.8.2、v0.8.0、v0.4.0、v0.3.0、v0.2.0、v0.1.0）的 Release 说明中没有署名社区贡献者。v0.8.4 另感谢 lvmin、iiyo、littlegrey 提供免 TUN 与汉化问题反馈（无 GitHub 账号署名）。

## 贡献明细

| 贡献者 | 署名版本 | PR / Issue | 贡献 |
| --- | --- | --- | --- |
| [@Tswatery](https://github.com/Tswatery) | v0.9.0 · v0.8.9 · v0.8.8-rc.1 | [#32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32) [#38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) [#53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) | 多窗口额度连接与本地接口错误提示修复、上下文取消中性中断归类、浅色主题热力图配色与图例方向修正 |
| [@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127) | v0.9.0 · v0.8.9 | [#47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) | 推荐配置复选框与磁盘真实状态同步修复 |
| [@feizaodemon](https://github.com/feizaodemon) | v0.9.0 · v0.8.9 | [#52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) | Gemini 4 Neon 识别与 Antigravity 2.33 统一 Gemini 配额池适配 |
| [@yuanyang749](https://github.com/yuanyang749) | v0.9.0 · v0.8.9 | [#57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57) | 过滤内置浏览器第三方本地预览页、多 origin 连接容错 |
| [@JYPYYy](https://github.com/JYPYYy) | v0.9.0 · v0.8.9 · v0.8.6 | [#35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) [#36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) | 独立 agy CLI 路径探测与 128K 支持、WebP 尺寸识别与 JSONL 增量读取、模型额度权限误报修复 |
| [@Nymph-Beta](https://github.com/Nymph-Beta) | v0.9.0 · v0.8.9 | [#43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) [#48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) [Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) | 压缩状态反馈与压缩后上下文占用刷新、macOS 无 CDP 时 live / watch 挂载问题定位 |
| [@Fengsuid](https://github.com/Fengsuid) | v0.9.0 | [#55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55) | 实时请求明细与多源计价同步 |
| [@lllhhhh](https://github.com/lllhhhh) | v0.9.0 | [#63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63) | 会话平均生成速度统计 |
| [@Staaaying](https://github.com/Staaaying) | v0.9.0 | [#74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) | 带前缀模型名称无法匹配额度的问题修复 |
| [@XiangZheng2283](https://github.com/XiangZheng2283) | v0.9.0 | [#76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76) | Windows 在线更新解压修复 |
| [@x1051445024](https://github.com/x1051445024) | v0.9.0 · v0.8.8 · v0.8.1 | [#5](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/5) [#6](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/6) [#40](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/40) [#61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) | Windows 顶栏按钮重叠避让、BaseWindow 生命周期自愈、ASAR 接口兼容与测试沙箱隔离、2.34.0 窗口加载锚点与空 HTML 鉴权方案 |
| [@Hirasawa8](https://github.com/Hirasawa8) | v0.9.0 | [#66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66) | 2.34.0 安装与桌面额度恢复方案 |
| [@shixin08052](https://github.com/shixin08052) | v0.9.0 | [#67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67) | 2.34.0 窗口加载与 Hub 同源会话适配 |
| [@Xuhang0607](https://github.com/Xuhang0607) | v0.9.0 | [#68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68) | 协助定位 2.34.0 桌面额度鉴权失败 |
| [@Jemiking](https://github.com/Jemiking) | v0.9.0 · v0.8.10 | [#69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69) | v2.34.0 窗口加载与 bootstrap CSRF 引导鉴权的完整兼容修复 |
| [@awu5425](https://github.com/awu5425) | v0.9.0 | [#73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73) | 安装器对新版 loadHubWindowUrl 锚点的适配 |
| [@LC9999216](https://github.com/LC9999216) | v0.9.0 | [#65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65) | 独立提交窗口加载与鉴权问题的修复方案（与本版采用方案重叠） |
| [@locking-main-163](https://github.com/locking-main-163) | v0.8.10 | [Issue #62](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/62) | v2.34.0 兼容问题及时反馈并协助定位 |
| [@Lopution](https://github.com/Lopution) | v0.8.8 | [#26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26) | Windows 下 WSL 发行版桌面端与 CLI 用量采集方案 |
| [@huron09280](https://github.com/huron09280) | v0.8.8 · v0.8.8-rc.1 | [#28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) | macOS Apple Silicon arm64 的 Mach-O 增强、上下文解锁与本地 API 适配 |
| [@kyrie21z](https://github.com/kyrie21z) | v0.8.8 | [#30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30) | 按模型每日堆叠统计、模型显示名回填、Orchestrator 与 worker 映射及旧归档清洗 |
| [@startips](https://github.com/startips) | v0.8.8 · v0.8.8-rc.1 | [#31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31) | runtime-check.js 跨平台端口路径修复与预发布测试期间问题反馈 |
| [@nokiy](https://github.com/nokiy) | v0.8.8-rc.1 · v0.8.4 | [#14](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/14) | macOS 兼容适配评估、主题调整与 Excel 共享公式解析修复 |
| [@Azreal2021](https://github.com/Azreal2021) | v0.8.4 | [#7](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/7) [#8](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/8) | 模型剩余额度圆环与 Windows CLI 启动修复 |
| [@MoiraToki](https://github.com/MoiraToki) | v0.8.4 | [#9](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/9) | 模型计价与用量账本修复 |
| [@yinshengphy](https://github.com/yinshengphy) | v0.8.4 | [#11](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/11) | 沙箱环境汉化开关门禁修复 |
| [@Andrew-liu](https://github.com/Andrew-liu) | v0.8.4 | [#12](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/12) | 主题背景、汉化保护与额度面板方案 |
| [@nocoo](https://github.com/nocoo) | v0.8.4 | [#13](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/13) | 弹窗动态锚点对齐与展开抖动修复 |
| [@U1tr0n-Lee](https://github.com/U1tr0n-Lee) | v0.8.4 | [#21](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/21) | 繁体中文面板译文优化 |
| [@zhao33079-zhao](https://github.com/zhao33079-zhao) | v0.8.4 | [Issue #22](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/22) | GitHub API 限流时回退官方 Atom / Web 更新通道的排查与方案 |
| [@git-aa12138](https://github.com/git-aa12138) | v0.8.4 | [Issue #23](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/23) | macOS 配置问题反馈 |
| [@anyu0804](https://github.com/anyu0804) | v0.8.3 | [#3](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/3) | ORIG / CONST / DYN 多模式上下文解锁与 unlock/ 跨平台工具链 |
| [@Jia131313](https://github.com/Jia131313) | v0.8.3 | [#4](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/4) | 系统增强中心、提示词 0~4 档位精简与防幻觉约束 |
| [@joyshan1986](https://github.com/joyshan1986) | v0.8.3 | [Issue #19](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/19) | 发布包遗漏系统增强文件的定位与修复建议 |
| [@riandycandra](https://github.com/riandycandra) | v0.9.0 · v0.8.4 | [Issue #17](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/17) | cli-window-helper 安全告警溯源、构建来源透明度与 Windows CI 源码构建建议 |

</details>

<details id="english">
<summary><b>English</b></summary>

This list collects every community contributor credited in the GitHub Release notes, 73 people in total (the author and maintainer is marked separately). Source: the body of each release at https://github.com/elviscjn-cjn/antigravity-context-viewer/releases.

> The built-in Contributors widget on the repository sidebar is generated from commit authors on the default branch. It does not read release notes and cannot be edited by hand, so this file and the contributor blocks in each README are the manual record of those credits.

## Avatar wall

<p align="left">
  <a href="https://github.com/elviscjn-cjn" title="elviscjn-cjn · 作者 / author"><img src="https://github.com/elviscjn-cjn.png?size=96" width="48" height="48" alt="@elviscjn-cjn"></a>
  <a href="https://github.com/Tswatery" title="Tswatery · v0.8.8-rc.1"><img src="https://github.com/Tswatery.png?size=96" width="48" height="48" alt="@Tswatery"></a>
  <a href="https://github.com/Kisaragi-Mio-0127" title="Kisaragi-Mio-0127 · v0.8.9"><img src="https://github.com/Kisaragi-Mio-0127.png?size=96" width="48" height="48" alt="@Kisaragi-Mio-0127"></a>
  <a href="https://github.com/feizaodemon" title="feizaodemon · v0.8.9"><img src="https://github.com/feizaodemon.png?size=96" width="48" height="48" alt="@feizaodemon"></a>
  <a href="https://github.com/yuanyang749" title="yuanyang749 · v0.8.9"><img src="https://github.com/yuanyang749.png?size=96" width="48" height="48" alt="@yuanyang749"></a>
  <a href="https://github.com/JYPYYy" title="JYPYYy · v0.8.6"><img src="https://github.com/JYPYYy.png?size=96" width="48" height="48" alt="@JYPYYy"></a>
  <a href="https://github.com/Nymph-Beta" title="Nymph-Beta · v0.8.9"><img src="https://github.com/Nymph-Beta.png?size=96" width="48" height="48" alt="@Nymph-Beta"></a>
  <a href="https://github.com/Fengsuid" title="Fengsuid · v0.9.0"><img src="https://github.com/Fengsuid.png?size=96" width="48" height="48" alt="@Fengsuid"></a>
  <a href="https://github.com/lllhhhh" title="lllhhhh · v0.9.0"><img src="https://github.com/lllhhhh.png?size=96" width="48" height="48" alt="@lllhhhh"></a>
  <a href="https://github.com/Staaaying" title="Staaaying · v0.9.0"><img src="https://github.com/Staaaying.png?size=96" width="48" height="48" alt="@Staaaying"></a>
  <a href="https://github.com/XiangZheng2283" title="XiangZheng2283 · v0.9.0"><img src="https://github.com/XiangZheng2283.png?size=96" width="48" height="48" alt="@XiangZheng2283"></a>
  <a href="https://github.com/x1051445024" title="x1051445024 · v0.8.1"><img src="https://github.com/x1051445024.png?size=96" width="48" height="48" alt="@x1051445024"></a>
  <a href="https://github.com/Hirasawa8" title="Hirasawa8 · v0.9.0"><img src="https://github.com/Hirasawa8.png?size=96" width="48" height="48" alt="@Hirasawa8"></a>
  <a href="https://github.com/shixin08052" title="shixin08052 · v0.9.0"><img src="https://github.com/shixin08052.png?size=96" width="48" height="48" alt="@shixin08052"></a>
  <a href="https://github.com/Xuhang0607" title="Xuhang0607 · v0.9.0"><img src="https://github.com/Xuhang0607.png?size=96" width="48" height="48" alt="@Xuhang0607"></a>
  <a href="https://github.com/Jemiking" title="Jemiking · v0.8.10"><img src="https://github.com/Jemiking.png?size=96" width="48" height="48" alt="@Jemiking"></a>
  <a href="https://github.com/awu5425" title="awu5425 · v0.9.0"><img src="https://github.com/awu5425.png?size=96" width="48" height="48" alt="@awu5425"></a>
  <a href="https://github.com/LC9999216" title="LC9999216 · v0.9.0"><img src="https://github.com/LC9999216.png?size=96" width="48" height="48" alt="@LC9999216"></a>
  <a href="https://github.com/locking-main-163" title="locking-main-163 · v0.8.10"><img src="https://github.com/locking-main-163.png?size=96" width="48" height="48" alt="@locking-main-163"></a>
  <a href="https://github.com/Lopution" title="Lopution · v0.8.8"><img src="https://github.com/Lopution.png?size=96" width="48" height="48" alt="@Lopution"></a>
  <a href="https://github.com/huron09280" title="huron09280 · v0.8.8-rc.1"><img src="https://github.com/huron09280.png?size=96" width="48" height="48" alt="@huron09280"></a>
  <a href="https://github.com/kyrie21z" title="kyrie21z · v0.8.8"><img src="https://github.com/kyrie21z.png?size=96" width="48" height="48" alt="@kyrie21z"></a>
  <a href="https://github.com/startips" title="startips · v0.8.8-rc.1"><img src="https://github.com/startips.png?size=96" width="48" height="48" alt="@startips"></a>
  <a href="https://github.com/nokiy" title="nokiy · v0.8.4"><img src="https://github.com/nokiy.png?size=96" width="48" height="48" alt="@nokiy"></a>
  <a href="https://github.com/Azreal2021" title="Azreal2021 · v0.8.4"><img src="https://github.com/Azreal2021.png?size=96" width="48" height="48" alt="@Azreal2021"></a>
  <a href="https://github.com/MoiraToki" title="MoiraToki · v0.8.4"><img src="https://github.com/MoiraToki.png?size=96" width="48" height="48" alt="@MoiraToki"></a>
  <a href="https://github.com/yinshengphy" title="yinshengphy · v0.8.4"><img src="https://github.com/yinshengphy.png?size=96" width="48" height="48" alt="@yinshengphy"></a>
  <a href="https://github.com/Andrew-liu" title="Andrew-liu · v0.8.4"><img src="https://github.com/Andrew-liu.png?size=96" width="48" height="48" alt="@Andrew-liu"></a>
  <a href="https://github.com/nocoo" title="nocoo · v0.8.4"><img src="https://github.com/nocoo.png?size=96" width="48" height="48" alt="@nocoo"></a>
  <a href="https://github.com/U1tr0n-Lee" title="U1tr0n-Lee · v0.8.4"><img src="https://github.com/U1tr0n-Lee.png?size=96" width="48" height="48" alt="@U1tr0n-Lee"></a>
  <a href="https://github.com/zhao33079-zhao" title="zhao33079-zhao · v0.8.4"><img src="https://github.com/zhao33079-zhao.png?size=96" width="48" height="48" alt="@zhao33079-zhao"></a>
  <a href="https://github.com/git-aa12138" title="git-aa12138 · v0.8.4"><img src="https://github.com/git-aa12138.png?size=96" width="48" height="48" alt="@git-aa12138"></a>
  <a href="https://github.com/anyu0804" title="anyu0804 · v0.8.3"><img src="https://github.com/anyu0804.png?size=96" width="48" height="48" alt="@anyu0804"></a>
  <a href="https://github.com/Jia131313" title="Jia131313 · v0.8.3"><img src="https://github.com/Jia131313.png?size=96" width="48" height="48" alt="@Jia131313"></a>
  <a href="https://github.com/joyshan1986" title="joyshan1986 · v0.8.3"><img src="https://github.com/joyshan1986.png?size=96" width="48" height="48" alt="@joyshan1986"></a>
  <a href="https://github.com/riandycandra" title="riandycandra · v0.8.4"><img src="https://github.com/riandycandra.png?size=96" width="48" height="48" alt="@riandycandra"></a>
  <a href="https://github.com/paojiaoleshenghuo" title="paojiaoleshenghuo · v0.9.0"><img src="https://github.com/paojiaoleshenghuo.png?size=96" width="48" height="48" alt="@paojiaoleshenghuo"></a>
  <a href="https://github.com/1-pluto1" title="1-pluto1 · v0.9.0"><img src="https://github.com/1-pluto1.png?size=96" width="48" height="48" alt="@1-pluto1"></a>
  <a href="https://github.com/unie774" title="unie774 · v0.9.0"><img src="https://github.com/unie774.png?size=96" width="48" height="48" alt="@unie774"></a>
  <a href="https://github.com/zaneS085" title="zaneS085 · v0.9.0"><img src="https://github.com/zaneS085.png?size=96" width="48" height="48" alt="@zaneS085"></a>
  <a href="https://github.com/Minggle" title="Minggle · v0.9.1"><img src="https://github.com/Minggle.png?size=96" width="48" height="48" alt="@Minggle"></a>
  <a href="https://github.com/Evander-8" title="Evander-8 · v0.9.3"><img src="https://github.com/Evander-8.png?size=96" width="48" height="48" alt="@Evander-8"></a>
  <a href="https://github.com/lilicocon" title="lilicocon · v0.9.1"><img src="https://github.com/lilicocon.png?size=96" width="48" height="48" alt="@lilicocon"></a>
  <a href="https://github.com/Radiummm" title="Radiummm · v0.9.1"><img src="https://github.com/Radiummm.png?size=96" width="48" height="48" alt="@Radiummm"></a>
  <a href="https://github.com/ltppp" title="ltppp · v0.9.2"><img src="https://github.com/ltppp.png?size=96" width="48" height="48" alt="@ltppp"></a>
  <a href="https://github.com/tihonovaaybeniz-code" title="tihonovaaybeniz-code · v0.9.2"><img src="https://github.com/tihonovaaybeniz-code.png?size=96" width="48" height="48" alt="@tihonovaaybeniz-code"></a>
  <a href="https://github.com/specific-person" title="specific-person · v0.9.1"><img src="https://github.com/specific-person.png?size=96" width="48" height="48" alt="@specific-person"></a>
  <a href="https://github.com/Viel0320" title="Viel0320 · v0.9.4"><img src="https://github.com/Viel0320.png?size=96" width="48" height="48" alt="@Viel0320"></a>
  <a href="https://github.com/Uki1206" title="Uki1206 · v0.9.4"><img src="https://github.com/Uki1206.png?size=96" width="48" height="48" alt="@Uki1206"></a>
  <a href="https://github.com/lzk1999" title="lzk1999 · v0.9.4"><img src="https://github.com/lzk1999.png?size=96" width="48" height="48" alt="@lzk1999"></a>
  <a href="https://github.com/deity6" title="deity6 · v0.9.4"><img src="https://github.com/deity6.png?size=96" width="48" height="48" alt="@deity6"></a>
  <a href="https://github.com/NearCai" title="NearCai · v0.9.4"><img src="https://github.com/NearCai.png?size=96" width="48" height="48" alt="@NearCai"></a>
  <a href="https://github.com/pinelliazz" title="pinelliazz · v0.9.4"><img src="https://github.com/pinelliazz.png?size=96" width="48" height="48" alt="@pinelliazz"></a>
  <a href="https://github.com/Suzukitakeko" title="Suzukitakeko · v0.9.4"><img src="https://github.com/Suzukitakeko.png?size=96" width="48" height="48" alt="@Suzukitakeko"></a>
  <a href="https://github.com/fanglaosi" title="fanglaosi · v0.9.4"><img src="https://github.com/fanglaosi.png?size=96" width="48" height="48" alt="@fanglaosi"></a>
  <a href="https://github.com/nanyeglm" title="nanyeglm · v0.9.4"><img src="https://github.com/nanyeglm.png?size=96" width="48" height="48" alt="@nanyeglm"></a>
  <a href="https://github.com/YL1N" title="YL1N · v0.9.4"><img src="https://github.com/YL1N.png?size=96" width="48" height="48" alt="@YL1N"></a>
  <a href="https://github.com/shingoxy" title="shingoxy · v0.9.4"><img src="https://github.com/shingoxy.png?size=96" width="48" height="48" alt="@shingoxy"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev · v0.9.4"><img src="https://github.com/davidfu-dev.png?size=96" width="48" height="48" alt="@davidfu-dev"></a>
  <a href="https://github.com/xavix-bit" title="xavix-bit · v0.9.4"><img src="https://github.com/xavix-bit.png?size=96" width="48" height="48" alt="@xavix-bit"></a>
  <a href="https://github.com/molo-wzq" title="molo-wzq · v0.9.4"><img src="https://github.com/molo-wzq.png?size=96" width="48" height="48" alt="@molo-wzq"></a>
  <a href="https://github.com/c30w" title="c30w · v0.9.4"><img src="https://github.com/c30w.png?size=96" width="48" height="48" alt="@c30w"></a>
  <a href="https://github.com/Boyi-Yu" title="Boyi-Yu · v0.9.6"><img src="https://github.com/Boyi-Yu.png?size=96" width="48" height="48" alt="@Boyi-Yu"></a>
  <a href="https://github.com/lautumn1990" title="lautumn1990 · v0.9.6"><img src="https://github.com/lautumn1990.png?size=96" width="48" height="48" alt="@lautumn1990"></a>
  <a href="https://github.com/JacyWang1128" title="JacyWang1128 · v0.9.6"><img src="https://github.com/JacyWang1128.png?size=96" width="48" height="48" alt="@JacyWang1128"></a>
  <a href="https://github.com/mbzmr" title="mbzmr · v0.9.6–v1.0.0"><img src="https://github.com/mbzmr.png?size=96" width="48" height="48" alt="@mbzmr"></a>
  <a href="https://github.com/Leo-John233" title="Leo-John233 · v0.9.6"><img src="https://github.com/Leo-John233.png?size=96" width="48" height="48" alt="@Leo-John233"></a>
  <a href="https://github.com/wyl2607" title="wyl2607 · v0.9.6"><img src="https://github.com/wyl2607.png?size=96" width="48" height="48" alt="@wyl2607"></a>
  <a href="https://github.com/rikfish163-rgb" title="rikfish163-rgb · v0.9.8–v1.0.1"><img src="https://github.com/rikfish163-rgb.png?size=96" width="48" height="48" alt="@rikfish163-rgb"></a>
  <a href="https://github.com/Cshvee" title="Cshvee · v1.0.0"><img src="https://github.com/Cshvee.png?size=96" width="48" height="48" alt="@Cshvee"></a>
  <a href="https://github.com/keaihh0325" title="keaihh0325 · v1.0.0"><img src="https://github.com/keaihh0325.png?size=96" width="48" height="48" alt="@keaihh0325"></a>
  <a href="https://github.com/wenbaolu6666-design" title="wenbaolu6666-design · v1.0.1"><img src="https://github.com/wenbaolu6666-design.png?size=96" width="48" height="48" alt="@wenbaolu6666-design"></a>
  <a href="https://github.com/awasllll0317" title="awasllll0317 · v1.0.1"><img src="https://github.com/awasllll0317.png?size=96" width="48" height="48" alt="@awasllll0317"></a>
  <a href="https://github.com/EucalyZ" title="EucalyZ · v1.0.1–v1.0.17"><img src="https://github.com/EucalyZ.png?size=96" width="48" height="48" alt="@EucalyZ"></a>
  <a href="https://github.com/Blackwatch927" title="Blackwatch927 · v1.0.16–v1.0.17"><img src="https://github.com/Blackwatch927.png?size=96" width="48" height="48" alt="@Blackwatch927"></a>
  <a href="https://github.com/Jeffgithub0029" title="Jeffgithub0029 · v1.0.17"><img src="https://github.com/Jeffgithub0029.png?size=96" width="48" height="48" alt="@Jeffgithub0029"></a>
  <a href="https://github.com/c30w" title="c30w · v1.0.18"><img src="https://github.com/c30w.png?size=96" width="48" height="48" alt="@c30w"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev · v1.0.18"><img src="https://github.com/davidfu-dev.png?size=96" width="48" height="48" alt="@davidfu-dev"></a>
  <a href="https://github.com/Cloudy0717" title="Cloudy0717 · v1.0.18"><img src="https://github.com/Cloudy0717.png?size=96" width="48" height="48" alt="@Cloudy0717"></a>
</p>

## Index by release

- **v0.9.0**: [@awu5425](https://github.com/awu5425), [@feizaodemon](https://github.com/feizaodemon), [@Fengsuid](https://github.com/Fengsuid), [@Hirasawa8](https://github.com/Hirasawa8), [@Jemiking](https://github.com/Jemiking), [@JYPYYy](https://github.com/JYPYYy), [@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127), [@LC9999216](https://github.com/LC9999216), [@lllhhhh](https://github.com/lllhhhh), [@Nymph-Beta](https://github.com/Nymph-Beta), [@riandycandra](https://github.com/riandycandra), [@shixin08052](https://github.com/shixin08052), [@Staaaying](https://github.com/Staaaying), [@Tswatery](https://github.com/Tswatery), [@x1051445024](https://github.com/x1051445024), [@XiangZheng2283](https://github.com/XiangZheng2283), [@Xuhang0607](https://github.com/Xuhang0607), [@yuanyang749](https://github.com/yuanyang749)
- **v0.8.10**: [@Jemiking](https://github.com/Jemiking), [@locking-main-163](https://github.com/locking-main-163)
- **v0.8.9**: [@feizaodemon](https://github.com/feizaodemon), [@JYPYYy](https://github.com/JYPYYy), [@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127), [@Nymph-Beta](https://github.com/Nymph-Beta), [@Tswatery](https://github.com/Tswatery), [@yuanyang749](https://github.com/yuanyang749)
- **v0.8.8**: [@huron09280](https://github.com/huron09280), [@kyrie21z](https://github.com/kyrie21z), [@Lopution](https://github.com/Lopution), [@startips](https://github.com/startips), [@x1051445024](https://github.com/x1051445024)
- **v0.8.8-rc.1**: [@huron09280](https://github.com/huron09280), [@nokiy](https://github.com/nokiy), [@startips](https://github.com/startips), [@Tswatery](https://github.com/Tswatery)
- **v0.8.6**: [@JYPYYy](https://github.com/JYPYYy)
- **v0.8.4**: [@Andrew-liu](https://github.com/Andrew-liu), [@Azreal2021](https://github.com/Azreal2021), [@git-aa12138](https://github.com/git-aa12138), [@MoiraToki](https://github.com/MoiraToki), [@nocoo](https://github.com/nocoo), [@nokiy](https://github.com/nokiy), [@riandycandra](https://github.com/riandycandra), [@U1tr0n-Lee](https://github.com/U1tr0n-Lee), [@yinshengphy](https://github.com/yinshengphy), [@zhao33079-zhao](https://github.com/zhao33079-zhao)
- **v0.8.3**: [@anyu0804](https://github.com/anyu0804), [@Jia131313](https://github.com/Jia131313), [@joyshan1986](https://github.com/joyshan1986)
- **v0.8.1**: [@x1051445024](https://github.com/x1051445024)

Releases v0.8.7, v0.8.5, v0.8.2, v0.8.0, v0.4.0, v0.3.0, v0.2.0 and v0.1.0 credit no community contributor. v0.8.4 also thanks lvmin, iiyo and littlegrey for TUN-free proxy and localization feedback (reported without a GitHub handle).

## Contribution details

| Contributor | Credited in | PR / Issue | Contribution |
| --- | --- | --- | --- |
| [@Tswatery](https://github.com/Tswatery) | v0.9.0 · v0.8.9 · v0.8.8-rc.1 | [#32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32) [#38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) [#53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) | Multi-window quota connections and local API error reporting, neutral classification for context cancellations, light-theme heatmap polarity fix |
| [@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127) | v0.9.0 · v0.8.9 | [#47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) | Synced recommended-settings checkboxes with on-disk state |
| [@feizaodemon](https://github.com/feizaodemon) | v0.9.0 · v0.8.9 | [#52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) | Gemini 4 Neon detection and unified Gemini quota pool support for Antigravity 2.33 |
| [@yuanyang749](https://github.com/yuanyang749) | v0.9.0 · v0.8.9 | [#57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57) | Filtered third-party local previews in the built-in browser and added multi-origin connection resilience |
| [@JYPYYy](https://github.com/JYPYYy) | v0.9.0 · v0.8.9 · v0.8.6 | [#35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) [#36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) | Standalone agy CLI discovery with 128K support, WebP detection plus incremental JSONL reads, false quota-permission fixes |
| [@Nymph-Beta](https://github.com/Nymph-Beta) | v0.9.0 · v0.8.9 | [#43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) [#48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) [Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) | Compaction feedback and post-compaction usage refresh, diagnosing macOS live/watch mounting without CDP |
| [@Fengsuid](https://github.com/Fengsuid) | v0.9.0 | [#55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55) | Live request details and multi-source pricing sync |
| [@lllhhhh](https://github.com/lllhhhh) | v0.9.0 | [#63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63) | Average session generation speed |
| [@Staaaying](https://github.com/Staaaying) | v0.9.0 | [#74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) | Fixed quota matching for prefixed model names |
| [@XiangZheng2283](https://github.com/XiangZheng2283) | v0.9.0 | [#76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76) | Fixed Windows online update extraction |
| [@x1051445024](https://github.com/x1051445024) | v0.9.0 · v0.8.8 · v0.8.1 | [#5](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/5) [#6](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/6) [#40](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/40) [#61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) | Windows titlebar collision avoidance, BaseWindow lifecycle self-healing, ASAR interface compatibility and sandbox isolation, 2.34.0 window loader anchor with empty-HTML auth |
| [@Hirasawa8](https://github.com/Hirasawa8) | v0.9.0 | [#66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66) | 2.34.0 installation and desktop quota recovery |
| [@shixin08052](https://github.com/shixin08052) | v0.9.0 | [#67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67) | 2.34.0 window loading and same-origin Hub session support |
| [@Xuhang0607](https://github.com/Xuhang0607) | v0.9.0 | [#68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68) | Diagnosed 2.34.0 desktop quota authentication failures |
| [@Jemiking](https://github.com/Jemiking) | v0.9.0 · v0.8.10 | [#69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69) | Complete v2.34.0 window loader and bootstrap CSRF compatibility fix |
| [@awu5425](https://github.com/awu5425) | v0.9.0 | [#73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73) | Installer support for the new loadHubWindowUrl anchor |
| [@LC9999216](https://github.com/LC9999216) | v0.9.0 | [#65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65) | Independently submitted a window loading and authentication fix overlapping the adopted approach |
| [@locking-main-163](https://github.com/locking-main-163) | v0.8.10 | [Issue #62](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/62) | Timely report and diagnosis of v2.34.0 compatibility issues |
| [@Lopution](https://github.com/Lopution) | v0.8.8 | [#26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26) | WSL distro desktop and CLI usage collection on Windows |
| [@huron09280](https://github.com/huron09280) | v0.8.8 · v0.8.8-rc.1 | [#28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) | macOS Apple Silicon arm64 Mach-O enhancement, context unlock and local API adaptation |
| [@kyrie21z](https://github.com/kyrie21z) | v0.8.8 | [#30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30) | Daily per-model stacked charts, model label backfill, Orchestrator and worker mappings, legacy archive cleanup |
| [@startips](https://github.com/startips) | v0.8.8 · v0.8.8-rc.1 | [#31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31) | Cross-platform port path fix in runtime-check.js and pre-release testing feedback |
| [@nokiy](https://github.com/nokiy) | v0.8.8-rc.1 · v0.8.4 | [#14](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/14) | macOS compatibility review, theme adjustments and Excel shared formula parsing fixes |
| [@Azreal2021](https://github.com/Azreal2021) | v0.8.4 | [#7](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/7) [#8](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/8) | Model quota rings and Windows CLI launch fixes |
| [@MoiraToki](https://github.com/MoiraToki) | v0.8.4 | [#9](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/9) | Model pricing and usage ledger fixes |
| [@yinshengphy](https://github.com/yinshengphy) | v0.8.4 | [#11](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/11) | Sandboxed localization toggle gate fix |
| [@Andrew-liu](https://github.com/Andrew-liu) | v0.8.4 | [#12](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/12) | Theme backgrounds, localization protection and quota panel design |
| [@nocoo](https://github.com/nocoo) | v0.8.4 | [#13](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/13) | Popover anchor alignment and expansion jitter fixes |
| [@U1tr0n-Lee](https://github.com/U1tr0n-Lee) | v0.8.4 | [#21](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/21) | Traditional Chinese panel translation refinements |
| [@zhao33079-zhao](https://github.com/zhao33079-zhao) | v0.8.4 | [Issue #22](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/22) | Diagnosis and fallback to official Atom/web update channels under GitHub API rate limits |
| [@git-aa12138](https://github.com/git-aa12138) | v0.8.4 | [Issue #23](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/23) | macOS configuration issue report |
| [@anyu0804](https://github.com/anyu0804) | v0.8.3 | [#3](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/3) | ORIG / CONST / DYN multi-mode context unlock and the cross-platform unlock/ toolchain |
| [@Jia131313](https://github.com/Jia131313) | v0.8.3 | [#4](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/4) | System enhancement hub, prompt tiers 0-4 and anti-hallucination constraints |
| [@joyshan1986](https://github.com/joyshan1986) | v0.8.3 | [Issue #19](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/19) | Diagnosed the missing system enhancement files in the release bundle |
| [@riandycandra](https://github.com/riandycandra) | v0.9.0 · v0.8.4 | [Issue #17](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/17) | cli-window-helper AV detection traceability, build provenance transparency and Windows CI source build proposal |
| [@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code) | v0.9.1 candidate | [#92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92) | Coalesced injections, bounded asynchronous diagnostics and hidden session view performance |
| [@Nymph-Beta](https://github.com/Nymph-Beta) | v0.9.1 candidate | [#93](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/93) | Update preview cleanup and prerelease selection handling |
| [@ltppp](https://github.com/ltppp) | v0.9.1 candidate | [#90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90) | Token history change detection and renderer performance analysis |
| [@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo) | v0.9.1 candidate | [#86](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/86) | Virtualized conversation isolation and localization performance analysis |
| [@Radiummm](https://github.com/Radiummm) | v0.9.1 candidate | [#88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88) | Opt-in login startup integration |
| [@Evander-8](https://github.com/Evander-8) | v0.9.1 candidate | [Issue #95](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/95) | macOS account switch reproduction and client restart findings |
| [@lilicocon](https://github.com/lilicocon) | v0.9.1 candidate | [#87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87) | Avoids insertBefore(host, host) loop and preserves panel scrollTop on dock |
| [@Minggle](https://github.com/Minggle) | v0.9.1 candidate | [#81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81) | Eliminates panel switching stalls and preserves scroll positions |
| [@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code) | v0.9.1 candidate | [#92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92) | Merges main-process concurrent injection and async logging |
| [@specific-person](https://github.com/specific-person) | v0.9.1 candidate | [#94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94) | Antigravity v2.34.0 install anchor and quota auth fallback |
| [@Nymph-Beta](https://github.com/Nymph-Beta) | v0.9.1 candidate | [#93](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/93) · [#71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71) · [#43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) | Zero-patch hot update, Split and Side Chat switching, no-CDP relaunch |
| [@Staaaying](https://github.com/Staaaying) | v0.9.1 candidate | [#79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79) · [#70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) | Split-pane focus protection and split-window context metrics |
| [@feizaodemon](https://github.com/feizaodemon) | v0.9.1 candidate | [#72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72) | Zero-patch standalone no-TUN launcher |
| [@unie774](https://github.com/unie774) | v0.9.1 candidate | [#64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64) | Fixes 5h and weekly double counting plus pool attribution |
| [@1-pluto1](https://github.com/1-pluto1) | v0.9.1 candidate | [#60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60) | Prevents repeated ledger backups and prunes excess copies |
| [@JYPYYy](https://github.com/JYPYYy) | v0.9.1 candidate | [#37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37) | Prompt cache hit rate, stabilized streaming speed, wall-clock turn timing |
| [@MoiraToki](https://github.com/MoiraToki) | v0.9.1 candidate | [#34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34) | Opt-in context recovery after compaction |
| [@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo) | v0.9.1 candidate | [#27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27) | Model quota tier permission checks |

### 复现与验证 / Reproduction and verification

| 报告者 | 版本 | 关联 | 说明 |
| --- | --- | --- | --- |
| [@exynos967](https://github.com/exynos967) | v0.9.1 | [Issue #33](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/33) | Asks whether prompt and tool rules can trigger account bans |
| [@git-aa12138](https://github.com/git-aa12138) | v0.9.1 | [Issue #23](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/23) | macOS cannot apply recommended preset |
| [@q120379739](https://github.com/q120379739) | v0.9.1 | [Issue #39](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/39) | macOS language server SIGKILL with invalid code signature |
| [@JohnsonGond](https://github.com/JohnsonGond) | v0.9.1 | [Issue #56](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/56) | Remote conversation latency and speed metrics unavailable locally |

</details>
