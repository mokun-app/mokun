/**
 * Private git plumbing for shell ghost snapshots (`shell-ghost-snapshot.ts`).
 *
 * The snapshot store is a PRIVATE git dir in the project state folder
 * (`<project state dir>/ghost/git`) whose work tree is the user's checkout —
 * or the workspace root itself outside git. The user's index, HEAD, refs,
 * stash and hooks are never touched: every command runs with GIT_DIR /
 * GIT_INDEX_FILE pointing at private files, and a user repository is only
 * READ (rev-parse, check-ignore, config, its objects through `alternates`).
 *
 * Inside a user repository the private stat-cache index is seeded once from
 * the user's index, so the first snapshot hashes only what is dirty — but
 * only when the index ids equal the working-tree bytes (no clean/smudge
 * filter, ident, encoding or CRLF conversion); otherwise the cache fills
 * incrementally from raw bytes. Content conversion is disabled for every
 * private command (`info/attributes`), so a pre-image is always the exact
 * bytes that were on disk.
 */

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync
} from "node:fs";
import path from "node:path";

import { WATCH_NOISE_DIRECTORY_NAMES } from "../workspace/watch-noise-path.js";
import { GHOST_STATE_ENTRY, projectStatePath } from "../project-state/project-state-dir.js";
import { LEGACY_CHECKPOINT_STORE_SEGMENTS } from "../utils/path-identity.js";
import { MAX_TREE_SNAPSHOT_BYTES } from "./checkpoint-entry.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { type GhostRepo, runGit } from "./shell-ghost-git.js";
import { probeUserRepo, PROBE_INCONCLUSIVE, indexIsByteFaithful } from "./shell-ghost-user-repo.js";

/**
 * The private object store is a cache: reset once this much was hashed into it.
 * @provenance derived
 */
export const MAX_GHOST_STORE_BYTES = 4 * MAX_TREE_SNAPSHOT_BYTES;
const NO_CONVERSION_ATTRIBUTES = "* -text -filter -ident -working-tree-encoding\n";
const STALE_SCRATCH_MS = 24 * 60 * 60 * 1000; // @provenance derived one day in ms

interface GhostLayout {
  mode: "repo" | "standalone";
  workTree: string;
  scope: string;
  hashedBytes: number;
}

function readLayout(file: string): GhostLayout | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as GhostLayout;
  } catch (error) {
    noteSuppressedError("shell-ghost-repo.readLayout", error, "probe");
    return null;
  }
}

/**
 * Everything this module writes besides git's own objects is rebuilt on the
 * next `ensureGhostRepo` (layout counter, exclude, attributes, alternates), so
 * a snapshot does not pay an fsync for it.
 */
const REBUILDABLE_WRITE = { durable: false } as const;

/** Account bytes hashed into the private store (drives the cache reset). */
export function addHashedBytes(repo: GhostRepo, bytes: number): void {
  if (bytes <= 0) return;
  const file = path.join(repo.ghostDir, "layout.json");
  const layout = readLayout(file);
  if (!layout) return;
  layout.hashedBytes = (layout.hashedBytes ?? 0) + bytes;
  writeFileAtomic(file, JSON.stringify(layout), REBUILDABLE_WRITE);
}

/**
 * Least time between two sweeps of a workspace's scratch files.
 * @provenance design
 */
const SCRATCH_SWEEP_INTERVAL_MS = 10 * 60 * 1000;
const lastScratchSweep = new Map<string, number>();

function removeStaleScratch(ghostDir: string): void {
  const now = Date.now();
  const swept = lastScratchSweep.get(ghostDir);
  if (swept !== undefined && now - swept < SCRATCH_SWEEP_INTERVAL_MS) return;
  lastScratchSweep.set(ghostDir, now);
  for (const name of readdirSync(ghostDir)) {
    if (!name.startsWith("cmd-") && !name.startsWith("stage-")) continue;
    const abs = path.join(ghostDir, name);
    try {
      if (now - statSync(abs).mtimeMs > STALE_SCRATCH_MS)
        rmSync(abs, { recursive: true, force: true });
    } catch (error) {
      console.warn("[checkpoint] ghost scratch cleanup failed:", error);
    }
  }
}

/** Rewrite a small plumbing file only when its content differs. */
function writeIfChanged(file: string, content: string): void {
  let current: string | null = null;
  try {
    current = readFileSync(file, "utf8");
  } catch {
    current = null;
  }
  if (current !== content) writeFileAtomic(file, content, REBUILDABLE_WRITE);
}

/** Real folders all the way (a link planted as `.mokun` must not redirect the removal), or nothing happens. */
function dropLegacyGhost(root: string): void {
  const store = path.join(root, ...LEGACY_CHECKPOINT_STORE_SEGMENTS);
  const chain = [path.dirname(store), store, path.join(store, ".ghost")];
  const real = chain.every((dir) => lstatSync(dir, { throwIfNoEntry: false })?.isDirectory());
  if (real) rmSync(chain[2]!, { recursive: true, force: true });
}

/**
 * Open (or create) the private snapshot repository for a workspace. A layout
 * change (the folder became a checkout) or a full object cache resets it.
 */
export async function ensureGhostRepo(workspaceRoot: string): Promise<GhostRepo> {
  const realRoot = realpathSync.native(path.resolve(workspaceRoot));
  const root = path.resolve(workspaceRoot);
  const ghostDir = projectStatePath(root, GHOST_STATE_ENTRY);
  mkdirSync(ghostDir, { recursive: true });
  // The cache an older Mokun kept inside the project; nothing restores from it (run manifests hold copies).
  dropLegacyGhost(root);
  const probed = await probeUserRepo(realRoot);
  const layoutFile = path.join(ghostDir, "layout.json");
  const previous = readLayout(layoutFile);
  // An inconclusive probe never switches the layout: a store built over a
  // checkout keeps its snapshots until git answers again.
  if (probed === PROBE_INCONCLUSIVE && previous?.mode === "repo") {
    throw new Error("git repository probe inconclusive; keeping the existing snapshot store");
  }
  const user = probed === PROBE_INCONCLUSIVE ? null : probed;
  const workTree = user ? user.top : realRoot;
  const scope = user ? path.relative(user.top, realRoot).split(path.sep).join("/") : "";
  const repo: GhostRepo = {
    ghostDir,
    gitDir: path.join(ghostDir, "git"),
    workTree,
    scope,
    cacheIndex: path.join(ghostDir, "cache.index")
  };
  const mode = user ? "repo" : "standalone";
  if (
    previous &&
    (previous.mode !== mode ||
      previous.workTree !== workTree ||
      previous.scope !== scope ||
      (previous.hashedBytes ?? 0) > MAX_GHOST_STORE_BYTES)
  ) {
    rmSync(ghostDir, { recursive: true, force: true });
  }
  mkdirSync(ghostDir, { recursive: true });
  removeStaleScratch(ghostDir);

  if (!existsSync(path.join(repo.gitDir, "HEAD"))) {
    const init = await runGit(["init", "--bare", "-q", repo.gitDir], { cwd: ghostDir });
    if (init.code !== 0) throw new Error(`git init failed: ${init.stderr.trim()}`);
    await runGit(["--git-dir", repo.gitDir, "config", "core.bare", "false"], { cwd: ghostDir });
  }
  const info = path.join(repo.gitDir, "info");
  mkdirSync(info, { recursive: true });
  let userExclude = "";
  if (user) {
    try {
      userExclude = readFileSync(path.join(user.commonDir, "info", "exclude"), "utf8");
    } catch {
      userExclude = "";
    }
  }
  const noise = [...WATCH_NOISE_DIRECTORY_NAMES].map((name) => `${name}/`).join("\n");
  writeIfChanged(path.join(info, "exclude"), `${userExclude}\n${noise}\n`);
  writeIfChanged(path.join(info, "attributes"), NO_CONVERSION_ATTRIBUTES);
  const alternates = path.join(repo.gitDir, "objects", "info", "alternates");
  if (user) {
    mkdirSync(path.dirname(alternates), { recursive: true });
    writeIfChanged(alternates, `${path.join(user.commonDir, "objects")}\n`);
  }

  if (!previous || !existsSync(repo.cacheIndex)) {
    if (user && existsSync(user.indexPath) && (await indexIsByteFaithful(user))) {
      copyFileSync(user.indexPath, repo.cacheIndex);
      // A split / unreadable index cannot be read from the private dir: start empty.
      const check = await runGit(["ls-files", "-z", "--", "__mokun_ghost_probe__"], {
        cwd: workTree,
        env: { GIT_DIR: repo.gitDir, GIT_WORK_TREE: workTree, GIT_INDEX_FILE: repo.cacheIndex }
      });
      if (check.code !== 0) rmSync(repo.cacheIndex, { force: true });
    }
    writeFileAtomic(
      layoutFile,
      JSON.stringify({ mode, workTree, scope, hashedBytes: 0 }),
      REBUILDABLE_WRITE
    );
  }
  return repo;
}
