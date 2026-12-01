# Windows 改盘模式事件驱动自动自愈指南

## 适用场景与定位

- 如果你使用 **免改盘模式（CDP 热注入）**，请优先使用内置的 `node cli.js watch` 与 `node cli.js autostart:enable`。
- 如果你使用 **Windows 改盘安装模式（`node cli.js install`）**，每当 Antigravity 客户端自动更新覆盖 `app.asar` 后，已注入的看板与汉化模块会暂时失效，需要手动执行 `node cli.js recover`。

本工具集提供了一套**零外部依赖、事件驱动、无黑框后台驻留**的 Windows 自动自愈方案，作为 `cli.js recover` 的自动化伴随组件：

- **零轮询空转**：通过 `fs.watch` 监听 Antigravity 的 `resources` 目录（`app.asar` 被宿主更新覆盖时立即触发）以及 `~/.gemini/antigravity` 运行态目录（客户端启动时带 60 秒冷却防抖触发一次轻量检查）。
- **安全预检拦截**：每次触发先执行只读 `node cli.js recover --check-only --json`。状态健康时静默退出；若命中预检拦截（宿主结构变化或冲突），仅弹出告警通知，**绝不强行写盘**。
- **无黑框开机自启**：通过 Windows 计划任务（`AntigravityContextViewerAutoRecover`，当前用户登录时触发）+ `auto-recover-launcher.vbs` 静默拉起，避免登录时闪烁控制台黑框。
- **单实例与日志轮转**：状态目录（默认为 `%LOCALAPPDATA%\AntigravityContextMeter`）下自动维护 `auto-recover-watcher.pid` 单实例锁与 200 KB 自动滚动日志 `auto-recover.log`。

---

## 快速上手

在项目根目录执行：

```powershell
# 1. 一键注册登录自启计划任务，并立即在后台启动监听
node scripts/auto-recover-task.js enable

# 如使用自定义客户端安装路径，可附加 --path
node scripts/auto-recover-task.js enable --path "D:\Apps\Antigravity\resources\app.asar"

# 2. 查看计划任务与后台监听运行状态
node scripts/auto-recover-task.js status

# 3. 实测 Windows 托盘气泡通知（可选）
node scripts/auto-recover-watcher.js --test-notify

# 4. 仅手动执行一次检查与恢复（不常驻）
node scripts/auto-recover-watcher.js --once

# 5. 一键卸载计划任务并停止后台监听
node scripts/auto-recover-task.js disable
```

---

## 常用参数

### `scripts/auto-recover-task.js`

- `enable [--path "<app.asar>"] [--no-notify] [--no-start] [--json]`：注册当前用户的登录自启计划任务，默认立即拉起后台监听。
- `disable [--json]`：删除计划任务并停止运行中的监听进程。
- `status [--json]`：查询计划任务注册状态、后台监听 PID 与日志路径。

### `scripts/auto-recover-watcher.js`

- `--path "<app.asar>"`：指定自定义 `app.asar` 路径（也支持通过环境变量 `ANTIGRAVITY_ASAR_PATH` 指定）。
- `--once`：仅执行一次只读检查及必要时的恢复后退出。
- `--no-notify`：禁用 Windows 气泡通知（仅写日志）。
- `--test-notify`：发送一条测试气泡通知后退出。

---

## 日志与排查

- 运行日志位于 `%LOCALAPPDATA%\AntigravityContextMeter\auto-recover.log`（超过 200 KB 自动截断保留后半段）。
- 若收到「自动恢复失败」或「自愈已拦截」通知，请先在项目目录执行：

```powershell
node cli.js check
node cli.js status
```

确认具体原因（例如客户端正在运行导致 `app.asar` 文件被占用，或宿主版本发生了需要更新插件的结构变更）。
