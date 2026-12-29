#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

app=dist/Atlas.app
sources=(macos/main.swift macos/Follow.swift)
if [[ ${1:-} == --test ]]; then
  app=dist/AtlasSmoke.app
  sources+=(-D SMOKE macos/Smoke.swift)
fi

mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp macos/Info.plist "$app/Contents/Info.plist"
cp macos/Atlas.icns "$app/Contents/Resources/Atlas.icns"
if [[ ${1:-} == --test ]]; then
  plutil -replace CFBundleIdentifier -string com.find1one.codex-atlas.smoke "$app/Contents/Info.plist"
fi
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos13.0" -module-cache-path "$PWD/dist/ModuleCache" \
  "${sources[@]}" -o "$app/Contents/MacOS/Atlas"
codesign --force --sign - "$app"
touch "$app"
echo "Built $app"
