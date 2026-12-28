#!/usr/bin/env bash
# bundle-runtime.sh
# Builds the Mokun runtime and copies it into the Swift app's resource bundle.
# Run this before building the Xcode project whenever the TypeScript source changes.
#
# Usage:
#   ./scripts/bundle-runtime.sh
#   ./scripts/bundle-runtime.sh --skip-install   # skip npm ci (faster, assumes deps exist)
#   ./scripts/bundle-runtime.sh --release        # a missing bundled part fails the run

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/packages/swift-gui/Mokun/Resources/runtime"
SKIP_INSTALL=false
RELEASE=false
# Handed to the stagers that are lenient without it.
STRICT_FLAG=""

for arg in "$@"; do
  case "$arg" in
    --skip-install) SKIP_INSTALL=true ;;
    --release)
      RELEASE=true
      STRICT_FLAG="--strict"
      ;;
  esac
done

source "$ROOT/scripts/lib/bundle-part.sh"

echo "▸ Mokun runtime bundler"
echo "  Root:  $ROOT"
echo "  Dest:  $DEST"
echo ""

# ── 1. Install dependencies ───────────────────────────────────────────────────
# NOT --silent: npm ci first DELETES node_modules, so an install that looks
# hung and gets Ctrl-C'd (or dies on a full disk) leaves the repo with a
# half-extracted node_modules and no .bin/ — every later `npm run build`
# then fails with "tsc: command not found". Show progress, then verify.
if [[ "$SKIP_INSTALL" == "false" ]]; then
  echo "▸ Installing dependencies (npm ci — do NOT interrupt; it rebuilds node_modules from scratch)..."
  cd "$ROOT"
  npm ci --no-audit --no-fund
fi

if [[ ! -e "$ROOT/node_modules/.bin/tsc" ]]; then
  echo "✗ node_modules is incomplete (missing .bin/tsc) — a previous npm ci was interrupted."
  echo "  Fix: check free disk space (df -h), then run:  rm -rf node_modules && npm ci"
  exit 1
fi

# ── 2. Build TypeScript ───────────────────────────────────────────────────────
echo "▸ Building runtime packages..."
cd "$ROOT"
# The runtime's type graph outgrows V8's default heap on a 7 GB build host
# (about 2 GB there); the root build script asks for the same 4 GB.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=4096"
# Build from nothing: `tsc -b` never deletes the output of a removed source, and
# each package keeps its tsbuildinfo inside dist (tsBuildInfoFile: dist/.tsbuildinfo),
# so removing dist removes both and tsc cannot call itself up to date without outputs.
# The non-tsc files in dist (the runtime's hash-anchors.dict and the mokun-help skill)
# are restored by the runtime build script; the whiteboard / design-preview bundles are
# generated .ts in src.
for PKG in core runtime codegraph host; do
  rm -rf "$ROOT/packages/$PKG/dist"
done
npm run build --workspace packages/core    2>/dev/null || npx tsc -p packages/core/tsconfig.json
npm run build --workspace packages/runtime 2>/dev/null || npx tsc -p packages/runtime/tsconfig.json
npm run build --workspace packages/codegraph
npm run build --workspace packages/host     2>/dev/null || npx tsc -p packages/host/tsconfig.json
echo "  Build complete."

# ── 3. Prepare destination ───────────────────────────────────────────────────
echo "▸ Preparing bundle directory..."
rm -rf "$DEST"
mkdir -p "$DEST"

# ── 4. Copy built CLI dist ───────────────────────────────────────────────────
echo "▸ Copying CLI dist..."
cp -r "$ROOT/packages/host/dist"         "$DEST/host-dist"
node "$ROOT/scripts/prune-dist-tests.mjs" "$DEST/host-dist"
cp    "$ROOT/packages/host/package.json" "$DEST/host-package.json"

# ── 5. Copy runtime dist ─────────────────────────────────────────────────────
echo "▸ Copying runtime dist..."
cp -r "$ROOT/packages/runtime/dist" "$DEST/runtime-dist"
node "$ROOT/scripts/prune-dist-tests.mjs" "$DEST/runtime-dist"
# A missing worker entry is not an error at run time: the runtime falls back to
# running that work on its main thread, which brings the event-loop stalls back.
for WORKER_ENTRY in \
  embeddings/embedding-worker.js \
  embeddings/reranker-worker.js \
  project-knowledge/project-knowledge-worker.js \
  project-knowledge/project-knowledge-checkpoint-worker.js; do
  if [ ! -f "$DEST/runtime-dist/$WORKER_ENTRY" ]; then
    echo "  ✗ runtime-dist/$WORKER_ENTRY missing — build the runtime (tsc -b) before bundling."
    exit 1
  fi
done

echo "▸ Copying tree-sitter WASM grammars..."
TS_WASM_SRC="$ROOT/node_modules/tree-sitter-wasms/out"
TS_RUNTIME="$ROOT/node_modules/web-tree-sitter/tree-sitter.wasm"
if [ -d "$TS_WASM_SRC" ]; then
  mkdir -p "$DEST/runtime-dist/symbols"
  cp "$TS_WASM_SRC"/*.wasm "$DEST/runtime-dist/symbols/" 2>/dev/null || true
  if [ -f "$TS_RUNTIME" ]; then
    cp "$TS_RUNTIME" "$DEST/runtime-dist/symbols/tree-sitter.wasm"
  fi
  echo "  tree-sitter WASM copied to runtime-dist/symbols/"
else
  echo "  ⚠ tree-sitter-wasms not found — symbol editing may require npm install at build time."
fi
# Shell permission checks parse every command with this grammar; without it each command asks.
if [ ! -f "$DEST/runtime-dist/symbols/tree-sitter-bash.wasm" ]; then
  echo "  ✗ tree-sitter-bash.wasm missing from runtime-dist/symbols — run npm install."
  exit 1
fi

# ── 6. Copy core dist ────────────────────────────────────────────────────────
echo "▸ Copying core dist..."
cp -r "$ROOT/packages/core/dist" "$DEST/core-dist" 2>/dev/null || true
node "$ROOT/scripts/prune-dist-tests.mjs" "$DEST/core-dist"

# The terminal client, one self-contained file beside host-dist. Not part of
# buildHash: a changed client leaves the runtime it talks to as it was.
echo "▸ Bundling the terminal client..."
node "$ROOT/apps/tui/build.mjs" --standalone "$DEST/tui-dist" --platform darwin --arch arm64 || {
  echo "✗ Bundling the terminal client failed"
  exit 1
}
install -m 755 "$ROOT/packages/swift-gui/launcher/mokun" "$(dirname "$DEST")/mokun"

# ── 6b. Bundle the on-device models (EmbeddingGemma 2, Qwen3 reranker, PP-OCRv5) ─
# One owner for every product that ships the runtime (the Tauri sidecar calls
# the same module): pinned repo/revision/dtype, exactly the pinned file set,
# hard fail on a digest mismatch. A failed download keeps the runtime's
# first-run-download fallback in a local build and fails a release.
echo "▸ Bundling on-device models (EmbeddingGemma 2, Qwen3 reranker, PP-OCRv5)..."
node "$ROOT/scripts/stage-model-assets.mjs" "$DEST" ${STRICT_FLAG:+"$STRICT_FLAG"} || {
  echo "  ✗ Model staging failed — refusing to ship an unverified model."
  exit 1
}

# ── 6c. Bundle the Design tab's content pack ─────────────────────────────────
# Authored skills + curated upstream templates/design systems, pinned in
# scripts/design-pack-pin.json (same module as the Tauri sidecar). A digest
# mismatch fails; a failed download fails a release, a local build goes without.
echo "▸ Bundling the design pack..."
node "$ROOT/scripts/stage-design-pack.mjs" "$DEST" ${STRICT_FLAG:+"$STRICT_FLAG"} || {
  echo "  ✗ Design pack staging failed — refusing to ship unverified content."
  exit 1
}

# ── 6d. Draw the design pack's catalog pictures once ─────────────────────────
# Template examples and pack-system specimens (all UI languages) are rasterized
# here instead of on every user's machine, into design-pack/previews/. Never
# fatal: without a browser the app draws them on first use. Needs the runtime
# build from step 5 (packages/runtime/dist).
echo "▸ Drawing the design pack's catalog pictures..."
node "$ROOT/scripts/stage-design-pack-previews.mjs" "$DEST" || \
  echo "  ⚠ Catalog pictures not drawn — the app draws them on first use."

# ── 7. Bundle production node_modules ────────────────────────────────────────
# We install only production deps into a staging area, then copy.
echo "▸ Bundling production node_modules (this may take a minute)..."
RESOURCES_DIR="$(dirname "$DEST")"
BUNDLED_NODE="$RESOURCES_DIR/node"
# The app ships the Node pinned in scripts/bundle-dep-pin.json (sha256-checked
# release archive), replaced on every run. It also runs the production install
# below, so native addons compile against exactly the Node that ships.
node "$ROOT/scripts/stage-node.mjs" "$BUNDLED_NODE" || {
  echo "  ✗ Node staging failed — refusing to ship an unverified Node."
  exit 1
}
echo "  Using bundled Node for production install: $("$BUNDLED_NODE" --version)"
export PATH="$RESOURCES_DIR:$PATH"
STAGE="$(mktemp -d)"
# A failed or interrupted run must not leave its ~1.3 GB staging tree behind.
trap 'rm -rf "$STAGE"' EXIT
cp "$ROOT/packages/host/package.json" "$STAGE/package.json"
VERSIONS_JSON="$STAGE/bundle-dep-versions.json"
node "$ROOT/scripts/resolve-bundle-deps.mjs" \
  "$ROOT" "$STAGE/package.json" "$ROOT/packages/runtime/package.json" "$VERSIONS_JSON"
# Also copy workspace packages so npm can link them
mkdir -p "$STAGE/packages"
cp -r "$ROOT/packages/core"    "$STAGE/packages/core"
cp -r "$ROOT/packages/runtime" "$STAGE/packages/runtime"
cp -r "$ROOT/packages/codegraph" "$STAGE/packages/codegraph"

# Prefer a committed staging lockfile when present; otherwise install with exact
# versions from the monorepo lock (no floating carets) and keep the generated lock.
BUNDLE_LOCK="$ROOT/scripts/bundle-package-lock.json"
if [[ -f "$BUNDLE_LOCK" ]]; then
  # npm ci accepts a lock that predates a new runtime dependency and installs
  # without it — fail before the install, not at pin verification after it.
  if ! node "$ROOT/scripts/release/check-bundle-freshness.mjs" --skip-audit --skip-release-freshness; then
    echo "  ✗ scripts/bundle-package-lock.json does not match the manifests."
    echo "    Fix: npm run bundle:update-deps -- --lock-only   (then commit the lock + pin)"
    rm -rf "$STAGE"
    exit 1
  fi
  cp "$BUNDLE_LOCK" "$STAGE/package-lock.json"
  cd "$STAGE"
  npm ci --omit=dev --install-links --no-audit --no-fund
else
  echo "  ⚠ scripts/bundle-package-lock.json missing — staging install uses floating transitive deps."
  echo "    Regenerate: npm run bundle:update-deps -- --lock-only"
  cd "$STAGE"
  npm install --omit=dev --install-links --no-audit --no-fund || npm install --production --install-links --no-audit --no-fund
fi
cp -r "$STAGE/node_modules" "$DEST/node_modules"
# --install-links copied the workspace packages (with their dist) as real folders.
node "$ROOT/scripts/prune-dist-tests.mjs" "$DEST"/node_modules/@mokun/*/dist
DEP_DIGESTS="$DEST/dependency-digests.json"
BUNDLE_PIN="$ROOT/scripts/bundle-dep-pin.json"
node "$ROOT/scripts/write-dependency-digests.mjs" "$DEST/node_modules" "$BUNDLE_PIN" "$DEP_DIGESTS"
rm -rf "$STAGE"
cd "$ROOT"

# ── 7a. Bundle the backend entry points in place (scripts/bundle-backend-js.mjs) ──
echo "▸ Bundling the backend JS..."
node "$ROOT/scripts/bundle-backend-js.mjs" "$DEST" || {
  echo "✗ Bundling the backend JS failed"
  exit 1
}

# ── 7b. Prune non-Apple-Silicon native binaries ───────────────────────────────
# The macOS app is arm64-only. Drop linux/win32 (and Intel mac) native payloads
# that optionalDependencies / multi-arch packages ship by default — onnxruntime
# alone was ~175 MB of dead weight.
echo "▸ Pruning non-Apple-Silicon native binaries..."
BEFORE_BYTES="$(du -sk "$DEST/node_modules" | awk '{print $1}')"
# Every non-darwin-arm64 payload that packages vendor per OS/arch directory
# (onnxruntime-node's bin/napi-v6/<os>/<arch>, node-pty's prebuilds/<os>-<arch>,
# clipboardy's fallbacks/<os>) — the owner the Tauri sidecar uses as well.
node --input-type=module -e '
  import { pruneForeignNativeBinaries } from "'"$ROOT"'/scripts/stage-backend-bundle.mjs";
  pruneForeignNativeBinaries(process.argv[1], "darwin", "arm64");
' "$DEST/node_modules"
# 1.30+ ships the runtime twice (libonnxruntime.1.dylib + a byte-identical
# libonnxruntime.1.<version>.dylib, ~43 MB); the binding links only
# @rpath/libonnxruntime.1.dylib.
ORT_DARWIN_DIR="$DEST/node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64"
if [[ -f "$ORT_DARWIN_DIR/libonnxruntime.1.dylib" ]]; then
  find "$ORT_DARWIN_DIR" -maxdepth 1 -name 'libonnxruntime.1.*.dylib' -delete
fi
# Platform optional packages npm may still hoist (esbuild/rollup/sharp/etc.)
find "$DEST/node_modules" -mindepth 1 -maxdepth 3 -type d \( \
  -name '*-linux-*' -o \
  -name '*-linux' -o \
  -name '*-win32-*' -o \
  -name '*-windows-*' -o \
  -name '*-darwin-x64' -o \
  -name '*-darwin-x86_64' -o \
  -name '*-darwin-universal' \
\) -print0 2>/dev/null | while IFS= read -r -d '' dir; do
  rm -rf "$dir"
done
AFTER_BYTES="$(du -sk "$DEST/node_modules" | awk '{print $1}')"
SAVED_MB=$(( (BEFORE_BYTES - AFTER_BYTES) / 1024 ))
echo "  Pruned ~${SAVED_MB} MB of non-arm64 native binaries."
# Sanity: keep the one platform we actually run
if [[ ! -d "$DEST/node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64" ]]; then
  missing_part "onnxruntime-node darwin/arm64 missing after prune — local embeddings will fail."
fi
# sherpa-onnx-node (speech) loads its per-platform optional package; the
# pruneForeignNativeBinaries call above kept sherpa-onnx-darwin-arm64 only.
node --input-type=module -e '
  import { assertSherpaNativePackage } from "'"$ROOT"'/scripts/stage-backend-bundle.mjs";
  assertSherpaNativePackage(process.argv[1], "darwin", "arm64");
' "$DEST/node_modules" || {
  echo "  ✗ sherpa-onnx-darwin-arm64 missing after prune — read-aloud and talk mode cannot run."
  exit 1
}

# ── 7b'. Record the startup files the shell reads ahead (RuntimeStartupWarm) ──
# On-access scanners (Defender for Mac) check each module on its first open;
# the app reads this list on every core while the runtime starts.
echo "▸ Recording the runtime's startup files..."
node "$ROOT/scripts/record-startup-files.mjs" "$DEST" "$BUNDLED_NODE" || {
  echo "✗ Recording the startup files failed"
  exit 1
}

# ── 7c. Install Playwright Chromium into app Resources ────────────────────────
# The npm package is optional; browsers are NOT part of npm. Ship Chromium next
# to the runtime so workspace_browser_verify does not force the model to install
# browsers into user projects. Runtime prefers PLAYWRIGHT_BROWSERS_PATH when set,
# else discovers Resources/ms-playwright beside the bundled node.
PW_PKG="$DEST/node_modules/playwright"
PW_BROWSERS="$(dirname "$DEST")/ms-playwright"
NODE_BIN="$(dirname "$DEST")/node"
if [[ -d "$PW_PKG" && -f "$PW_PKG/cli.js" ]]; then
  echo "▸ Installing Playwright Chromium into Resources/ms-playwright..."
  if [[ -x "$NODE_BIN" ]]; then
    PLAYWRIGHT_BROWSERS_PATH="$PW_BROWSERS" \
      "$NODE_BIN" "$PW_PKG/cli.js" install chromium \
      && echo "  Playwright Chromium installed." \
      || missing_part "playwright install failed — runtime will auto-install on first browser verify."
  else
    PLAYWRIGHT_BROWSERS_PATH="$PW_BROWSERS" \
      node "$PW_PKG/cli.js" install chromium \
      && echo "  Playwright Chromium installed (host node)." \
      || missing_part "playwright install failed — runtime will auto-install on first browser verify."
  fi
else
  missing_part "playwright package not staged — browser verify will soft-skip until available."
fi

# ── 8. Write wikipedia-mcp wrapper script ───────────────────────────────────
# Bundled MCP server (timjuenemann/wikipedia-mcp). StdioMcpClient puts
# MOKUN_RESOURCES on PATH, so seeding mcp.json with command "wikipedia-mcp"
# finds this shim inside the .app.
WIKIPEDIA_WRAPPER="$(dirname "$DEST")/wikipedia-mcp"
WIKIPEDIA_ENTRY="$DEST/node_modules/wikipedia-mcp/dist/index.js"
if [ -f "$WIKIPEDIA_ENTRY" ]; then
  echo "▸ Writing wikipedia-mcp wrapper..."
  cat > "$WIKIPEDIA_WRAPPER" <<'WRAPPER'
#!/bin/sh
# Mokun-bundled Wikipedia MCP — launches the npm package with the app Node.
RESOURCES_DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$RESOURCES_DIR/node" \
  "$RESOURCES_DIR/runtime/node_modules/wikipedia-mcp/dist/index.js" "$@"
WRAPPER
  chmod +x "$WIKIPEDIA_WRAPPER"
  echo "  wikipedia-mcp wrapper written."
else
  echo "  ✗ wikipedia-mcp dist/index.js not found in node_modules — bundled MCP entry required."
  exit 1
fi

# ── 8b. Write context7-mcp wrapper script ────────────────────────────────────
# Bundled Context7 MCP (@upstash/context7-mcp) — code-mode library docs.
CONTEXT7_WRAPPER="$(dirname "$DEST")/context7-mcp"
CONTEXT7_ENTRY="$DEST/node_modules/@upstash/context7-mcp/dist/index.js"
if [ -f "$CONTEXT7_ENTRY" ]; then
  echo "▸ Writing context7-mcp wrapper..."
  cat > "$CONTEXT7_WRAPPER" <<'WRAPPER'
#!/bin/sh
# Mokun-bundled Context7 MCP — launches the npm package with the app Node.
RESOURCES_DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$RESOURCES_DIR/node" \
  "$RESOURCES_DIR/runtime/node_modules/@upstash/context7-mcp/dist/index.js" "$@"
WRAPPER
  chmod +x "$CONTEXT7_WRAPPER"
  echo "  context7-mcp wrapper written."
else
  echo "  ✗ @upstash/context7-mcp dist/index.js not found in node_modules — bundled MCP entry required."
  exit 1
fi

# ── 10. Bundle native CLI tools (ripgrep, ast-grep, mokun-platform) ──
echo "▸ Bundling native CLI tools..."
# Fail closed: an app bundled without these tools ships silently degraded
# (workspace search, structural search, OCR / PDF edit helper).
if [[ ! -x "$ROOT/scripts/bundle-native-tools.sh" ]]; then
  echo "  ✗ scripts/bundle-native-tools.sh not found." >&2
  exit 1
fi
"$ROOT/scripts/bundle-native-tools.sh" || {
  echo "  ✗ Native tool bundling failed. Install the build prerequisites and re-run:" >&2
  echo "      brew install ripgrep ast-grep" >&2
  exit 1
}

# ── 10a. whisper.cpp (portable transcription tier: whisper-cli + pinned model) ─
echo "▸ Staging whisper.cpp..."
node "$ROOT/scripts/stage-whisper.mjs" --tools "$RESOURCES_DIR/tools/bin" --runtime "$DEST" \
  ${STRICT_FLAG:+"$STRICT_FLAG"} || \
  missing_part "whisper.cpp not staged — transcription uses the platform helper only."

# ── 10a''. llama.cpp (the engine for local chat models) ───────────────────────
echo "▸ Staging llama.cpp..."
node "$ROOT/scripts/stage-llama-cpp.mjs" --dest "$RESOURCES_DIR/llama-cpp" --strict || {
  echo "  ✗ llama.cpp staging failed (digest mismatch, download error or a server that does not start)."
  exit 1
}

# ── 10a'. Speech models (Supertonic 3, Kokoro zh, Silero VAD → runtime/models/speech) ─
# No platform fallback exists for speech output, so a failed staging fails the bundle.
echo "▸ Staging speech models..."
node "$ROOT/scripts/stage-speech-models.mjs" --runtime "$DEST" --strict || {
  echo "  ✗ Speech model staging failed (digest mismatch or download error)."
  exit 1
}

# ── 10b. donsetch is NOT bundled (AGPL binary, downloaded on first use) ───────
# The runtime fetches the pinned upstream release itself; only the pin ships, as
# data. A leftover binary from an earlier staging run must not slip into the app.
echo "▸ Staging the donsetch pin (binary is downloaded at runtime)..."
cp "$ROOT/scripts/donsetch-pin.json" "$DEST/donsetch-pin.json"
rm -f "$RESOURCES_DIR/tools/bin/donsetch" "$RESOURCES_DIR/tools/bin/donsetch-LICENSE"

# ── 10b. Bundle the run_analysis python runtime (pinned CPython + data wheels) ─
# Self-contained interpreter for the chat analysis sandbox — one owner shared
# with the Tauri sidecar: scripts/stage-python-runtime.mjs + the per-target pins
# in scripts/python-runtime-pin.json / python-packages-pin.json.
echo "▸ Bundling python analysis runtime..."
node "$ROOT/scripts/stage-python-runtime.mjs" --dest "$(dirname "$DEST")/python" || {
  missing_part "Python runtime bundling failed — run_analysis falls back to JavaScript worker."
}

# ── 11. Bundle offline markdown preview assets (Mermaid + KaTeX) ─────────────
echo "▸ Bundling web preview assets..."
if [[ -x "$ROOT/scripts/bundle-web-preview-assets.sh" ]]; then
  "$ROOT/scripts/bundle-web-preview-assets.sh" || {
    missing_part "Web preview asset bundling failed — Mermaid/math previews need npm."
  }
else
  missing_part "bundle-web-preview-assets.sh not found — skipping."
fi
# The asset script exits 0 when npm fails, so look for what it should have left.
WEB_PREVIEW="$RESOURCES_DIR/web-preview"
KATEX_FONTS=()
for font in $(grep -o 'fonts/[A-Za-z0-9_-]*\.woff2' "$WEB_PREVIEW/katex/katex.min.css" 2>/dev/null); do
  KATEX_FONTS+=("$WEB_PREVIEW/katex/$font")
done
require_part_files "Web preview assets" \
  "$WEB_PREVIEW/mermaid/mermaid.min.js" \
  "$WEB_PREVIEW/katex/katex.min.js" \
  "$WEB_PREVIEW/katex/katex.min.css" \
  "$WEB_PREVIEW/katex/contrib/auto-render.min.js" \
  ${KATEX_FONTS[@]+"${KATEX_FONTS[@]}"}

# ── 12. Write entry-point manifest — the seal, so it comes last ──────────────
# Step 3 removed the old one: a run that dies anywhere above leaves a runtime
# folder without manifest.json, which the Xcode "Verify Runtime Bundle" phase
# refuses to ship and sync-to-xcode.sh refuses to refresh.
# The Swift RuntimeManager reads `entry` to find bin.js; `buildHash` is the
# content fingerprint of the bundled JS. The runtime reports it on stdout and
# /health, so an app talking to a stale bundled dist can be detected instead of
# failing later as opaque decode errors (Harness 2.0 §7.3/§7.7).
BUILD_HASH="$(
  find "$DEST/host-dist" "$DEST/runtime-dist" "$DEST/core-dist" -type f -name '*.js' -print0 2>/dev/null \
    | LC_ALL=C sort -z \
    | xargs -0 shasum -a 256 2>/dev/null \
    | shasum -a 256 \
    | cut -c1-16
)"
[ -z "$BUILD_HASH" ] && BUILD_HASH="unknown"
cp "$ROOT/LICENSE" "$ROOT/THIRD_PARTY_NOTICES" "$ROOT/sbom.cdx.json" "$DEST/"
DEP_DIGEST_REL="dependency-digests.json"
EMBED_DIGEST_REL="embedding-model-digests.json"
RERANK_DIGEST_REL="reranker-model-digests.json"
cat > "$DEST/manifest.json" <<EOF
{
  "version": "$(node -e "process.stdout.write(require('./package.json').version)"  2>/dev/null || echo "0.0.0")",
  "entry": "host-dist/bin.js",
  "buildHash": "$BUILD_HASH",
  "builtAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "dependencyDigests": "$DEP_DIGEST_REL",
  "dependencyPin": "$DEP_DIGEST_REL",
  "embeddingModelDigests": "$EMBED_DIGEST_REL",
  "rerankerModelDigests": "$RERANK_DIGEST_REL",
  "nodeVersion": "$("$BUNDLED_NODE" --version)"
}
EOF
echo "  manifest buildHash=$BUILD_HASH"

echo ""
echo "✓ Runtime bundled successfully to:"
echo "  $DEST"
echo ""

