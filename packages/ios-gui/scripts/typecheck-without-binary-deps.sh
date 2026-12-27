#!/bin/bash
# Compiles the Companion, its share extension and its tests with `swiftc`, for a Mac on which Xcode
# cannot resolve the project's binary packages. Nothing is linked and no test runs.
#
#   packages/ios-gui/scripts/typecheck-without-binary-deps.sh
#
# Needs the sherpa-onnx checkout and iOS xcframework a failed resolve leaves in the Companion's
# DerivedData. Stops at `-emit-sil`, so the data-race and initialization diagnostics run too; the
# compiler reports those only for a target that type-checks.
set -euo pipefail

IOS="$(cd "$(dirname "$0")/.." && pwd)"
KIT="$IOS/../MokunGUIKit"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

SDK="$(xcrun --sdk iphonesimulator --show-sdk-path)"
PLATFORM="$(xcrun --sdk iphonesimulator --show-sdk-platform-path)"
# The project's settings: deployment target, SWIFT_VERSION and the Debug compilation condition.
FLAGS=(-sdk "$SDK" -target arm64-apple-ios26.0-simulator -D DEBUG -parse-as-library -wmo
  -continue-building-after-errors)

SHERPA=""
for packages in "$HOME"/Library/Developer/Xcode/DerivedData/MokunCompanion-*/SourcePackages; do
  if [ -f "$packages/checkouts/sherpa-onnx/swift-api-examples/SherpaOnnx.swift" ] &&
    [ -d "$packages/artifacts/sherpa-onnx/SherpaOnnxIOS/sherpa-onnx.xcframework" ]; then
    SHERPA="$packages"
  fi
done
[ -n "$SHERPA" ] || { echo "No sherpa-onnx checkout in DerivedData: open the Companion project in Xcode once." >&2; exit 2; }

if pgrep -x xcodebuild >/dev/null; then echo "Another xcodebuild is running; try again after it." >&2; exit 2; fi
kit_build=(xcodebuild -scheme MokunGUIKit -destination 'platform=iOS Simulator,name=iPhone 17 Pro Max')
(cd "$KIT" && "${kit_build[@]}" build >"$WORK/kit.log" 2>&1) || { tail -40 "$WORK/kit.log" >&2; exit 2; }
# Kit builds of other checkouts sit beside this one in DerivedData; each records its source folder.
PRODUCTS=""
for data in "$HOME"/Library/Developer/Xcode/DerivedData/MokunGUIKit-*; do
  if [ "$(plutil -extract WorkspacePath raw "$data/info.plist" 2>/dev/null)" = "$(cd "$KIT" && pwd -P)" ]; then
    PRODUCTS="$data/Build/Products/Debug-iphonesimulator"
  fi
done
[ -d "$PRODUCTS/MokunGUIKit.swiftmodule" ] || { echo "No MokunGUIKit module in DerivedData." >&2; exit 2; }

xcrun swiftc "${FLAGS[@]}" -swift-version 5 -module-name SherpaOnnx -D SWIFT_PACKAGE -emit-module -emit-module-path "$WORK/SherpaOnnx.swiftmodule" \
  -F "$SHERPA/artifacts/sherpa-onnx/SherpaOnnxIOS/sherpa-onnx.xcframework/ios-arm64_x86_64-simulator" \
  "$SHERPA/checkouts/sherpa-onnx/swift-api-examples/SherpaOnnx.swift"

COMMON=("${FLAGS[@]}" -swift-version 6 -I "$PRODUCTS" -I "$WORK"
  -F "$SHERPA/artifacts/sherpa-onnx/SherpaOnnxIOS/sherpa-onnx.xcframework/ios-arm64_x86_64-simulator")

total=0
check() { # <label> <source folder> <swiftc arguments...>
  local label="$1" folder="$2" status=0 errors
  shift 2
  find "$IOS/$folder" -name '*.swift' | sort | sed 's/.*/"&"/' >"$WORK/$label.files"
  xcrun swiftc "${COMMON[@]}" "$@" @"$WORK/$label.files" >"$WORK/$label.log" 2>&1 || status=$?
  errors="$(grep -E '(^|: )error:' "$WORK/$label.log" | sort -u || true)"
  local count=0
  [ -z "$errors" ] || count="$(printf '%s\n' "$errors" | wc -l | tr -d ' ')"
  # A compiler that fails without printing a diagnostic must not count as clean.
  if [ "$status" -ne 0 ] && [ "$count" -eq 0 ]; then tail -20 "$WORK/$label.log"; count=1; fi
  [ -z "$errors" ] || printf '%s\n' "$errors"
  echo "$label: $count error(s) in $(wc -l <"$WORK/$label.files" | tr -d ' ') files"
  total=$((total + count))
}

check app MokunCompanion -module-name MokunCompanion -emit-sil -o /dev/null
check share MokunShare -module-name MokunShare -application-extension -emit-sil -o /dev/null

if xcrun swiftc "${COMMON[@]}" -module-name MokunCompanion -enable-testing -emit-module \
  -emit-module-path "$WORK/MokunCompanion.swiftmodule" @"$WORK/app.files" >/dev/null 2>&1; then
  check tests MokunCompanionTests -module-name MokunCompanionTests -strict-concurrency=complete \
    -F "$PLATFORM/Developer/Library/Frameworks" -I "$PLATFORM/Developer/usr/lib" -emit-sil -o /dev/null
else
  echo "tests: not checked, the app module does not compile"
  total=$((total + 1))
fi

echo "total: $total error(s)"
[ "$total" -eq 0 ]
