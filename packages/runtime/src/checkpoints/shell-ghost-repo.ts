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

import { spawn } from "node:child_process";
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

import { gitDeadline } from "../platform/learned-exec.js";
import { HOST_GIT_INSPECT_CONFIG, HOST_GIT_LOCALE_ENV } from "../tools/host-git.js";
import { WATCH_NOISE_DIRECTORY_NAMES } from "../tools/watch-noise-path.js";
import { GHOST_STATE_ENTRY, projectStatePath } from "../project-state/project-state-dir.js";
import { LEGACY_CHECKPOINT_STORE_SEGMENTS } from "../tools/workspace-write/path-identity.js";
import {
  describeCut,
  startLearnedDeadline,
  type LearnedDeadlineSpec
} from "../utils/learned-deadline.js";
import { MAX_TREE_SNAPSHOT_BYTES } from "./checkpoint-entry.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

export interface GitRun {
  code: number;
  stdout: string;
  stderr: string;
}

export interface GitRunOptions {
  cwd: string;
  env?: Record<string, string>;
  input?: string;
  maxBuffer?: number;
  timeoutMs?: number;
  /** A learned deadline instead of the fixed `timeoutMs`. */
  learn?: LearnedDeadlineSpec;
}

export interface GhostRepo {
  /** The workspace's snapshot repository folder, in its project state dir. */
  ghostDir: string;
  /** Private git dir — never the user's. */
  gitDir: string;
  /** Work tree git sees: the user's checkout top level, or the workspace root. */
  workTree: string;
  /** Workspace root relative to `workTree` ("" when equal), `/`-separated. */
  scope: string;
  /** Persistent stat-cache index: the state after the previous snapshot. */
  cacheIndex: string;
}

/**
 * The private object store is a cache: reset once this much was hashed into it.
 * @provenance derived
 */
export const MAX_GHOST_STORE_BYTES = 4 * MAX_TREE_SNAPSHOT_BYTES;

/** Settings that would make a private command run user code, rewrite bytes, or write outside it. */
const CONFIG_OVERRIDES = [
  ...HOST_GIT_INSPECT_CONFIG,
  "core.autocrlf=false",
  "core.safecrlf=false",
  "core.untrackedCache=false",
  "core.splitIndex=false",
  "index.sparse=false",
  "gc.auto=0",
  "maintenance.auto=false"
].flatMap((setting) => ["-c", setting]);

// @provenance prior starting deadline of the learned git deadline (`gitDeadline`)
const GHOST_COMMAND_TIMEOUT_MS = 30_000;
/**
 * Cap: the longest a snapshot may stall the shell command it sits in front of.
 * @provenance cap
 */
const GHOST_COMMAND_CEILING_MS = 60_000;
const NO_CONVERSION_ATTRIBUTES = "* -text -filter -ident -working-tree-encoding\n";
const STALE_SCRATCH_MS = 24 * 60 * 60 * 1000; // @provenance derived one day in ms

function sanitizedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
    GIT_LITERAL_PATHSPECS: "1",
    ...HOST_GIT_LOCALE_ENV,
    ...extra
  };
}

/** Run git without a shell; never throws for a non-zero exit (spawn failures reject). */
export function runGit(args: readonly string[], options: GitRunOptions): Promise<GitRun> {
  const maxBuffer = options.maxBuffer ?? 64 * 1024 * 1024;
  const learned = options.learn ? startLearnedDeadline(options.learn) : undefined;
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...CONFIG_OVERRIDES, ...args], {
      cwd: options.cwd,
      env: sanitizedEnv(options.env),
      stdio: ["pipe", "pipe", "pipe"]
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const timer = setTimeout(
      () => {
        const cut = learned ? ` (${describeCut(learned.deadline)})` : "";
        failure = new Error(`git ${args[0]} timed out${cut}`);
        learned?.settle("timeout");
        child.kill("SIGKILL");
      },
      learned?.deadline.ms ?? options.timeoutMs ?? 120_000
    );
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBuffer) {
        failure = new Error(`git ${args[0]} output exceeded ${maxBuffer} bytes`);
        child.kill("SIGKILL");
        return;
      }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (err.length < 64) err.push(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      learned?.settle("error");
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      learned?.settle(failure ? "error" : "ok");
      if (failure) return reject(failure);
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8")
      });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

/** Run a private ghost command; a non-zero exit is an error. */
export async function ghostGit(
  repo: GhostRepo,
  indexFile: string,
  args: readonly string[],
  options: { input?: string; allowFailure?: boolean } = {}
): Promise<string> {
  const result = await runGit(args, {
    cwd: repo.workTree,
    env: { GIT_DIR: repo.gitDir, GIT_WORK_TREE: repo.workTree, GIT_INDEX_FILE: indexFile },
    // A snapshot sits in front of the command: a pathological tree gives up
    // (reported as not undoable) instead of stalling the shell.
    learn: gitDeadline(`ghost-${args[0]}`, GHOST_COMMAND_TIMEOUT_MS, GHOST_COMMAND_CEILING_MS),
    ...(options.input !== undefined ? { input: options.input } : {})
  });
  if (result.code !== 0 && !options.allowFailure) {
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim().slice(0, 300)}`);
  }
  return result.stdout;
}

/** Pathspec limiting a private command to the workspace. */
export function scopePathspec(repo: GhostRepo): string {
  return repo.scope || ".";
}

interface UserRepo {
  top: string;
  commonDir: string;
  indexPath: string;
}

/**
 * What `git rev-parse` said about a workspace, keyed by the nearest `.git`
 * above it. A `git init` or a removed checkout moves that marker (or removes the
 * git dir), which retires the memo; the spawn runs once per workspace instead
 * of once per mutating shell command.
 */
const revParseMemo = new Map<string, { marker: string | null; repo: UserRepo | null }>();

/** A `.git` marker exists but `git rev-parse` failed: neither a repo nor definitely not one. */
const PROBE_INCONCLUSIVE = Symbol("probe-inconclusive");
/**
 * Workspaces whose `git rev-parse` result is memoized before the memo is cleared.
 * @provenance cap
 */
const MAX_REV_PARSE_MEMOS = 32;

function nearestGitMarker(realRoot: string): string | null {
  for (let dir = realRoot; ; dir = path.dirname(dir)) {
    const marker = path.join(dir, ".git");
    if (existsSync(marker)) return marker;
    if (path.dirname(dir) === dir) return null;
  }
}

async function revParseUserRepo(
  realRoot: string
): Promise<UserRepo | typeof PROBE_INCONCLUSIVE | null> {
  const marker = nearestGitMarker(realRoot);
  const memo = revParseMemo.get(realRoot);
  if (memo && memo.marker === marker && (!memo.repo || existsSync(memo.repo.commonDir))) {
    return memo.repo;
  }
  const probe = await runGit(
    ["rev-parse", "--show-toplevel", "--git-common-dir", "--git-path", "index"],
    {
      cwd: realRoot,
      learn: gitDeadline("ghost-rev-parse", 15_000, GHOST_COMMAND_CEILING_MS)
    }
  );
  let repo: UserRepo | null = null;
  const [top, commonDir, indexPath] = probe.code === 0 ? probe.stdout.split(/\r?\n/) : [];
  if (top && commonDir && indexPath) {
    repo = {
      top: realpathSync.native(top),
      commonDir: path.resolve(realRoot, commonDir),
      indexPath: path.resolve(realRoot, indexPath)
    };
  }
  // A failed probe under a `.git` marker (unreadable repo, ownership refusal)
  // says nothing about the layout: it is neither remembered nor acted on.
  if (!repo && marker) return PROBE_INCONCLUSIVE;
  if (revParseMemo.size >= MAX_REV_PARSE_MEMOS) revParseMemo.clear();
  revParseMemo.set(realRoot, { marker, repo });
  return repo;
}

async function probeUserRepo(
  realRoot: string
): Promise<UserRepo | typeof PROBE_INCONCLUSIVE | null> {
  const repo = await revParseUserRepo(realRoot);
  if (!repo || repo === PROBE_INCONCLUSIVE) return repo;
  const scope = path.relative(repo.top, realRoot);
  if (scope) {
    // A workspace the checkout ignores (a chat folder under an ignored dir)
    // is snapshotted standalone — the user's ignore rules would hide it all.
    const ignored = await runGit(["check-ignore", "-q", "--", scope], { cwd: repo.top });
    if (ignored.code === 0) return null;
  }
  return repo;
}

const CONVERTING_ATTRIBUTE_RE =
  process.platform === "win32"
    ? /filter=|(?:^|\s)ident(?:\s|$)|working-tree-encoding=|eol=crlf|(?:^|\s)text(?:[=\s]|$)/m
    : /filter=|(?:^|\s)ident(?:\s|$)|working-tree-encoding=|eol=crlf/m;

/**
 * The user's index ids equal the working-tree bytes of stat-clean files: no
 * attribute or config converts content between the two.
 */
async function indexIsByteFaithful(user: UserRepo): Promise<boolean> {
  const config = await runGit(["config", "--get-regexp", "^core\\.(autocrlf|eol)$"], {
    cwd: user.top
  });
  if (/core\.autocrlf\s+(true|input)|core\.eol\s+crlf/i.test(config.stdout)) return false;
  const listed = await runGit(["ls-files", "-z", "--", ".gitattributes", "*/.gitattributes"], {
    cwd: user.top,
    env: { GIT_LITERAL_PATHSPECS: "0" }
  });
  if (listed.code !== 0) return false;
  const files = listed.stdout
    .split("\0")
    .filter(Boolean)
    .map((rel) => path.join(user.top, rel));
  files.push(path.join(user.commonDir, "info", "attributes"));
  if (files.length > 200) return false;
  for (const file of files) {
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      noteSuppressedError("shell-ghost-repo.indexIsByteFaithful", error, "probe");
      continue;
    }
    if (CONVERTING_ATTRIBUTE_RE.test(text)) return false;
  }
  return true;
}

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
