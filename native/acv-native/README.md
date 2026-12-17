# acv-native

Native Rust helper binary for Antigravity Context Viewer.

## Subcommands

- `acv-native version --json`
- `acv-native hook rehydrate [--script <path> | --script-ref <ref>]`
- `acv-native hook silent-nudge [--script <path> | --script-ref <ref>]`
- `acv-native attachment-scan [--json-lines]`

## Build

Use `node scripts/build-native.js` from the repository root. The build script always routes `CARGO_TARGET_DIR` outside the repository working tree and verifies static CRT linkage on Windows targets.

## 兼容性说明

下表记录原生引擎与 Python 辅助脚本之间已知且可接受的行为差异：

| 场景 | Python | 原生 | 影响 |
| :--- | :--- | :--- | :--- |
| JSON `NaN`/`Infinity` 字面量 | 接受 | 该行解析失败 | AGY 不产生此类字面量，无影响 |
| `step_index` 超出 i64 | 大整数 | 视为无提示 | 常规会话不会触及 |
| Windows `st_ino` 计算方式 | 可能为 128 位 FileId | 64 位 FileIndex | 切换运行时后首轮全量重扫 |
| 链接判定 | 仅 symlink/junction 两种 tag | 所有名称代理类 reparse point | 原生更保守 (fail-closed) |
| 正则 `\s` 是否含 `\x1c-\x1f` | 含 | 不含 | 仅影响罕见控制分隔符 |
| 环境变量全角数字 | `int("５")` 成功 | 取默认值 | 常规配置不受影响 |
| `py_str` 对列表/对象的 repr | Python repr | 近似 repr | 仅影响工具摘要文本 |
| gb18030 映射表版本 | CPython 2005 版 | WHATWG | 极少数码位有差异 |
| 附件 stdin 编码 | 本地代码页 | UTF-8 | 原生修复中文路径乱码 |
| 附件条目缺 `path` | 整体失败 | 单项 unknown | 原生改进单项隔离 |
| 图片尺寸 (未装 Pillow) | WebP/TIFF/渐进 JPEG 兜底 258/1120 | 实际尺寸 | 与安装 Pillow 的 Python 一致 |
| PDF (无 Python) | 不可用 | 页数估算 partial | 无 Python 时提供页数与 Token 区间估算 |
| Windows Hook 路径解析 | `set PATH=...` | `set PATH=...` | 内容寻址文件名降低了同名冲突概率 |
