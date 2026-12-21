> 感谢参与共建 Antigravity Context Viewer. 提交前请先完整阅读 [`CONTRIBUTING.md`](../CONTRIBUTING.md) 了解架构约定与合入准入标准. 若仍在开发自测中请先创建为 **Draft PR**, 全部验证通过后再切换为 **Ready for review**（如遇 `lib/meter-renderer.js` 单文件产物冲突无需手动硬解, 维护者合入时会基于 `src/renderer/` 源码统一重编）.

## Summary / 变更摘要

<!-- 简要说明本 PR 解决的真实痛点、根因定位或新增能力. 若关联 Issue 请填写 Closes #xxx 或 Related to #xxx -->

## Changes / 核心改动

- 

## Verification / 验证结果

<!-- 请贴出实际运行过的测试命令、通过数量、多语言/清洁度门禁结果或实机验证证据 -->

## Checklist / 验收清单

- [ ] 已提前阅读 `CONTRIBUTING.md` 与 `AGENTS.md`, 确认改动契合现有架构且未破坏既有稳定功能
- [ ] 已补充或更新对应的 `tests/*.test.js` 自动化测试并在本地验证通过
- [ ] 如涉及界面文案或样式改动, 已接入 21 国多语言字典并通过 `npm run check:locales`、`npm run check:i18n-strict` 及深浅色/自定义主题对比度自检
- [ ] 如涉及高频轮询、存储或后台子进程, 已做好未变化跳过写盘、`document.hidden` 后台静默及 Windows `windowsHide: true` 保护
- [ ] 如涉及 `src/renderer/` 修改, 已运行 `npm run build:renderer` 验证渲染层构建无误
- [ ] 已运行 `npm run check:clean` 确认无无关临时文件、敏感凭据、真实邮箱或本机绝对路径泄露
