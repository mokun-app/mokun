#!/usr/bin/env bash
# Build the Linux .deb inside Docker — the same pipeline as
# `.github/workflows/tauri-gui-release.yml` (npm ci → sidecar stage → verify
# → `tauri build --bundles deb`), run in a container of the target arch:
# arm64 natively on Apple Silicon, amd64 under Docker Desktop's x86_64
# emulation (slow — the first Rust build takes well over an hour).
#
# The repo is bind-mounted at /work; container-local state lives in named
# volumes per arch (node_modules, cargo home, rust build dir) so the host
# tree is never touched and native modules of one arch never leak into the
# other. The staged sidecar resources get a volume too: the macOS host
# filesystem is case-insensitive, and the Python runtime's terminfo tree
# (a/ beside A/ …) collapses on a bind mount until cargo cannot list it.
# The .deb is copied to apps/tauri-gui/scripts/docker/artifacts/.
# Run it from a real checkout: the container cannot resolve a git worktree's .git file.
#
# Usage: apps/tauri-gui/scripts/docker/build-deb-docker.sh [--arch arm64|amd64] [--no-cache-image]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
ART_DIR="$SCRIPT_DIR/artifacts"

ARCH="arm64"
build_image_args=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch) ARCH="${2:?--arch needs arm64 or amd64}"; shift 2 ;;
    --no-cache-image) build_image_args="--no-cache"; shift ;;
    *) echo "[deb-docker] unknown argument: $1" >&2; exit 2 ;;
  esac
done

case "$ARCH" in
  arm64) TARGET="aarch64-unknown-linux-gnu"; VOL_PREFIX="mokun-deb" ;;
  amd64) TARGET="x86_64-unknown-linux-gnu"; VOL_PREFIX="mokun-deb-amd64" ;;
  *) echo "[deb-docker] unsupported arch: $ARCH (arm64|amd64)" >&2; exit 2 ;;
esac
PLATFORM="linux/$ARCH"
IMAGE="mokun-builder-$ARCH"

VOL() { echo "$VOL_PREFIX-$1"; }

echo "[deb-docker] building builder image ($PLATFORM)…"
docker build --platform "$PLATFORM" $build_image_args \
  -f "$SCRIPT_DIR/Dockerfile.linux" \
  -t "$IMAGE" \
  "$SCRIPT_DIR" >/dev/null

# Only the Dockerfile is needed as context; the pipeline bind-mounts the repo.

echo "[deb-docker] running build pipeline (first Rust build takes a while)…"
mkdir -p "$ART_DIR"
docker run --rm --platform "$PLATFORM" \
  -e MOKUN_TARGET="$TARGET" \
  -v "$REPO_ROOT":/work \
  -v "$(VOL root-node-modules)":/work/node_modules \
  -v "$(VOL cli-node-modules)":/work/packages/host/node_modules \
  -v "$(VOL runtime-node-modules)":/work/packages/runtime/node_modules \
  -v "$(VOL core-node-modules)":/work/packages/core/node_modules \
  -v "$(VOL codegraph-node-modules)":/work/packages/codegraph/node_modules \
  -v "$(VOL gui-node-modules)":/work/apps/tauri-gui/node_modules \
  -v "$(VOL tauri-target)":/work/apps/tauri-gui/src-tauri/target \
  -v "$(VOL tauri-resources)":/work/apps/tauri-gui/src-tauri/resources \
  -v "$(VOL cargo-registry)":/usr/local/cargo \
  -v "$ART_DIR":/out \
  "$IMAGE" bash -ceu '
    git config --global --add safe.directory /work
    cd /work

    echo "[pipeline] npm ci (workspaces)…"
    npm ci --no-audit --no-fund

    echo "[pipeline] stage backend sidecar (release, $MOKUN_TARGET)…"
    node apps/tauri-gui/scripts/prepare-backend-sidecar.mjs --release

    echo "[pipeline] verify sidecar manifest…"
    node apps/tauri-gui/scripts/verify-sidecar-manifest.mjs

    echo "[pipeline] tauri build (deb bundle)…"
    NO_STRIP=true npm --prefix apps/tauri-gui run native:build:release -- --bundles deb

    echo "[pipeline] copying artifacts…"
    find /work/apps/tauri-gui/src-tauri/target/release/bundle -type f \
      -name "*.deb" -exec cp {} /out/ \;
    ls -la /out
  '

echo "[deb-docker] done — artifacts in $ART_DIR"
