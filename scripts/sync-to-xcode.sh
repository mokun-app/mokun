#!/usr/bin/env bash
# sync-to-xcode.sh
# Builds the TypeScript packages and syncs the dist files into the Swift app's
# resource bundle. Run this before every Xcode build when you've changed any
# TypeScript source.
#
# Usage:
#   ./scripts/sync-to-xcode.sh
#
# This is the fast path — it skips npm install and node_modules bundling.
# If you're doing a fresh checkout or changed package.json dependencies, run
# the full bundler instead:
#   ./scripts/bundle-runtime.sh --skip-install

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/packages/swift-gui/Mokun/Resources/runtime"

echo "▸ Mokun → Xcode sync"
echo ""

# The manifest seals a finished bundle-runtime.sh run; without it the bundle is
# half-staged (node_modules, Node, tools) and fresh dists would not make it run.
if [[ ! -f "$DEST/manifest.json" ]]; then
  echo "✗ $DEST has no manifest.json — the last bundle-runtime.sh run did not finish."
  echo "  Fix: check free disk space (df -h), then run:  ./scripts/bundle-runtime.sh --skip-install"
  exit 1
fi

# ── 1. Build TypeScript ───────────────────────────────────────────────────────
echo "▸ Building packages..."
cd "$ROOT"
npm run build --workspace packages/core    2>&1 | grep -v "^$" || true
npm run build --workspace packages/runtime 2>&1 | grep -v "^$" || true
npm run build --workspace packages/host     2>&1 | grep -v "^$" || true
echo "  ✓ Build complete"

# ── 2. Sync dist files ────────────────────────────────────────────────────────
echo "▸ Syncing dist files to Xcode bundle..."

# runtime-dist: the @mokun/runtime compiled output, read for assets (the
# tree-sitter grammars bundle-runtime.sh copied in stay)
rsync -a --delete --exclude 'symbols/*.wasm' \
  "$ROOT/packages/runtime/dist/" \
  "$DEST/runtime-dist/"

# host-dist: the @mokun/host compiled output (gui-server.js, bin.js, etc.)
rsync -a --delete \
  "$ROOT/packages/host/dist/" \
  "$DEST/host-dist/"

# core-dist: the @mokun/core compiled output
rsync -a --delete \
  "$ROOT/packages/core/dist/" \
  "$DEST/core-dist/"

# The code that runs: host-dist imports the installed @mokun packages, not runtime-dist.
for pkg in runtime core; do
  rsync -a --delete "$ROOT/packages/$pkg/dist/" "$DEST/node_modules/@mokun/$pkg/dist/"
  cp "$ROOT/packages/$pkg/package.json" "$DEST/node_modules/@mokun/$pkg/package.json"
done

# Same exclusions as the full bundler (tests compile into dist; the app ships none).
node "$ROOT/scripts/prune-dist-tests.mjs" "$DEST/runtime-dist" "$DEST/host-dist" "$DEST/core-dist" \
  "$DEST/node_modules/@mokun/runtime/dist" "$DEST/node_modules/@mokun/core/dist"

# Same entry-point bundles as the full bundler.
node "$ROOT/scripts/bundle-backend-js.mjs" "$DEST"

# The terminal client, as bundle-runtime.sh stages it.
node "$ROOT/apps/tui/build.mjs" --standalone "$DEST/tui-dist" --platform darwin --arch arm64
install -m 755 "$ROOT/packages/swift-gui/launcher/mokun" "$(dirname "$DEST")/mokun"

echo "  ✓ Sync complete"

# ── 3. Refresh the entry-point manifest ───────────────────────────────────────
# Keep buildHash in step with the freshly synced JS so the runtime's stdout &
# /health report identify this build (same fingerprint as bundle-runtime.sh).
echo "▸ Refreshing manifest..."
BUILD_HASH="$(
  find "$DEST/host-dist" "$DEST/runtime-dist" "$DEST/core-dist" -type f -name '*.js' -print0 2>/dev/null \
    | LC_ALL=C sort -z \
    | xargs -0 shasum -a 256 2>/dev/null \
    | shasum -a 256 \
    | cut -c1-16
)"
[ -z "$BUILD_HASH" ] && BUILD_HASH="unknown"
cat > "$DEST/manifest.json" <<EOF
{
  "version": "$(node -e "process.stdout.write(require('./package.json').version)" 2>/dev/null || echo "0.0.0")",
  "entry": "host-dist/bin.js",
  "buildHash": "$BUILD_HASH",
  "builtAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
}
EOF
echo "  manifest buildHash=$BUILD_HASH"
echo ""
echo "✓ Ready — you can now build in Xcode."
