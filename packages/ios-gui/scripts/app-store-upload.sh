#!/bin/bash
# Archives the iPhone app and uploads the build to App Store Connect (it does not submit it
# for review). The archive lives in a temporary folder and is deleted afterwards.
#
#   packages/ios-gui/scripts/app-store-upload.sh            archive, check, upload
#   packages/ios-gui/scripts/app-store-upload.sh --dry-run  archive and check only
#
# Needs Xcode signed in to the team's Apple account and the app record in App Store Connect.
set -euo pipefail

# Xcode's export copies with Apple's rsync; a Homebrew rsync ahead of it ends in "Copy failed".
NODE="$(command -v node)"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin

IOS="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$IOS/../.." && pwd)"
TEAM=R27F5N28FB
BUILD="$("$NODE" "$ROOT/scripts/release/build-number.mjs")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ARCHIVE="$WORK/MokunCompanion.xcarchive"

run() { # <label> <log> <command…>: quiet on success, the errors on failure
  local label="$1" log="$WORK/$2"
  shift 2
  echo "▸ $label"
  if ! "$@" >"$log" 2>&1; then
    grep -E "error:|FAILED" "$log" | sort -u >&2 || tail -20 "$log" >&2
    return 1
  fi
}

run "Archive build $BUILD" archive.log xcodebuild \
  -project "$IOS/MokunCompanion.xcodeproj" -scheme MokunCompanion -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" -allowProvisioningUpdates \
  CURRENT_PROJECT_VERSION="$BUILD" archive

# Xcode embeds a static framework as a stub built for the app's deployment target but keeps the
# vendor's MinimumOSVersion; App Store Connect refuses the mismatch. The export signs it anew.
APP="$ARCHIVE/Products/Applications/MokunCompanion.app"
for framework in "$APP"/Frameworks/*.framework; do
  name="$(basename "$framework" .framework)"
  binary_min="$(xcrun vtool -show-build "$framework/$name" | awk '/minos/ { print $2; exit }')"
  plist_min="$(/usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$framework/Info.plist")"
  if [[ "$binary_min" != "$plist_min" ]]; then
    echo "  $name: MinimumOSVersion $plist_min → $binary_min"
    /usr/libexec/PlistBuddy -c "Set :MinimumOSVersion $binary_min" "$framework/Info.plist"
  fi
done
echo "  $(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$APP/Info.plist")" \
  "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist") ($BUILD)"

if [[ "${1:-}" == "--dry-run" ]]; then
  echo "Dry run: not uploaded."
  exit 0
fi

OPTIONS="$WORK/ExportOptions.plist"
plutil -create xml1 "$OPTIONS"
plutil -insert method -string app-store-connect "$OPTIONS"
plutil -insert destination -string upload "$OPTIONS"
plutil -insert teamID -string "$TEAM" "$OPTIONS"
plutil -insert signingStyle -string automatic "$OPTIONS"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$OPTIONS"
run "Upload to App Store Connect" upload.log xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" -exportOptionsPlist "$OPTIONS" -exportPath "$WORK/export" \
  -allowProvisioningUpdates
echo "Uploaded. App Store Connect shows the build after processing (a few minutes to an hour)."
