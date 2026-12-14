#!/usr/bin/env bash
# sign-mac-app.sh
# Signs a built Mokun.app inside-out so Apple's notary service accepts it:
# every Mach-O file (found by magic bytes, never by extension) and every nested
# bundle gets the hardened runtime and a secure timestamp, then the app itself.
#
# Usage:
#   ./scripts/sign-mac-app.sh [--dry-run] <path/to/Mokun.app> "<identity>"
#
# identity   "Developer ID Application: Name (TEAMID)", or "-" for ad-hoc.
#            "-" and "Apple Development: …" are signed without --timestamp
#            (the timestamp server only serves Developer ID).
# --dry-run  list what would be signed, run nothing.
# Env:
#   MOKUN_SIGN_KEYCHAIN   keychain holding the identity (CI's temporary one);
#                         unset: the default search list. The first local run may
#                         ask for access to the login keychain: choose Always Allow.
#
# Entitlements: the app keeps packages/swift-gui/Mokun/Mokun.entitlements.
# Executables and helper bundles under Contents/Resources (node, python,
# Chromium, the tools) get RuntimeBinaries.entitlements (JIT, writable
# executable memory, library validation off: see that file for why). Frameworks
# (Sparkle) get none.
#
# Depth decides the order: a path with more components is signed before its
# parent, so every seal covers an already signed inside.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_ENTITLEMENTS="$ROOT/packages/swift-gui/Mokun/Mokun.entitlements"
RUNTIME_ENTITLEMENTS="$ROOT/packages/swift-gui/Mokun/RuntimeBinaries.entitlements"

die() {
  echo "✗ $*" >&2
  exit 1
}

DRY_RUN=0
ARGS=()
for arg in "$@"; do
  if [[ "$arg" == "--dry-run" ]]; then DRY_RUN=1; else ARGS+=("$arg"); fi
done
[[ ${#ARGS[@]} -eq 2 ]] || die "usage: sign-mac-app.sh [--dry-run] <Mokun.app> <identity>"
APP="${ARGS[0]%/}"
IDENTITY="${ARGS[1]}"
[[ -d "$APP/Contents" ]] || die "$APP is not an app bundle"
[[ -f "$APP_ENTITLEMENTS" && -f "$RUNTIME_ENTITLEMENTS" ]] || die "entitlements missing under packages/swift-gui/Mokun"

FLAGS=(--force --options runtime)
case "$IDENTITY" in
  "-" | "Apple Development"*) ;;
  *) FLAGS+=(--timestamp) ;;
esac
if [[ -n "${MOKUN_SIGN_KEYCHAIN:-}" ]]; then FLAGS+=(--keychain "$MOKUN_SIGN_KEYCHAIN"); fi

# Mach-O (thin, either endianness) or a fat header whose arch count is small
# (a Java class file shares 0xcafebabe).
is_macho() {
  local head
  head="$(od -An -tx1 -N8 "$1" 2>/dev/null | tr -d ' \n')"
  case "${head:0:8}" in
    feedface | feedfacf | cefaedfe | cffaedfe) return 0 ;;
    cafebabe | bebafeca)
      local count
      if [[ "${head:0:8}" == cafebabe ]]; then count=$((16#${head:8:8})); else count=$((16#${head:14:2}${head:12:2}${head:10:2}${head:8:2})); fi
      [[ $count -ge 1 && $count -le 8 ]]
      return
      ;;
  esac
  return 1
}

sign() {
  local path="$1" entitlements="${2:-}"
  local cmd=(codesign "${FLAGS[@]}")
  if [[ -n "$entitlements" ]]; then cmd+=(--entitlements "$entitlements"); fi
  cmd+=(--sign "$IDENTITY" "$path")
  if ((DRY_RUN)); then
    echo "sign${entitlements:+ (entitled)}: ${path#"$APP"/}"
  else
    "${cmd[@]}"
  fi
}

echo "▸ Looking for code in $APP"
LIST="$(mktemp)"
trap 'rm -f "$LIST"' EXIT

# Nested bundles first, then regular files that are Mach-O.
find "$APP/Contents" -type d \( -name "*.app" -o -name "*.framework" -o -name "*.xpc" -o -name "*.appex" \) -print0 |
  while IFS= read -r -d '' dir; do
    printf '%s\t%s\t%s\n' "$(awk -F/ '{print NF}' <<<"$dir")" bundle "$dir"
  done >>"$LIST"
find "$APP/Contents" -type f -size +4c -print0 |
  while IFS= read -r -d '' file; do
    if is_macho "$file"; then
      kind=lib
      if [[ -x "$file" && "$file" != *.dylib && "$file" != *.so && "$file" != *.node ]]; then kind=exec; fi
      printf '%s\t%s\t%s\n' "$(awk -F/ '{print NF}' <<<"$file")" "$kind" "$file"
    fi
  done >>"$LIST"

COUNT=0
while IFS=$'\t' read -r _ kind path; do
  entitlements=""
  case "$path" in
    "$APP"/Contents/Resources/*) [[ "$kind" == exec || "$kind" == bundle ]] && entitlements="$RUNTIME_ENTITLEMENTS" ;;
  esac
  sign "$path" "$entitlements"
  COUNT=$((COUNT + 1))
done < <(sort -t$'\t' -k1,1nr -k3,3 "$LIST")
echo "▸ $COUNT nested items"

echo "▸ Signing the app"
sign "$APP" "$APP_ENTITLEMENTS"
((DRY_RUN)) && exit 0

codesign --verify --deep --strict --verbose=2 "$APP"
codesign -d -r- "$APP" 2>&1 | sed -n 's/^#* *designated => /designated requirement: /p'
echo "✓ $APP"
