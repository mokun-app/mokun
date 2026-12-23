# Sourced by bundle-runtime.sh. RELEASE=true (--release) is a build that will be
# signed and shipped: every bundled part must be there. A local build goes on
# without the part and the runtime makes do.

missing_part() {
  if [[ "${RELEASE:-false}" == "true" ]]; then
    echo "  ✗ $1 — a release build needs it." >&2
    exit 1
  fi
  echo "  ⚠ $1"
}

# require_part_files <what> <file>...
require_part_files() {
  local what="$1" file
  shift
  for file in "$@"; do
    [[ -s "$file" ]] || missing_part "$what: $file is missing"
  done
}
