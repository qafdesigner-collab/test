#!/bin/bash
# Multi Replace - Illustrator panel installer (macOS)
# Double-click this file (or run: bash install-mac.command)
cd "$(dirname "$0")"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/MultiReplace"

echo "Allowing unsigned extensions (PlayerDebugMode)..."
for v in 6 7 8 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo "Copying panel to $DEST ..."
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -R "MultiReplace" "$DEST"

echo
echo "Done! Quit and restart Illustrator, then open: Window > Extensions > Multi Replace"
