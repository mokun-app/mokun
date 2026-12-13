/** Temp dirs and the per-workspace socket dir of a sandboxed shell. */

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { canonicalizeSandboxPath } from "./sandbox-canonical-path.js";

/** Temp dirs shell tools and package managers write to. */
export function resolveSandboxTempPaths(): string[] {
  const tmp = canonicalizeSandboxPath(os.tmpdir());
  // `/var/tmp` is a system temp dir like `/tmp`: Tcl's `exec` and others put scratch files there.
  return [tmp, "/private/tmp", "/private/var/tmp", "/private/var/folders", "/var/folders"].filter(
    (value, index, list) => list.indexOf(value) === index
  );
}

// sun_path holds 104 bytes on macOS; this leaves a tool room for its pipe name.
// @provenance external
const SOCKET_DIR_MAX_LENGTH = 72;

/**
 * The one directory a sandboxed shell may bind or connect unix sockets in
 * (`buildUnixSocketRules`): per workspace, so the commands of one project
 * share a dev tool's IPC pipe while tmux, Postgres, podman or an editor
 * socket elsewhere under the temp dirs stay out of reach. The shell gets it as
 * `TMPDIR`, the one place dev tools put their pipes.
 */
export function sandboxSocketDirFor(workspaceRoot: string, tmpDir = os.tmpdir()): string {
  const id = createHash("sha256")
    .update(canonicalizeSandboxPath(workspaceRoot))
    .digest("hex")
    .slice(0, 10);
  const name = `cdq-${id}`;
  const preferred = path.join(canonicalizeSandboxPath(tmpDir), name);
  // sun_path holds 104 bytes on macOS; a deep TMPDIR would leave a tool no room
  // for its pipe name, so fall back to the short system root.
  return preferred.length <= SOCKET_DIR_MAX_LENGTH
    ? preferred
    : path.join(canonicalizeSandboxPath("/private/tmp"), name);
}

/**
 * `dir` (canonical, the form Seatbelt matches) spelled the way the system names
 * its temp roots: macOS's own TMPDIR is `/var/folders/…`, and Foundation drops
 * `/private` when it resolves symlinks, so a program that compares a temp path
 * with its resolved form (swift-format's ignore files) sees two folders when
 * TMPDIR says `/private/var/…`. A path outside those roots stays as it is.
 */
export function systemSpelledTempPath(dir: string, tmpDir = os.tmpdir()): string {
  for (const spelled of [path.resolve(tmpDir), "/tmp"]) {
    const canonical = canonicalizeSandboxPath(spelled);
    if (canonical === spelled) continue;
    if (dir === canonical || dir.startsWith(`${canonical}${path.sep}`)) {
      return spelled + dir.slice(canonical.length);
    }
  }
  return dir;
}

const tempOwnerScope = new AsyncLocalStorage<string>();

/**
 * Run `fn` with every sandboxed spawn beneath it using `workspaceRoot`'s socket
 * dir, whatever folder it runs in. A tree that mirrors the workspace (the
 * pre-run baseline) must see the same TMPDIR state, or a test that caches in
 * its temp dir passes there and fails in the workspace, and a failure the
 * project already had reads as the run's own.
 */
export function withSandboxTempOf<T>(workspaceRoot: string, fn: () => T): T {
  return tempOwnerScope.run(workspaceRoot, fn);
}

/**
 * Create the socket dir private to this user, or null when the path is not
 * ours (a symlink or another user's directory under a shared temp root) — the
 * caller then grants no unix-socket rule at all.
 */
export function ensureSandboxSocketDir(workspaceRoot: string, tmpDir?: string): string | null {
  const dir = sandboxSocketDirFor(tempOwnerScope.getStore() ?? workspaceRoot, tmpDir);
  try {
    try {
      mkdirSync(dir, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const stat = lstatSync(dir);
    const uid = process.getuid?.();
    if (!stat.isDirectory() || (uid !== undefined && stat.uid !== uid)) return null;
    return dir;
  } catch (error) {
    noteSuppressedError("cache-paths.ensureSandboxSocketDir", error, "best-effort");
    return null;
  }
}
