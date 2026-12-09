#!/bin/bash
# BK After Effects Tools - installer for macOS
# Double-click this file (or run:  bash install_mac.command). Quit After Effects first.
# Install only some tools:  bash install_mac.command BKToolkit BKAutoLayout
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/extensions"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions"

if [ ! -d "$SRC" ]; then echo "Can't find the 'extensions' folder next to this installer."; exit 1; fi
if pgrep -x "After Effects" >/dev/null 2>&1; then echo "Note: After Effects is open. Restart it after installing."; fi

TOOLS=("$@")
if [ ${#TOOLS[@]} -eq 0 ]; then
  for d in "$SRC"/*/; do TOOLS+=("$(basename "$d")"); done
fi

mkdir -p "$DEST"
echo ""
for t in "${TOOLS[@]}"; do
  if [ ! -d "$SRC/$t" ]; then echo "  skipped $t (not found)"; continue; fi
  rm -rf "$DEST/$t"
  # BK Toolkit used to be called BK Motion Tools: remove the old copy so they don't clash
  if [ "$t" = "BKToolkit" ]; then rm -rf "$DEST/BKMotionTools"; fi
  cp -R "$SRC/$t" "$DEST/$t"
  xattr -dr com.apple.quarantine "$DEST/$t" 2>/dev/null || true
  echo "  installed $t"
done

# allow unsigned extensions (CEP 9 - 13 covers After Effects 2019 - 2026+)
for v in 9 10 11 12 13; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done

echo ""
echo "Done. Open After Effects > Window > Extensions."
echo ""
read -n 1 -s -r -p "Press any key to close"
echo ""
