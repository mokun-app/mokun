#!/usr/bin/env bash
# bundle-native-tools.sh
# Bundles native CLI tools required by Mokun into the .app Resources directory.
#
# Build machine requirements (install once via Homebrew):
#   brew install ripgrep ast-grep
# OCR and PDF rendering ship inside the runtime (PP-OCRv5 models, pdf.js in Chromium) —
# tesseract and Ghostscript are retired (Chat-Cowork-Folder-Parity Phase 11).
#
# Usage:
#   ./scripts/bundle-native-tools.sh
#   ./scripts/bundle-native-tools.sh --dest /path/to/Resources/tools

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/packages/swift-gui/Mokun/Resources/tools"
COPY_HELPER="$ROOT/scripts/lib/copy-macos-binary.sh"

for arg in "$@"; do
  case "$arg" in
    --dest=*) DEST="${arg#--dest=}" ;;
    --dest)
      shift
      DEST="${1:?--dest requires a path}"
      ;;
  esac
done

if [[ ! -x "$COPY_HELPER" ]]; then
  chmod +x "$COPY_HELPER"
fi

echo "▸ Bundling native tools"
echo "  Dest: $DEST"
echo ""

BIN_DIR="$DEST/bin"
LIB_DIR="$DEST/lib"
SHARE_DIR="$DEST/share"

rm -rf "$DEST"
mkdir -p "$BIN_DIR" "$LIB_DIR" "$SHARE_DIR"

find_brew_bin() {
  local name="$1"
  local formula="${2:-$name}"

  if command -v "$name" >/dev/null 2>&1; then
    command -v "$name"
    return 0
  fi

  if command -v brew >/dev/null 2>&1; then
    local prefix
    prefix="$(brew --prefix "$formula" 2>/dev/null || true)"
    if [[ -n "$prefix" && -x "$prefix/bin/$name" ]]; then
      printf '%s' "$prefix/bin/$name"
      return 0
    fi
  fi

  return 1
}

tool_version() {
  local name="$1"
  local src="$2"
  case "$name" in
    rg) "$src" --version 2>&1 | head -1 | tr -d '\r' ;;
    ast-grep) "$src" --version 2>&1 | head -1 | tr -d '\r' ;;
    *) "$src" --version 2>&1 | head -1 | tr -d '\r' || echo "unknown" ;;
  esac
}

bundle_tool() {
  local name="$1"
  local formula="${2:-$1}"
  local src

  if ! src="$(find_brew_bin "$name" "$formula")"; then
    echo "  ⚠ $name not found — install with: brew install $formula"
    return 1
  fi

  "$COPY_HELPER" "$src" "$BIN_DIR" "$LIB_DIR"
  TOOL_VERSIONS+=("$(printf '{"name":"%s","version":%s}' "$name" "$(node -e "process.stdout.write(JSON.stringify(process.argv[1]))" "$(tool_version "$name" "$src")")")")
}

# mokun-platform — the macOS platform services helper (Vision OCR, PDFKit
# rasterization, ImageIO decode). Built from packages/platform-helper; the
# runtime calls it only through tools/document/platform-services.ts.
bundle_platform_helper() {
  local pkg="$ROOT/packages/platform-helper"
  if ! command -v swift >/dev/null 2>&1; then
    echo "  ⚠ swift not found — mokun-platform not bundled (OCR falls back to PP-OCRv5, rendering to pdf.js in Chromium)"
    return 1
  fi
  (cd "$pkg" && swift build -c release --arch arm64 >/dev/null)
  # Ask SwiftPM where it put the binary: build systems differ (.build/<triple>/release
  # vs .build/out/Products/Release); a fixed path can silently ship a stale helper.
  local bin_dir
  bin_dir="$(cd "$pkg" && swift build -c release --arch arm64 --show-bin-path)"
  local built="$bin_dir/mokun-platform"
  if [[ ! -x "$built" ]]; then
    echo "  ✗ mokun-platform build produced no binary"
    return 1
  fi
  cp -f "$built" "$BIN_DIR/mokun-platform"
  chmod +x "$BIN_DIR/mokun-platform"
  local version
  version="$("$BIN_DIR/mokun-platform" version | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.stdout.write(`contract ${j.contract}`)})')"
  TOOL_VERSIONS+=("$(printf '{"name":"mokun-platform","version":"%s"}' "$version")")
  echo "  ✓ mokun-platform ($version)"
}

TOOL_VERSIONS=()
MISSING=0
bundle_platform_helper || MISSING=$((MISSING + 1))
bundle_tool rg ripgrep || MISSING=$((MISSING + 1))
bundle_tool ast-grep ast-grep || MISSING=$((MISSING + 1))

TOOLS_JSON="$(printf '%s\n' "${TOOL_VERSIONS[@]}" | paste -sd, -)"

cat > "$DEST/manifest.json" <<EOF
{
  "builtAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "tools": [${TOOLS_JSON}]
}
EOF

echo ""
if [[ "$MISSING" -gt 0 ]]; then
  echo "⚠ Bundled with $MISSING missing tool(s). Install Homebrew packages on the"
  echo "  build machine and re-run ./scripts/bundle-native-tools.sh"
  exit 1
fi

echo "✓ Native tools bundled to:"
echo "  $DEST"
