#!/usr/bin/env bash
# build-dmg.sh
# Packs a built macOS .app into the drag-to-install disk image: the app on the
# left, an "Applications" link on the right, the branded background between
# them, the app icon as the volume icon.
#
# Usage:
#   ./scripts/build-dmg.sh --app path/to/App.app [options]
#
# Options:
#   --app PATH          the built .app (required)
#   --out PATH          the .dmg to write (default: dist/<name>-<version>.dmg)
#   --volname NAME      volume / window title (default: the app's display name)
#   --format FORMAT     hdiutil image format (default: ULMO, lzma; UDZO = zlib)
#   --sign IDENTITY     codesign the .dmg, e.g. "Developer ID Application: … (TEAMID)"
#   --notarize PROFILE  submit to Apple notarization with this notarytool
#                       keychain profile, wait, then staple; needs --sign
#
# Every name comes from the app's Info.plist, so a renamed app needs no edit here.
# Layout comes from packages/swift-gui/dmg/ (background.svg is the master,
# render the PNGs with `node scripts/render-dmg-background.mjs`).
#
# Why hdiutil + Finder AppleScript and no packaging tool: the layout lives in
# the volume's .DS_Store, and letting Finder write it is what Apple supports;
# both ship with macOS, so the build needs nothing installed. Finder needs a
# logged-in session (GitHub's macOS runners have one) and, run from a terminal,
# the one-time "control Finder" permission (System Settings › Privacy &
# Security › Automation).
#
# Finder draws a window with a background picture in light appearance, so the
# icon labels stay dark in Dark Mode too and the light paper stays readable.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ASSETS="$ROOT/packages/swift-gui/dmg"

# Icon centres in window points: a contract with background.svg (the trail
# starts at the app, the coffee ring surrounds the Applications spot).
APP_X=170
APP_Y=180
LINK_X=490
LINK_Y=180
ICON_SIZE=128
TEXT_SIZE=13
WINDOW_LEFT=200
WINDOW_TOP=120

APP=""
OUT=""
VOLNAME=""
FORMAT="ULMO"
SIGN_IDENTITY=""
NOTARY_PROFILE=""

die() {
  echo "✗ $*" >&2
  exit 1
}

# GitHub's macOS runners now and then fail hdiutil with "Resource busy" and
# time out Apple events to a Finder that is still starting; a retry clears both.
retry() {
  local attempt
  for attempt in 1 2; do
    "$@" && return 0
    echo "  retrying in $((attempt * 10)) s: $1" >&2
    sleep $((attempt * 10))
  done
  "$@"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --app) APP="${2:-}"; shift 2 ;;
    --out) OUT="${2:-}"; shift 2 ;;
    --volname) VOLNAME="${2:-}"; shift 2 ;;
    --format) FORMAT="${2:-}"; shift 2 ;;
    --sign) SIGN_IDENTITY="${2:-}"; shift 2 ;;
    --notarize) NOTARY_PROFILE="${2:-}"; shift 2 ;;
    -h | --help) sed -n '2,/^$/s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) die "unknown option: $1 (see --help)" ;;
  esac
done

[[ -n "$APP" ]] || die "--app is required (see --help)"
APP="${APP%/}"
[[ -d "$APP" && -f "$APP/Contents/Info.plist" ]] || die "not an app bundle: $APP"
[[ -z "$NOTARY_PROFILE" || -n "$SIGN_IDENTITY" ]] || die "--notarize needs --sign"
for f in background.png background@2x.png; do
  [[ -f "$ASSETS/$f" ]] || die "missing $ASSETS/$f (run: node scripts/render-dmg-background.mjs)"
done

plist() { /usr/libexec/PlistBuddy -c "Print :$1" "$APP/Contents/Info.plist" 2>/dev/null || true; }

APP_BUNDLE="$(basename "$APP")"
DISPLAY_NAME="$(plist CFBundleDisplayName)"
[[ -n "$DISPLAY_NAME" ]] || DISPLAY_NAME="$(plist CFBundleName)"
[[ -n "$DISPLAY_NAME" ]] || DISPLAY_NAME="${APP_BUNDLE%.app}"
VERSION="$(plist CFBundleShortVersionString)"
ICON_FILE="$(plist CFBundleIconFile)"
[[ -z "$ICON_FILE" || "$ICON_FILE" == *.icns ]] || ICON_FILE="$ICON_FILE.icns"

VOLNAME="${VOLNAME:-$DISPLAY_NAME}"
OUT="${OUT:-$ROOT/dist/$DISPLAY_NAME${VERSION:+-$VERSION}.dmg}"
mkdir -p "$(dirname "$OUT")"

WINDOW_W="$(sips -g pixelWidth "$ASSETS/background.png" | awk '/pixelWidth/ {print $2}')"
WINDOW_H="$(sips -g pixelHeight "$ASSETS/background.png" | awk '/pixelHeight/ {print $2}')"

[[ ! -e "/Volumes/$VOLNAME" ]] || die "a volume named \"$VOLNAME\" is already mounted; eject it first"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/build-dmg.XXXXXX")"
DEVICE=""
cleanup() {
  if [[ -n "$DEVICE" ]]; then hdiutil detach "$DEVICE" -force -quiet || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "▸ DMG for $APP_BUNDLE ($DISPLAY_NAME ${VERSION:-unversioned})"
echo "  Out:   $OUT"

# ── 1. Writable image, filled in place ───────────────────────────────────────
# A sparse image grows only as far as it is written, and the app is copied in
# once, straight onto the mounted volume: no staging copy, so the peak disk use
# is about one app plus the compressed result.
APP_MB="$(du -sm "$APP" | awk '{print $1}')"
SIZE_MB=$((APP_MB + APP_MB / 10 + 64))
echo "▸ Creating writable image (up to ${SIZE_MB} MB)"
create_image() {
  rm -f "$WORK/rw.sparseimage"
  hdiutil create -quiet -size "${SIZE_MB}m" -fs HFS+ -volname "$VOLNAME" \
    -type SPARSE "$WORK/rw.sparseimage"
}
retry create_image

ATTACH="$(hdiutil attach "$WORK/rw.sparseimage" -readwrite -noverify -noautoopen)"
DEVICE="$(echo "$ATTACH" | awk '/^\/dev\// {print $1; exit}')"
MOUNT="$(echo "$ATTACH" | awk -F'\t' '/\/Volumes\// {print $NF; exit}')"
[[ -n "$DEVICE" && -d "$MOUNT" ]] || die "could not mount the writable image"
[[ "$(basename "$MOUNT")" == "$VOLNAME" ]] || die "mounted as \"$MOUNT\", expected /Volumes/$VOLNAME"

echo "▸ Copying $APP_BUNDLE (${APP_MB} MB)"
ditto "$APP" "$MOUNT/$APP_BUNDLE"
ln -s /Applications "$MOUNT/Applications"
mkdir "$MOUNT/.background"
# One TIFF with both resolutions: Finder picks the @2x frame on Retina screens.
tiffutil -cathidpicheck "$ASSETS/background.png" "$ASSETS/background@2x.png" \
  -out "$MOUNT/.background/background.tiff" >/dev/null 2>&1

# ── 2. Window layout, written by Finder into .DS_Store ────────────────────────
echo "▸ Laying out the Finder window"
# Finder's bounds include the title bar; ask AppKit how tall it is on this macOS
# so the content area matches the background exactly.
TITLEBAR_H="$(osascript -l JavaScript -e 'ObjC.import("AppKit");
  const m = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable | $.NSWindowStyleMaskMiniaturizable;
  Math.round($.NSWindow.frameRectForContentRectStyleMask($.NSMakeRect(0, 0, 100, 100), m).size.height - 100)')"
[[ "$TITLEBAR_H" =~ ^[0-9]+$ ]] || die "could not measure the window title bar"
LAYOUT_SCRIPT="$(cat <<'APPLESCRIPT'
on run argv
  set volName to item 1 of argv
  set appName to item 2 of argv
  set {wLeft, wTop, wWidth, wHeight} to {item 3 of argv as integer, item 4 of argv as integer, item 5 of argv as integer, item 6 of argv as integer}
  set {appX, appY, linkX, linkY} to {item 7 of argv as integer, item 8 of argv as integer, item 9 of argv as integer, item 10 of argv as integer}
  set {iconSize, textSize} to {item 11 of argv as integer, item 12 of argv as integer}
  tell application "Finder"
    tell disk volName
      open
      set theWindow to container window
      set current view of theWindow to icon view
      set toolbar visible of theWindow to false
      set statusbar visible of theWindow to false
      set the bounds of theWindow to {wLeft, wTop, wLeft + wWidth, wTop + wHeight}
      set viewOptions to the icon view options of theWindow
      set arrangement of viewOptions to not arranged
      set icon size of viewOptions to iconSize
      set text size of viewOptions to textSize
      set shows item info of viewOptions to false
      set shows icon preview of viewOptions to false
      set background picture of viewOptions to file ".background:background.tiff"
      set position of item appName of theWindow to {appX, appY}
      set position of item "Applications" of theWindow to {linkX, linkY}
      close
      open
      update without registering applications
      delay 1
      close
    end tell
  end tell
end run
APPLESCRIPT
)"
retry osascript -e "$LAYOUT_SCRIPT" "$VOLNAME" "$APP_BUNDLE" \
  "$WINDOW_LEFT" "$WINDOW_TOP" "$WINDOW_W" "$((WINDOW_H + TITLEBAR_H))" \
  "$APP_X" "$APP_Y" "$LINK_X" "$LINK_Y" "$ICON_SIZE" "$TEXT_SIZE" >/dev/null

# Finder writes .DS_Store asynchronously after the window closes.
for _ in $(seq 1 30); do
  [[ -f "$MOUNT/.DS_Store" ]] && break
  sleep 1
done
[[ -f "$MOUNT/.DS_Store" ]] || die "Finder did not write the window layout (.DS_Store)"

# The volume icon goes in only now: on macOS 27 Finder deletes a .VolumeIcon.icns
# and clears the custom-icon flag while it lays out the window.
if [[ -n "$ICON_FILE" && -f "$APP/Contents/Resources/$ICON_FILE" ]]; then
  cp "$APP/Contents/Resources/$ICON_FILE" "$MOUNT/.VolumeIcon.icns"
  # kHasCustomIcon in the root folder's FinderInfo.
  xattr -wx com.apple.FinderInfo \
    0000000000000000040000000000000000000000000000000000000000000000 "$MOUNT"
fi

# Bookkeeping folders the system created while the volume was writable.
for junk in .fseventsd .Trashes .TemporaryItems .DocumentRevisions-V100; do
  [[ -e "$MOUNT/$junk" ]] || continue
  chmod -R u+rwx "$MOUNT/$junk" 2>/dev/null || true
  rm -rf "${MOUNT:?}/$junk" 2>/dev/null || echo "  note: could not remove $junk (hidden, harmless)"
done
sync

for attempt in 1 2 3 4 5; do
  if hdiutil detach "$DEVICE" -quiet; then DEVICE=""; break; fi
  echo "  volume busy, retrying detach ($attempt)"
  sleep "$attempt"
done
[[ -z "$DEVICE" ]] || { hdiutil detach "$DEVICE" -force -quiet && DEVICE=""; }

# ── 3. Compress ───────────────────────────────────────────────────────────────
echo "▸ Compressing ($FORMAT)"
convert_image() {
  rm -f "$OUT"
  hdiutil convert -quiet "$WORK/rw.sparseimage" -format "$FORMAT" -o "$OUT"
}
retry convert_image

# ── 4. Sign and notarize (only when asked) ────────────────────────────────────
if [[ -n "$SIGN_IDENTITY" ]]; then
  echo "▸ Signing with $SIGN_IDENTITY"
  codesign --force --timestamp --sign "$SIGN_IDENTITY" "$OUT"
  codesign --verify --verbose=2 "$OUT"
fi
if [[ -n "$NOTARY_PROFILE" ]]; then
  echo "▸ Notarizing (profile $NOTARY_PROFILE)"
  node "$ROOT/scripts/release/notarize.mjs" "$OUT" --profile "$NOTARY_PROFILE"
  xcrun stapler staple "$OUT"
  spctl --assess --type open --context context:primary-signature --verbose=2 "$OUT"
fi

echo "✓ $OUT ($(du -h "$OUT" | awk '{print $1}'))"
