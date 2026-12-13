/**
 * One-time takeover of an install of the app's former name, Codiq: copies (never moves)
 * the old global data dir and `~/.codiq` into Mokun's, fixes what in the copy still points
 * at the old names, and copies the runtime's OS secret-store keys. The old data stays
 * untouched, so the old app keeps working. Temporary: this module is removed before the
 * public launch, together with its single call in the CLI entry.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { getGlobalConfigDirFromEnv, type SupportedPlatform } from "@mokun/core";

import { MCP_OAUTH_KEY_ACCOUNT } from "../mcp/mcp-oauth-store.js";
import { workspaceTrustKey } from "../mcp/project-trust.js";
import { CHATGPT_PLAN_KEY_ACCOUNT } from "../provider/chatgpt-plan/chatgpt-plan-credentials.js";
import {
  BROWSER_PANE_COOKIE_KEY_ACCOUNT,
  BROWSER_PANE_STORAGE_KEY_ACCOUNT
} from "../tools/browser-pane/browser-pane-cookie-jar.js";
import { PAIRING_KEY_ACCOUNT } from "../tools/browser-pane/chrome-extension/extension-pairing.js";
import type { OsSecretStore } from "../utils/os-secret-core.js";
import { resolveOsSecretStore } from "../utils/os-secret-store.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

const LEGACY = "codiq";
const LEGACY_SECRET_SERVICE = "Codiq";
const MARKER_FILE = "codiq-takeover.json";
const LOCK_DIR = ".codiq-takeover.lock";
// @provenance design
const LOCK_POLL_MS = 250;
// @provenance cap
const MAX_REWRITE_BYTES = 64 * 1024 * 1024;
const SECRET_ACCOUNTS = [
  BROWSER_PANE_COOKIE_KEY_ACCOUNT,
  BROWSER_PANE_STORAGE_KEY_ACCOUNT,
  PAIRING_KEY_ACCOUNT,
  CHATGPT_PLAN_KEY_ACCOUNT,
  MCP_OAUTH_KEY_ACCOUNT
];
/** Names the old app gave to per-project state, and what Mokun calls them. */
const RENAMED_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  [".codiq", ".mokun"],
  [".codiq-chat-project.json", ".mokun-chat-project.json"]
];
/** DOM / script contract names inside saved HTML artifacts (whiteboards, decks, films). */
const HTML_MARKERS: ReadonlyArray<readonly [string, string]> = [
  ["data-codiq-", "data-mokun-"],
  ["codiq-whiteboard-", "mokun-whiteboard-"],
  ["__codiq", "__mokun"],
  ["--codiq-", "--mokun-"],
  ["<!--codiq:", "<!--mokun:"]
];
/** Trees that never hold app state, so the fix-up walk skips them. */
const WALK_SKIPPED = new Set(["node_modules", ".git"]);
/** Dropped from the copy: a project's git worktrees, whose links point back at the old folder. */
const WORKTREES_DIR = "worktrees";
/** Dropped from the copy: the old runtimes' leases, which name processes of the old app. */
const RUN_DIR = "run";

export interface CodiqTakeoverInput {
  platform?: SupportedPlatform;
  homeDir: string;
  env?: Readonly<Record<string, string | undefined>>;
  /** Old and new runtime secret stores; resolved from the platform when omitted. */
  secretStores?: { legacy: OsSecretStore | null; current: OsSecretStore | null };
  log?: (line: string) => void;
}

export interface CodiqTakeoverResult {
  status: "no-legacy" | "already-done" | "taken-over";
  problems: string[];
}

interface TakeoverPaths {
  oldDir: string;
  newDir: string;
  oldHome: string;
  newHome: string;
}

export function codiqTakeoverPaths(input: CodiqTakeoverInput): TakeoverPaths {
  const newDir = getGlobalConfigDirFromEnv({
    ...(input.env ? { env: input.env } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
    homeDir: input.homeDir
  });
  return {
    oldDir: path.join(path.dirname(newDir), LEGACY),
    newDir,
    oldHome: path.join(input.homeDir, `.${LEGACY}`),
    newHome: path.join(input.homeDir, ".mokun")
  };
}

/**
 * Runs once per machine: the first Mokun process copies, every concurrent one waits
 * for it. A failed step is reported in the marker and in the result, never thrown,
 * so the app always starts.
 */
export async function takeOverCodiqInstall(
  input: CodiqTakeoverInput
): Promise<CodiqTakeoverResult> {
  const paths = codiqTakeoverPaths(input);
  const marker = path.join(paths.newDir, MARKER_FILE);
  if (fs.existsSync(marker)) return { status: "already-done", problems: [] };
  if (!fs.existsSync(paths.oldDir) && !fs.existsSync(paths.oldHome)) {
    return { status: "no-legacy", problems: [] };
  }
  fs.mkdirSync(paths.newDir, { recursive: true });
  const lock = path.join(paths.newDir, LOCK_DIR);
  if (!(await acquireLock(lock, marker))) return { status: "already-done", problems: [] };
  const problems: string[] = [];
  const step = async (name: string, run: () => unknown): Promise<void> => {
    const started = Date.now();
    try {
      await run();
    } catch (error) {
      problems.push(`${name}: ${unknownErrorMessage(error)}`);
    }
    input.log?.(`[codiq-takeover] ${name}: ${Date.now() - started} ms`);
  };
  try {
    input.log?.(`[codiq-takeover] copying ${paths.oldDir} and ${paths.oldHome}`);
    await step("copy data dir", () => copyMissing(paths.oldDir, paths.newDir));
    const newRunDir = path.join(paths.newHome, RUN_DIR);
    const hadRunDir = fs.existsSync(newRunDir);
    await step("copy home dir", () => copyMissing(paths.oldHome, paths.newHome));
    if (!hadRunDir) fs.rmSync(newRunDir, { recursive: true, force: true });
    const roots = renameProjectState(paths.newDir);
    const pairs = pathPairs(paths, input.platform ?? process.platform);
    await step("rewrite files", () => rewriteTree(paths.newDir, pairs));
    await step("rewrite home files", () => rewriteTree(paths.newHome, pairs));
    await step("rewrite databases", () => rewriteDatabases(paths, pairs));
    await step("trust keys", () => remapTrustKeys(paths, roots));
    await step("project folders", () => copyWorkspaceState(paths.newDir));
    await step("secrets", () => copySecrets(input));
    for (const problem of problems) input.log?.(`[codiq-takeover] ${problem}`);
    fs.writeFileSync(
      marker,
      `${JSON.stringify({ from: paths.oldDir, at: new Date().toISOString(), problems }, null, 2)}\n`
    );
    return { status: "taken-over", problems };
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

/** True when this process holds the lock; false when another one finished meanwhile. */
async function acquireLock(lock: string, marker: string): Promise<boolean> {
  for (;;) {
    try {
      fs.mkdirSync(lock);
      if (fs.existsSync(marker)) {
        fs.rmSync(lock, { recursive: true, force: true });
        return false;
      }
      fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
      return true;
    } catch (error) {
      noteSuppressedError("codiq-takeover.lock", error, "probe");
    }
    if (fs.existsSync(marker)) return false;
    if (!lockOwnerAlive(lock)) fs.rmSync(lock, { recursive: true, force: true });
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
  }
}

function lockOwnerAlive(lock: string): boolean {
  let pid: number;
  try {
    pid = Number(fs.readFileSync(path.join(lock, "pid"), "utf8"));
  } catch (error) {
    // The owner may be between mkdir and writing its pid: treat it as alive.
    noteSuppressedError("codiq-takeover.lock-pid", error, "probe");
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Copies what `to` lacks; an existing file is never overwritten. On macOS through `cp -c`,
 * which clones on APFS (Node's copy never does there), so the copy costs no disk space.
 */
async function copyMissing(from: string, to: string): Promise<void> {
  if (!fs.existsSync(from)) return;
  if (process.platform === "darwin") {
    fs.mkdirSync(to, { recursive: true });
    // `-n` keeps existing files; cp then exits 1 without a message, so only messages count.
    const result = spawnSync("/bin/cp", ["-cRn", `${from}/.`, `${to}/`], {
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin" }
    });
    if (result.error) throw result.error;
    const message = result.stderr.trim();
    if (message) throw new Error(message.split("\n").slice(0, 3).join("; "));
    return;
  }
  await fs.promises.cp(from, to, {
    recursive: true,
    force: false,
    errorOnExist: false,
    verbatimSymlinks: true,
    filter: (source) => {
      const stat = fs.lstatSync(source);
      return stat.isDirectory() || stat.isFile() || stat.isSymbolicLink();
    }
  });
}

interface RenamedRoot {
  oldRoot: string;
  newRoot: string;
}

/**
 * Renames per-project state inside the copied data dir (chat projects live there) and
 * returns each workspace root that held some, under its old and its new path.
 */
function renameProjectState(newDir: string): RenamedRoot[] {
  const roots = new Map<string, RenamedRoot>();
  const oldDir = path.join(path.dirname(newDir), LEGACY);
  walk(newDir, (entry, dir) => {
    const target = RENAMED_ENTRIES.find(([from]) => from === entry.name)?.[1];
    if (!target) return;
    const from = path.join(dir, entry.name);
    const to = path.join(dir, target);
    // A run that was cut short already renamed this entry; the copy made again since is a duplicate.
    if (fs.existsSync(to)) fs.rmSync(from, { recursive: true, force: true });
    else fs.renameSync(from, to);
    if (entry.isDirectory())
      fs.rmSync(path.join(to, WORKTREES_DIR), { recursive: true, force: true });
    roots.set(dir, { oldRoot: path.join(oldDir, path.relative(newDir, dir)), newRoot: dir });
  });
  return [...roots.values()];
}

/** Visits every entry below `root`, skipping the trees that never hold app state. */
function walk(root: string, visit: (entry: fs.Dirent, dir: string) => void): void {
  if (!fs.existsSync(root)) return;
  const pending = [root];
  while (pending.length > 0) {
    const dir = pending.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && WALK_SKIPPED.has(entry.name)) continue;
      visit(entry, dir);
      if (entry.isDirectory()) {
        const renamed = RENAMED_ENTRIES.find(([from]) => from === entry.name)?.[1] ?? entry.name;
        pending.push(
          path.join(dir, fs.existsSync(path.join(dir, entry.name)) ? entry.name : renamed)
        );
      }
    }
  }
}

/** Old → new spellings of every stored path: plain, and as a JSON string would escape it. */
export function pathPairs(
  paths: TakeoverPaths,
  platform: SupportedPlatform
): Array<[string, string]> {
  const sep = platform === "win32" ? "\\" : "/";
  const raw: Array<[string, string]> = [
    [paths.oldDir, paths.newDir],
    [paths.oldHome, paths.newHome],
    [`${sep}.codiq${sep}`, `${sep}.mokun${sep}`],
    [`${sep}.codiq-chat-project.json`, `${sep}.mokun-chat-project.json`]
  ];
  const escaped = raw.map(([from, to]): [string, string] => [
    JSON.stringify(from).slice(1, -1),
    JSON.stringify(to).slice(1, -1)
  ]);
  const seen = new Set<string>();
  return [...raw, ...escaped].filter(([from]) => !seen.has(from) && Boolean(seen.add(from)));
}

function replaceAll(text: string, pairs: ReadonlyArray<readonly [string, string]>): string {
  let out = text;
  for (const [from, to] of pairs) out = out.split(from).join(to);
  return out;
}

/** Rewrites stored paths in JSON / JSONL files and contract names in saved HTML artifacts. */
function rewriteTree(root: string, pairs: Array<[string, string]>): void {
  walk(root, (entry, dir) => {
    if (!entry.isFile()) return;
    const ext = path.extname(entry.name).toLowerCase();
    const rules =
      ext === ".json" || ext === ".jsonl" ? pairs : ext === ".html" ? HTML_MARKERS : null;
    if (!rules) return;
    const file = path.join(dir, entry.name);
    if (fs.statSync(file).size > MAX_REWRITE_BYTES) return;
    const text = fs.readFileSync(file, "utf8");
    const next = replaceAll(text, rules);
    if (next !== text) fs.writeFileSync(file, next);
  });
}

/** Rewrites stored paths in every text column of the copied SQLite databases. */
function rewriteDatabases(paths: TakeoverPaths, pairs: Array<[string, string]>): void {
  const candidates = [paths.newDir, path.join(paths.newDir, "sessions"), paths.newHome].flatMap(
    (dir) =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter((name) => name.endsWith(".db"))
            .map((name) => path.join(dir, name))
        : []
  );
  for (const file of candidates) rewriteDatabase(file, pairs);
}

export function rewriteDatabase(file: string, pairs: Array<[string, string]>): void {
  const db = new DatabaseSync(file);
  try {
    const tables = db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
      )
      .all() as Array<{ name: string; sql: string | null }>;
    const virtual = tables
      .filter((t) => /^\s*CREATE\s+VIRTUAL/i.test(t.sql ?? ""))
      .map((t) => t.name);
    const plain = tables.filter(
      (t) => !virtual.some((v) => t.name === v || t.name.startsWith(`${v}_`))
    );
    db.exec("BEGIN");
    for (const { name } of plain) {
      const columns = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(name) as Array<{
        name: string;
      }>;
      for (const column of columns) {
        const quoted = `"${column.name.replaceAll('"', '""')}"`;
        const update = db.prepare(
          `UPDATE "${name.replaceAll('"', '""')}" SET ${quoted} = replace(${quoted}, ?, ?) WHERE typeof(${quoted}) = 'text' AND instr(${quoted}, ?) > 0`
        );
        for (const [from, to] of pairs) update.run(from, to, from);
      }
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

/**
 * Trust stores key a workspace by a hash of its real path; a chat project inside the
 * data dir has a new path, so its approvals and seals are copied to the new key.
 */
function remapTrustKeys(paths: TakeoverPaths, roots: RenamedRoot[]): void {
  const keys = new Map<string, string>();
  for (const { oldRoot, newRoot } of roots) {
    const oldKey = workspaceTrustKey(realOrSelf(oldRoot));
    const newKey = workspaceTrustKey(realOrSelf(newRoot));
    if (oldKey !== newKey) keys.set(oldKey, newKey);
  }
  if (keys.size === 0) return;
  for (const name of fs.readdirSync(paths.newDir)) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(paths.newDir, name);
    let data: unknown;
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      noteSuppressedError("codiq-takeover.trust-json", error, "best-effort");
      continue;
    }
    if (addRemappedKeys(data, keys)) {
      fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    }
  }
}

function realOrSelf(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch (error) {
    noteSuppressedError("codiq-takeover.realpath", error, "probe");
    return dir;
  }
}

/** Adds `new → value` beside every `old → value` key in nested objects; true when it added one. */
function addRemappedKeys(node: unknown, keys: Map<string, string>): boolean {
  if (!node || typeof node !== "object") return false;
  let changed = false;
  const record = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    const next = keys.get(key);
    if (next && !(next in record)) {
      record[next] = structuredClone(value);
      changed = true;
    }
    if (addRemappedKeys(value, keys)) changed = true;
  }
  return changed;
}

/** Gives every project the old app worked in (outside the data dir) a copy of its state folder. */
async function copyWorkspaceState(newDir: string): Promise<void> {
  const file = path.join(newDir, "sessions", "sessions.db");
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  let roots: string[];
  try {
    roots = (
      db.prepare("SELECT DISTINCT workspace_root AS root FROM sessions").all() as Array<{
        root: unknown;
      }>
    )
      .map((row) => row.root)
      .filter((root): root is string => typeof root === "string" && root.length > 0);
  } finally {
    db.close();
  }
  for (const root of roots) {
    if (!path.relative(newDir, root).startsWith("..")) continue;
    const legacy = path.join(root, ".codiq");
    const current = path.join(root, ".mokun");
    if (!fs.existsSync(legacy) || fs.existsSync(current)) continue;
    await copyMissing(legacy, current);
    fs.rmSync(path.join(current, WORKTREES_DIR), { recursive: true, force: true });
  }
}

/** Copies the runtime's seal keys from the old Keychain / Secret Service name to the new one. */
async function copySecrets(input: CodiqTakeoverInput): Promise<void> {
  const stores = input.secretStores ?? {
    legacy: resolveOsSecretStore({ service: LEGACY_SECRET_SERVICE }),
    current: resolveOsSecretStore()
  };
  if (!stores.legacy || !stores.current) return;
  for (const account of SECRET_ACCOUNTS) {
    const value = await stores.legacy.get(account);
    if (value !== undefined) await stores.current.add(account, value);
  }
}
