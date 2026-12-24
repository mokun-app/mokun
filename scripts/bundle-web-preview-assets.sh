#!/usr/bin/env bash
# bundle-web-preview-assets.sh
# Bundles Mermaid + KaTeX into the Swift app for offline markdown previews, and
# the same mermaid.min.js and KaTeX (JS, CSS, woff2 fonts) into the iOS Companion.
#
# Usage:
#   ./scripts/bundle-web-preview-assets.sh

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/packages/swift-gui/Mokun/Resources/web-preview"
IOS_DEST="$ROOT/packages/ios-gui/MokunCompanion/WebAssets"
# The Tauri client pins the same Mermaid + KaTeX in apps/tauri-gui/package.json.
MERMAID_VERSION="12.2.0"
KATEX_VERSION="0.19.1"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

NPM="$(command -v npm || true)"
# Xcode runs build phases with a minimal PATH that lacks the Homebrew prefixes.
if [[ -z "$NPM" ]]; then
  for prefix in /opt/homebrew/bin /usr/local/bin; do
    if [[ -x "$prefix/npm" ]]; then
      NPM="$prefix/npm"
      break
    fi
  done
fi
if [[ -z "$NPM" && -x "$HOME/.nvm/versions/node/v22.22.2/bin/npm" ]]; then
  NPM="$HOME/.nvm/versions/node/v22.22.2/bin/npm"
fi
if [[ -z "$NPM" ]]; then
  echo "error: npm not found — install Node.js or set PATH" >&2
  exit 1
fi
# npm's shebang is `env node`, so its own directory must be on PATH too.
export PATH="$(dirname "$NPM"):$PATH"

echo "▸ Bundling offline web preview assets (Mermaid + KaTeX)"
echo "  Dest: $DEST"
echo "  Dest (iOS Companion): $IOS_DEST"

MERMAID_OUT="$DEST/mermaid/mermaid.min.js"
KATEX_JS_OUT="$DEST/katex/katex.min.js"
KATEX_CSS_OUT="$DEST/katex/katex.min.css"
KATEX_AUTORENDER_OUT="$DEST/katex/contrib/auto-render.min.js"
IOS_MERMAID_OUT="$IOS_DEST/mermaid.min.js"
# The Companion's "Open-Source Licenses" screen shows this beside its own notice (mermaid.min.js embeds no banner).
IOS_MERMAID_LICENSE="$IOS_DEST/mermaid-LICENSE.txt"
IOS_KATEX_JS="$IOS_DEST/katex.min.js"
IOS_KATEX_CSS="$IOS_DEST/katex.min.css"
IOS_KATEX_LICENSE="$IOS_DEST/katex-LICENSE.txt"

# One owner for the Companion copy: it is always the Mac's file, so both apps draw with the same Mermaid.
stage_ios_mermaid() {
  mkdir -p "$IOS_DEST"
  if cp -f "$MERMAID_OUT" "$IOS_MERMAID_OUT"; then
    echo "  ✓ Mermaid (iOS Companion): $IOS_MERMAID_OUT"
  else
    echo "warning: could not stage Mermaid for the iOS Companion" >&2
  fi
}

stage_ios_mermaid_license() {
  mkdir -p "$IOS_DEST"
  local source
  for source in "$STAGE/node_modules/mermaid/LICENSE" "$ROOT/node_modules/mermaid/LICENSE"; do
    if [[ -f "$source" ]] && cp -f "$source" "$IOS_MERMAID_LICENSE"; then return 0; fi
  done
  echo "warning: could not stage the Mermaid license for the iOS Companion" >&2
}

# The first of the given package folders that holds the pinned KaTeX with its fonts.
pinned_katex_dir() {
  local candidate
  for candidate in "$@"; do
    if [[ -d "$candidate/dist/fonts" ]] && grep -qs "\"version\": \"$KATEX_VERSION\"" "$candidate/package.json"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

# The Companion serves KaTeX flat from the bundle root (`MathAssetSchemeHandler`): the Mac's script, its
# stylesheet cut down to woff2 with the font urls made relative to the sheet, and the 20 woff2 fonts.
stage_ios_katex() {
  mkdir -p "$IOS_DEST"
  local dist
  dist="$(pinned_katex_dir "$STAGE/node_modules/katex" "$ROOT/node_modules/katex")"
  if [[ -z "$dist" || ! -f "$KATEX_JS_OUT" || ! -f "$KATEX_CSS_OUT" ]]; then
    echo "warning: could not stage KaTeX for the iOS Companion" >&2
    return 0
  fi
  cp -f "$KATEX_JS_OUT" "$IOS_KATEX_JS"
  cp -f "$dist"/dist/fonts/*.woff2 "$IOS_DEST/"
  sed -E 's#,url\(fonts/[^)]*\) format\("(woff|truetype)"\)##g; s#url\(fonts/#url(#g' "$KATEX_CSS_OUT" > "$IOS_KATEX_CSS"
  cp -f "$dist/LICENSE" "$IOS_KATEX_LICENSE"
  echo "  ✓ KaTeX (iOS Companion): $IOS_DEST"
}

# Each minified bundle carries its own `version:"x.y.z"` literal, so a version bump restages
# without a stamp file the Xcode build phase would have to declare as an output.
bundle_has_version() {
  [[ -f "$1" ]] && grep -q "version:\"$2\"" "$1"
}

# The stylesheet names the fonts it loads; WebKit takes the woff2 one, so that is what the Mac app carries.
# Each is also a declared output of the Xcode build phase, whose sandbox refuses any other write.
katex_woff2_names() {
  grep -o 'fonts/[A-Za-z0-9_-]*\.woff2' "$KATEX_CSS_OUT"
}

katex_fonts_present() {
  [[ -f "$KATEX_CSS_OUT" ]] || return 1
  local font
  for font in $(katex_woff2_names); do
    [[ -f "$DEST/katex/$font" ]] || return 1
  done
}

stage_katex_fonts() {
  mkdir -p "$DEST/katex/fonts"
  local font
  for font in $(katex_woff2_names); do
    cp -f "$1/dist/$font" "$DEST/katex/$font" || echo "warning: could not copy KaTeX font $font" >&2
  done
}

# Formulas draw wrong without their fonts, so no source having them fails the build step.
require_katex_fonts() {
  katex_fonts_present && return 0
  local missing="" font
  if [[ -f "$KATEX_CSS_OUT" ]]; then
    for font in $(katex_woff2_names); do
      [[ -f "$DEST/katex/$font" ]] || missing="$missing ${font#fonts/}"
    done
  else
    missing=" all of them (katex.min.css is missing too)"
  fi
  echo "error: KaTeX fonts missing:$missing" >&2
  echo "error: neither $ROOT/node_modules/katex ($KATEX_VERSION) nor npm provided them; run npm ci or go online" >&2
  exit 1
}

# Fonts alone come from the checkout's own install, which needs no network.
if bundle_has_version "$KATEX_JS_OUT" "$KATEX_VERSION" && ! katex_fonts_present; then
  if local_katex="$(pinned_katex_dir "$ROOT/node_modules/katex")"; then
    stage_katex_fonts "$local_katex"
  fi
fi

if bundle_has_version "$MERMAID_OUT" "$MERMAID_VERSION" && bundle_has_version "$KATEX_JS_OUT" "$KATEX_VERSION" \
  && [[ -f "$KATEX_AUTORENDER_OUT" ]] && katex_fonts_present; then
  bundle_has_version "$IOS_MERMAID_OUT" "$MERMAID_VERSION" || stage_ios_mermaid
  [[ -f "$IOS_MERMAID_LICENSE" ]] || stage_ios_mermaid_license
  { bundle_has_version "$IOS_KATEX_JS" "$KATEX_VERSION" && [[ -f "$IOS_KATEX_CSS" && -f "$IOS_KATEX_LICENSE" && -f "$IOS_DEST/KaTeX_Main-Regular.woff2" ]]; } || stage_ios_katex
  echo "  ✓ Offline web preview assets already present; skipping rebuild"
  exit 0
fi

cd "$STAGE"
if ! "$NPM" init -y >/dev/null 2>&1; then
  echo "warning: npm init failed; keeping existing assets" >&2
  require_katex_fonts
  exit 0
fi
if ! "$NPM" install "mermaid@$MERMAID_VERSION" "katex@$KATEX_VERSION" --silent; then
  echo "warning: npm install failed; keeping existing assets" >&2
  require_katex_fonts
  exit 0
fi

mkdir -p "$DEST/mermaid" "$DEST/katex/contrib"

if ! cp -f "$STAGE/node_modules/mermaid/dist/mermaid.min.js" "$DEST/mermaid/"; then
  echo "warning: could not copy Mermaid asset; keeping existing file" >&2
fi
if ! cp -f "$STAGE/node_modules/katex/dist/katex.min.js" "$DEST/katex/"; then
  echo "warning: could not copy KaTeX JS asset; keeping existing file" >&2
fi
if ! cp -f "$STAGE/node_modules/katex/dist/katex.min.css" "$DEST/katex/"; then
  echo "warning: could not copy KaTeX CSS asset; keeping existing file" >&2
fi
if ! cp -f "$STAGE/node_modules/katex/dist/contrib/auto-render.min.js" "$DEST/katex/contrib/"; then
  echo "warning: could not copy KaTeX auto-render asset; keeping existing file" >&2
fi

stage_katex_fonts "$STAGE/node_modules/katex"
require_katex_fonts

[[ -f "$MERMAID_OUT" ]] && stage_ios_mermaid
stage_ios_mermaid_license
stage_ios_katex

echo "  ✓ Mermaid: $DEST/mermaid/mermaid.min.js"
echo "  ✓ KaTeX:   $DEST/katex/katex.min.js"
echo "✓ Web preview assets ready"
