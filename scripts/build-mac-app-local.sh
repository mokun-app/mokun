#!/usr/bin/env bash
# build-mac-app-local.sh
# Builds the macOS app on this Mac the way the release does, signed with the
# Developer ID identity, so a local build and a downloaded release share one
# signature: macOS keeps its permissions (microphone, folders, keychain) across
# both, and Sparkle accepts updates between them.
#
# Usage:
#   ./scripts/build-mac-app-local.sh [--skip-bundle] [--install] [--identity "<identity>"]
#
# --skip-bundle  reuse the staged runtime in Resources/ (no runtime change since)
# --install      quit the running Mokun, replace /Applications/Mokun.app, relaunch
# --identity     codesign identity; default: the first "Developer ID Application"
#                in the keychain. "-" signs ad-hoc (no Developer ID on this Mac).
#
# Not notarized: a local build never carries the quarantine flag, so Gatekeeper
# does not ask for a notarization ticket. Releases are notarized in CI.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE=1
INSTALL=0
IDENTITY=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-bundle) BUNDLE=0 ;;
    --install) INSTALL=1 ;;
    --identity) IDENTITY="${2:?--identity needs a value}"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

if [[ -z "$IDENTITY" ]]; then
  IDENTITY="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)"
  if [[ -z "$IDENTITY" ]]; then
    echo "No Developer ID Application identity in the keychain; pass --identity \"-\" for an ad-hoc build." >&2
    exit 1
  fi
fi

if pgrep -f "xcodebuild.*Mokun.xcodeproj" >/dev/null; then
  echo "Another xcodebuild of Mokun.xcodeproj is running; wait for it (shared DerivedData)." >&2
  exit 1
fi

cd "$ROOT"
if [[ $BUNDLE -eq 1 ]]; then
  ./scripts/bundle-runtime.sh --skip-install
fi

VERSION="$(node scripts/release/version.mjs check)"
BUILD_NUMBER="$(node scripts/release/build-number.mjs)"
BUILD_HASH="$(git rev-parse HEAD)"

(
  cd packages/swift-gui
  xcodebuild \
    -project Mokun.xcodeproj \
    -scheme Mokun \
    -configuration Release \
    -destination 'platform=macOS' \
    -skipPackagePluginValidation \
    MARKETING_VERSION="$VERSION" \
    CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
    MOKUN_BUILD_HASH="$BUILD_HASH" \
    CODE_SIGNING_ALLOWED=NO \
    build -quiet
)

APP="$(ls -dt "$HOME"/Library/Developer/Xcode/DerivedData/Mokun-*/Build/Products/Release/Mokun.app | head -1)"
./scripts/sign-mac-app.sh "$APP" "$IDENTITY"
echo "Built and signed: $APP ($VERSION, build $BUILD_NUMBER)"

if [[ $INSTALL -eq 1 ]]; then
  osascript -e 'tell application id "app.mokun.mac" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    pgrep -x Mokun >/dev/null || break
    sleep 1
  done
  rm -rf /Applications/Mokun.app
  ditto "$APP" /Applications/Mokun.app
  codesign --verify --deep --strict /Applications/Mokun.app
  open /Applications/Mokun.app
  echo "Installed /Applications/Mokun.app"
fi
