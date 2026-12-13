#!/usr/bin/env bash
# copy-macos-binary.sh
# Copy a macOS binary and its Homebrew-linked dylibs into a self-contained
# tools bundle with @executable_path/../lib references (required for signed GUI
# apps where DYLD_LIBRARY_PATH is ignored).
#
# Usage:
#   copy-macos-binary.sh <source-binary> <dest-bin-dir> <dest-lib-dir>

set -euo pipefail

SRC_BIN="${1:?source binary required}"
DEST_BIN_DIR="${2:?dest bin dir required}"
DEST_LIB_DIR="${3:?dest lib dir required}"

if [[ ! -f "$SRC_BIN" ]]; then
  echo "  ✗ source binary not found: $SRC_BIN" >&2
  exit 1
fi

mkdir -p "$DEST_BIN_DIR" "$DEST_LIB_DIR"

NAME="$(basename "$SRC_BIN")"
DEST_BIN="$DEST_BIN_DIR/$NAME"
COPIED_LIST="$(mktemp)"

cleanup() {
  rm -f "$COPIED_LIST"
}
trap cleanup EXIT

cp -f "$SRC_BIN" "$DEST_BIN"
chmod +x "$DEST_BIN"

_rpath_paths() {
  otool -l "$1" | awk '/cmd LC_RPATH/{found=1; next} found && /path /{gsub(/^ +path /,""); gsub(/ \(offset.*\)/,""); print; found=0}'
}

while IFS= read -r rpath; do
  [[ -z "$rpath" ]] && continue
  install_name_tool -delete_rpath "$rpath" "$DEST_BIN" 2>/dev/null || true
done < <(_rpath_paths "$DEST_BIN")

install_name_tool -add_rpath "@executable_path/../lib" "$DEST_BIN" 2>/dev/null || true

lib_already_copied() {
  local base="$1"
  grep -Fxq "$base" "$COPIED_LIST" 2>/dev/null
}

mark_lib_copied() {
  echo "$1" >> "$COPIED_LIST"
}

resolve_rpath_lib() {
  local bin="$1"
  local ref="$2"
  local libname="${ref#@rpath/}"
  local candidate=""

  try_rpaths() {
    local base_bin="$1"
    local rpath
    while IFS= read -r rpath; do
      [[ -z "$rpath" ]] && continue
      local base
      base="$(dirname "$base_bin")"
      local expanded="${rpath//@loader_path/$base}"
      expanded="${expanded//@executable_path/$base}"
      local dir
      dir="$(cd "$expanded" 2>/dev/null && pwd || true)"
      [[ -z "$dir" ]] && continue
      local try="$dir/$libname"
      if [[ -f "$try" ]]; then
        candidate="$try"
        return 0
      fi
    done < <(_rpath_paths "$base_bin")
    return 1
  }

  try_rpaths "$bin" && printf '%s' "$candidate" && return 0
  if [[ "$bin" != "$SRC_BIN" ]]; then
    try_rpaths "$SRC_BIN" && printf '%s' "$candidate" && return 0
  fi

  # Fallback: common Homebrew lib directories (used while bundling on the build machine).
  local search
  for search in /opt/homebrew/lib /usr/local/lib; do
    if [[ -f "$search/$libname" ]]; then
      printf '%s' "$search/$libname"
      return 0
    fi
  done

  return 1
}

bundle_deps() {
  local target="$1"
  local lib resolved base dest

  while IFS= read -r lib; do
    [[ -z "$lib" ]] && continue
    case "$lib" in
      /usr/lib/*|/System/*) continue ;;
      @executable_path/*) continue ;;
    esac

    resolved="$lib"
    if [[ "$lib" == @rpath/* ]]; then
      resolved="$(resolve_rpath_lib "$target" "$lib" || true)"
      [[ -z "$resolved" || ! -f "$resolved" ]] && continue
    fi

    if [[ "$resolved" != /opt/homebrew/* && "$resolved" != /usr/local/* ]]; then
      continue
    fi

    base="$(basename "$resolved")"
    dest="$DEST_LIB_DIR/$base"

    if ! lib_already_copied "$base"; then
      cp -f "$resolved" "$dest"
      chmod 644 "$dest"
      install_name_tool -id "@executable_path/../lib/$base" "$dest" 2>/dev/null || true
      mark_lib_copied "$base"
      bundle_deps "$dest"
    fi

    install_name_tool -change "$lib" "@executable_path/../lib/$base" "$target" 2>/dev/null || true
  done < <(otool -L "$target" | tail -n +2 | sed 's/^[[:space:]]*//' | cut -d' ' -f1)
}

bundle_deps "$DEST_BIN"

# Re-sign after install_name_tool mutations — macOS kills unsigned modified binaries.
if command -v codesign >/dev/null 2>&1; then
  for lib in "$DEST_LIB_DIR"/*.dylib; do
    [[ -f "$lib" ]] || continue
    codesign -s - --force "$lib" 2>/dev/null || true
  done
  codesign -s - --force "$DEST_BIN" 2>/dev/null || true
fi

echo "  ✓ bundled $NAME"
