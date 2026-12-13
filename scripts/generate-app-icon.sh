#!/usr/bin/env bash
# generate-app-icon.sh
# Generates macOS app icon set from the Mokun logo PNG.
# Requires: sips (built into macOS)
#
# Usage:
#   ./scripts/generate-app-icon.sh [source_png]
#   Default source: logo/mokun_logo.png

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="${1:-$ROOT/logo/mokun_logo.png}"
DEST="$ROOT/packages/swift-gui/Mokun/Assets.xcassets/AppIcon.appiconset"

if [[ ! -f "$SOURCE" ]]; then
  echo "Error: Source image not found: $SOURCE"
  exit 1
fi

echo "▸ Generating macOS app icon from: $SOURCE"
echo "  Destination: $DEST"

rm -rf "$DEST"
mkdir -p "$DEST"

# macOS app icon sizes (pixels)
# Format: filename size
SIZES=(
  "icon_16x16.png 16"
  "icon_16x16@2x.png 32"
  "icon_32x32.png 32"
  "icon_32x32@2x.png 64"
  "icon_128x128.png 128"
  "icon_128x128@2x.png 256"
  "icon_256x256.png 256"
  "icon_256x256@2x.png 512"
  "icon_512x512.png 512"
  "icon_512x512@2x.png 1024"
)

for entry in "${SIZES[@]}"; do
  name="${entry%% *}"
  size="${entry##* }"
  echo "  Creating $name (${size}x${size})"
  sips -z "$size" "$size" "$SOURCE" --out "$DEST/$name" >/dev/null 2>&1
done

# Write Contents.json
cat > "$DEST/Contents.json" <<'EOF'
{
  "images" : [
    { "filename" : "icon_16x16.png",      "idiom" : "mac", "scale" : "1x", "size" : "16x16" },
    { "filename" : "icon_16x16@2x.png",   "idiom" : "mac", "scale" : "2x", "size" : "16x16" },
    { "filename" : "icon_32x32.png",       "idiom" : "mac", "scale" : "1x", "size" : "32x32" },
    { "filename" : "icon_32x32@2x.png",    "idiom" : "mac", "scale" : "2x", "size" : "32x32" },
    { "filename" : "icon_128x128.png",     "idiom" : "mac", "scale" : "1x", "size" : "128x128" },
    { "filename" : "icon_128x128@2x.png",  "idiom" : "mac", "scale" : "2x", "size" : "128x128" },
    { "filename" : "icon_256x256.png",     "idiom" : "mac", "scale" : "1x", "size" : "256x256" },
    { "filename" : "icon_256x256@2x.png",  "idiom" : "mac", "scale" : "2x", "size" : "256x256" },
    { "filename" : "icon_512x512.png",     "idiom" : "mac", "scale" : "1x", "size" : "512x512" },
    { "filename" : "icon_512x512@2x.png",  "idiom" : "mac", "scale" : "2x", "size" : "512x512" }
  ],
  "info" : { "author" : "xcode", "version" : 1 }
}
EOF

echo ""
echo "✓ App icon set generated at: $DEST"
echo "  Rebuild the Xcode project to see the new icon."
