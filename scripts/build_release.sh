#!/bin/bash
# Builds one download per tool in ./release:  <Tool>-v<version>.zip
# Each zip holds the extension, the Mac/Windows installers, the uninstallers, the README and the license.
# Run from anywhere:  bash scripts/build_release.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/release"
mkdir -p "$OUT"
for dir in "$ROOT"/extensions/*/; do
  tool="$(basename "$dir")"
  ver="$(sed -n 's/.*ExtensionBundleVersion="\([^"]*\)".*/\1/p' "$dir/CSXS/manifest.xml" | head -1)"
  name="$tool-v$ver"
  tmp="$(mktemp -d)"
  mkdir -p "$tmp/$name/extensions"
  cp -R "$dir" "$tmp/$name/extensions/$tool"
  find "$tmp" \( -name ".DS_Store" -o -name "__MACOSX" -o -name ".debug" \) -prune -exec rm -rf {} +
  cp "$ROOT"/install_mac.command "$ROOT"/uninstall_mac.command "$ROOT"/install_windows.bat "$ROOT"/uninstall_windows.bat "$ROOT"/LICENSE "$tmp/$name/"
  cp "$ROOT/README.md" "$tmp/$name/README.md"
  chmod +x "$tmp/$name"/*.command
  rm -f "$OUT/$name.zip"
  (cd "$tmp" && zip -qr -X "$OUT/$name.zip" "$name")
  rm -rf "$tmp"
  echo "built release/$name.zip"
done
