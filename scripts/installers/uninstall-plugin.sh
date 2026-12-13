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
  ELECTRON_RUN_AS_NODE=1 "$NODE_BIN" "$CLI_JS" uninstall-plugin "$@"
else
  "$NODE_BIN" -e 'const [ma, mi] = process.versions.node.split(".").map(Number); if (ma < 22 || (ma === 22 && mi < 4)) { console.error("Error: Node.js >= 22.4.0 is required, found " + process.versions.node); process.exit(1); }'
  "$NODE_BIN" "$CLI_JS" uninstall-plugin "$@"
fi
