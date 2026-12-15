#!/usr/bin/env bash
# Builds and tests the Swift package, the Mac app and the Companion: the
# Swift apps workflow and, locally, `npm run release:swift:ci`.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "swift-ci: xcodebuild not found — set DEVELOPER_DIR to a full Xcode.app" >&2
  exit 1
fi

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "swift-ci: xcodebuild requires Xcode (not Command Line Tools only)" >&2
  exit 1
fi

# xcodebuild test rejects generic/platform=iOS Simulator — pick a concrete device.
ios_sim_destination() {
  if [[ -n "${MOKUN_IOS_SIM_DESTINATION:-}" ]]; then
    printf '%s' "$MOKUN_IOS_SIM_DESTINATION"
    return 0
  fi
  local line name
  line="$(xcrun simctl list devices available | grep -E '^\s+iPhone ' | head -1 || true)"
  if [[ -z "$line" ]]; then
    echo "swift-ci: no iPhone simulator available (set MOKUN_IOS_SIM_DESTINATION)" >&2
    return 1
  fi
  name="$(sed -E 's/^[[:space:]]+//; s/[[:space:]]*\([^)]*\).*//' <<<"$line" | sed 's/[[:space:]]*$//')"
  printf 'platform=iOS Simulator,name=%s' "$name"
}

# Tests assert the English source text; the String Catalogs ship translations,
# so every test run pins the test language (`swift test` would inherit the
# machine's language — the shared schemes pin it for the app tests).
echo "== MokunGUIKit (xcodebuild test, English) =="
(
  cd packages/MokunGUIKit
  xcodebuild \
    -scheme MokunGUIKit \
    -destination 'platform=macOS' \
    -testLanguage en \
    -testRegion US \
    test
)

echo "== Mokun macOS build + unit tests =="
(
  cd packages/swift-gui
  xcodebuild \
    -project Mokun.xcodeproj \
    -scheme Mokun \
    -destination 'platform=macOS' \
    -configuration Debug \
    -skipPackagePluginValidation \
    CODE_SIGNING_ALLOWED=NO \
    build test
)

echo "== Mokun Companion simulator build + contract tests =="
IOS_DEST="$(ios_sim_destination)"
echo "swift-ci: companion destination=$IOS_DEST"
(
  cd packages/ios-gui
  xcodebuild \
    -project MokunCompanion.xcodeproj \
    -scheme MokunCompanion \
    -sdk iphonesimulator \
    -destination "$IOS_DEST" \
    -configuration Debug \
    CODE_SIGNING_ALLOWED=NO \
    build test
)

echo "swift-ci: all Swift gates green"
