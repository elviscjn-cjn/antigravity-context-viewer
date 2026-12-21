#!/usr/bin/env bash
set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLI_JS="$SCRIPT_DIR/cli.js"
if [ ! -f "$CLI_JS" ] && [ -f "$SCRIPT_DIR/../../cli.js" ]; then
  CLI_JS="$SCRIPT_DIR/../../cli.js"
fi
cd "$(dirname "$CLI_JS")"

NODE_BIN=""
USE_ELECTRON_NODE=""

if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
elif [ -x "/opt/homebrew/bin/node" ]; then
  NODE_BIN="/opt/homebrew/bin/node"
elif [ -x "/usr/local/bin/node" ]; then
  NODE_BIN="/usr/local/bin/node"
elif [ -x "/Applications/Antigravity.app/Contents/MacOS/Antigravity" ]; then
  NODE_BIN="/Applications/Antigravity.app/Contents/MacOS/Antigravity"
  USE_ELECTRON_NODE="1"
else
  echo "Error: Node.js (>= 22.4.0) or Antigravity was not found." >&2
  exit 1
fi

if [ -n "$USE_ELECTRON_NODE" ]; then
  ELECTRON_RUN_AS_NODE=1 "$NODE_BIN" "$CLI_JS" install-plugin "$@"
else
  "$NODE_BIN" -e 'const [ma, mi] = process.versions.node.split(".").map(Number); if (ma < 22 || (ma === 22 && mi < 4)) { console.error("Error: Node.js >= 22.4.0 is required, found " + process.versions.node); process.exit(1); }'
  "$NODE_BIN" "$CLI_JS" install-plugin "$@"
fi

IS_WSL="0"
if [ -n "${WSL_DISTRO_NAME:-}" ] || [ -n "${WSL_INTEROP:-}" ]; then
  IS_WSL="1"
elif [ -r /proc/version ] && grep -qiE 'microsoft|wsl' /proc/version 2>/dev/null; then
  IS_WSL="1"
fi

if [ "$IS_WSL" = "1" ]; then
  DISTRO_LABEL="${WSL_DISTRO_NAME:-WSL2}"
  echo ""
  echo "WSL2 detected (${DISTRO_LABEL}): native plugin installed to ~/.gemini/config/plugins/context-viewer."
  echo "State directory and host AppData will automatically bridge to the Windows host AntigravityContextMeter folder."
  echo "Tip: if Windows drives use a custom mount or user path, set AG_METER_WIN_USERPROFILE or AG_METER_STATE_DIR."
  echo "已检测到 WSL2 环境 (${DISTRO_LABEL})：原生插件已安装至 ~/.gemini/config/plugins/context-viewer，运行时将自动桥接 Windows 宿主状态目录与账号额度账本。"
  echo "提示：如 Windows 盘符或用户目录位于自定义挂载路径，可通过环境变量 AG_METER_WIN_USERPROFILE 或 AG_METER_STATE_DIR 指定。"
fi
