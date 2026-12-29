#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)' 2>/dev/null; then
  echo '请先安装 Node.js 24 或更高版本，再启动 Codex Atlas。' >&2
  exit 1
fi

app=dist/Atlas.app
for source in build-macos.sh macos/Info.plist macos/Atlas.icns macos/main.swift macos/Follow.swift; do
  if [[ ! -x "$app/Contents/MacOS/Atlas" || "$source" -nt "$app/Contents/MacOS/Atlas" ]]; then
    ./build-macos.sh
    break
  fi
done
exec /usr/bin/open --env "PATH=$PATH" --env "CODEX_HOME=${CODEX_HOME:-$HOME/.codex}" "$app"
