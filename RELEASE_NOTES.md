# v1.0.9

**简体中文** · [English](#v109-en)

<details open>
<summary><b>简体中文</b></summary>

### 修复与优化

- **修复归档会话状态统计遗漏与筛选未加载提示 #211**. 新增宿主 `annotations/*.pbtxt` 只读缓存索引解析. 先剥离字符串字面量防止会话标题文本误判. 将真实手动归档标记 `archived:true` 与 `conversation_summaries.db` 合并输出全量 `archivedConversationIds`. 侧栏状态控制器接入 `getArchivedSessionIds` 做大小写无关剔除. 在顶栏胶囊归档操作后立即更新本地归档集合并即时刷新侧栏计数与筛选结果. 当筛选命中的会话有部分位于未加载或折叠分组时在筛选横幅补充明确提示.
- **包含 v1.0.8 全部修复**. 延续跨会话自动状态隔离修复 #212 与 Windows 11 窗口化深色模式 DWM 外框同步修复.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v109-en">
<summary><b>English</b></summary>

### Fixes & Polish

- **Fixed Archived Session Status Filtering & Unloaded Match Notice #211**. Added a read-only mtime-cached parser for host `annotations/*.pbtxt` files that strips quoted string literals before matching top-level `archived:true` flags and merges results with `conversation_summaries.db` into `archivedConversationIds`. Wired `getArchivedSessionIds` into the sidebar status controller with case-insensitive filtering, updated the local archived set immediately on pill archive actions to refresh sidebar counts and filters, and added a filter banner notice when matched sessions remain in collapsed or unloaded groups.
- **Includes v1.0.8 Fixes**. Carries forward cross-session auto-status isolation #212 and Windows 11 windowed dark-mode DWM border synchronization.

</details>
