#!/bin/bash
# BK After Effects Tools - uninstaller for macOS. Quit After Effects first.
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions"
echo ""
for d in "$HERE"/extensions/*/; do
  t="$(basename "$d")"
  if [ -d "$DEST/$t" ]; then rm -rf "$DEST/$t"; echo "  removed $t"; fi
  if [ -d "/Library/Application Support/Adobe/CEP/extensions/$t" ]; then
    echo "  $t is also in /Library/Application Support/Adobe/CEP/extensions (delete it there by hand)"
  fi
done
# BK Toolkit used to be called BK Motion Tools
if [ -d "$DEST/BKMotionTools" ]; then rm -rf "$DEST/BKMotionTools"; echo "  removed BKMotionTools (old name of BK Toolkit)"; fi
echo ""
echo "Done. Restart After Effects."
read -n 1 -s -r -p "Press any key to close"
echo ""
