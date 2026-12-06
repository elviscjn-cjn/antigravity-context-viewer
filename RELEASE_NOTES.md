# v1.0.6

**简体中文** · [English](#v106-en)

<details open>
<summary><b>简体中文</b></summary>

### 修复内容

- **合并 PR #209 修复 Issue #208**. 补齐会话与面板中 8 个开关的后端持久化逻辑. 修复修改侧栏状态筛选条 侧栏状态图标 会话状态胶囊 右栏入口与文件右键定位等开关后重启客户端自动恢复默认的问题.
- **补齐主题与右栏布局持久化**. 修复切换浅色深色主题模式 右栏标签与分屏共存模式及分享按钮配置后重启偶发回退默认的问题. 并在关闭会话状态胶囊时立即卸载残留节点.
- **正式合入 PR #205 关联 Issue #204 与 Issue #110**. 完成此前已验证的 macOS `language_server` 写锁跳过修复的正式合并.

### 致谢

- 感谢 @china-ztl 反馈 Issue #208 并提交 PR #209.
- 感谢 @XiangYu-BD 提交 PR #205 与反馈 Issue #204.

</details>

<details id="v106-en">
<summary><b>English</b></summary>

### Fixes

- **Merged PR #209 fixing Issue #208**. Completed backend persistence for 8 panel boolean toggles so changes to the sidebar status filter bar and icons and session status pill and right-pane entry and file link context menu persist across restarts.
- **Hardened theme and right-pane layout persistence**. Persisted top-level `themeMode` and `auxCoexistMode` and share button preferences across restarts and ensured disabled session status pills unmount cleanly.
- **Merged PR #205 for Issue #204 and Issue #110**. Finalized the verified macOS `language_server` write-lock guard merge into main.

### Credits

- Thanks to @china-ztl for reporting Issue #208 and submitting PR #209.
- Thanks to @XiangYu-BD for PR #205 and Issue #204.

</details>
