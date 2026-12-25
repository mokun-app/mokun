/**
 * The files git itself reads to decide what to run, fingerprinted by content:
 * the repository config (and per-worktree config and the config files it
 * includes, wherever they live), the effective hooks directory,
 * `info/attributes`, the same three for every submodule git dir, and the `.git`
 * pointer file of a linked worktree. A sandboxed shell can write every one of
 * them, and the git tool and the host's inspect calls run outside that
 * fence — `git-control-tripwire.ts` compares fingerprints, `host-git.ts` binds
 * it to the real `git`.
 *
 * Only what git reads is covered; a script a hook or filter merely invokes is
 * an ordinary workspace file.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync
} from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

export interface GitDirs {
  /** Directory holding `.git` (the work tree git runs hooks in). */
  toplevel: string;
  /** This work tree's git dir (`.git`, or `.git/worktrees/<name>` for a linked one). */
  gitDir: string;
  /** Where config, hooks and `info/` live (the shared git dir of linked worktrees). */
  commonDir: string;
  /** The `.git` file of a linked worktree or submodule. */
  pointerFile?: string;
}

export interface GitControlSnapshot {
  /** Label → content digest of every control file that exists. */
  files: ReadonlyMap<string, string>;
  /** Filter driver names the config defines (`filter.<name>.clean`). */
  filterDrivers: readonly string[];
  /** Label of a config file → key → value (multi-values joined by `\u0001`), as `git config --list` read it. */
  settings: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** False when git could not list the config: `settings` then says nothing. */
  listed: boolean;
  /** Every path whose stat decides whether this snapshot is still current. */
  watched: readonly string[];
}

/**
 * Largest git control file whose content is digested; a bigger one is compared by stat only.
 * @provenance cap
 */
const MAX_DIGESTED_BYTES = 4 * 1024 * 1024;
/**
 * Changes named in a summary before it counts the rest.
 * @provenance cap
 */
const MAX_REPORTED_CHANGES = 6;
/**
 * Submodule directories followed when collecting the files to watch.
 * @provenance cap
 */
const MAX_SUBMODULE_DIRS = 64;

function readPointer(pointerFile: string, toplevel: string): string | undefined {
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(pointerFile, "utf8"));
  return match?.[1] ? path.resolve(toplevel, match[1]) : undefined;
}

function resolveCommonDir(gitDir: string): string {
  try {
    const rel = readFileSync(path.join(gitDir, "commondir"), "utf8").trim();
    return rel ? path.resolve(gitDir, rel) : gitDir;
  } catch {
    return gitDir;
  }
}

/** Walks up from `cwd` the way git does; null when there is no repository. */
export function locateGitDirs(cwd: string): GitDirs | null {
  let dir: string;
  try {
    dir = realpathSync(cwd);
  } catch (error) {
    noteSuppressedError("git-control-fingerprint.locateGitDirs", error, "probe");
    return null;
  }
  for (;;) {
    const candidate = path.join(dir, ".git");
    const entry = lstatSync(candidate, { throwIfNoEntry: false });
    if (entry?.isDirectory()) {
      return { toplevel: dir, gitDir: candidate, commonDir: resolveCommonDir(candidate) };
    }
    if (entry?.isFile()) {
      const gitDir = readPointer(candidate, dir);
      if (gitDir) {
        return {
          toplevel: dir,
          gitDir,
          commonDir: resolveCommonDir(gitDir),
          pointerFile: candidate
        };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Stat identity of each path; ctime cannot be set back, so a rewrite always shows. */
export function statKeyOf(paths: readonly string[]): string {
  return paths
    .map((entry) => {
      const stat = statSync(entry, { bigint: true, throwIfNoEntry: false });
      return stat ? `${stat.ctimeNs}:${stat.mtimeNs}:${stat.size}:${stat.ino}` : "-";
    })
    .join("|");
}

function digestFile(file: string): string | undefined {
  try {
    const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
    if (!stat?.isFile()) return undefined;
    const body =
      stat.size > BigInt(MAX_DIGESTED_BYTES)
        ? `large:${stat.size}:${stat.ctimeNs}`
        : readFileSync(file);
    const link = lstatSync(file).isSymbolicLink() ? readlinkSync(file) : "";
    const digest = createHash("sha256").update(link).update("\0").update(body);
    // The executable bit decides whether git runs a hook at all; a plain file digests as before.
    if (stat.mode & 0o111n) digest.update("\0executable");
    return digest.digest("hex");
  } catch (error) {
    noteSuppressedError("git-control-fingerprint.digestFile", error, "probe");
    return "unreadable";
  }
}

export interface ConfigListing {
  /** Files git read the repository's effective config from (global and system scope excluded). */
  originFiles: string[];
  hooksPath?: string;
  filterDrivers: string[];
  /** File → key → value of every entry read from `originFiles`. */
  entries: Map<string, Map<string, string>>;
}

const VALUE_JOIN = "\u0001";

/**
 * `git config --list --show-origin --show-scope -z`: records of
 * `scope NUL origin NUL key[\nvalue] NUL`. A file counts when git read it for
 * this repository (`local` / `worktree` scope — an include in another folder
 * too); the user's global and system files are theirs, not the agent's. Only
 * those values count for `core.hooksPath` — the helper's own `-c` override is
 * also listed and would hide it.
 */
export function parseConfigListing(raw: string, toplevel: string): ConfigListing {
  const listing: ConfigListing = { originFiles: [], filterDrivers: [], entries: new Map() };
  const tokens = raw.split("\0");
  for (let index = 0; index + 2 < tokens.length; index += 3) {
    const scope = tokens[index] ?? "";
    const origin = tokens[index + 1] ?? "";
    const entry = tokens[index + 2] ?? "";
    if (!origin.startsWith("file:") || (scope !== "local" && scope !== "worktree")) continue;
    // Origins of files under the work tree are printed relative to where git ran.
    const file = path.resolve(toplevel, origin.slice("file:".length));
    if (!listing.originFiles.includes(file)) listing.originFiles.push(file);
    const newline = entry.indexOf("\n");
    const key = newline < 0 ? entry : entry.slice(0, newline);
    const value = newline < 0 ? "" : entry.slice(newline + 1);
    const fileEntries = listing.entries.get(file) ?? new Map<string, string>();
    fileEntries.set(
      key,
      fileEntries.has(key) ? `${fileEntries.get(key)}${VALUE_JOIN}${value}` : value
    );
    listing.entries.set(file, fileEntries);
    if (key === "core.hookspath") listing.hooksPath = value;
    const driver = /^filter\.(.+)\.[^.]+$/.exec(key)?.[1];
    if (driver && !listing.filterDrivers.includes(driver)) listing.filterDrivers.push(driver);
  }
  return listing;
}

function hookEntries(hooksDir: string): string[] {
  try {
    return readdirSync(hooksDir)
      .filter((name) => !name.endsWith(".sample"))
      .sort();
  } catch (error) {
    noteSuppressedError("git-control-fingerprint.hookEntries", error, "probe");
    return [];
  }
}

/** Git dirs of the submodules under `commonDir/modules`, nested ones included (bounded). */
function submoduleGitDirs(commonDir: string): string[] {
  const found: string[] = [];
  const visit = (modules: string): void => {
    let names: string[] = [];
    try {
      names = readdirSync(modules).sort();
    } catch (error) {
      noteSuppressedError("git-control-fingerprint.visit", error, "probe");
      return;
    }
    for (const name of names) {
      if (found.length >= MAX_SUBMODULE_DIRS) return;
      const dir = path.join(modules, name);
      if (lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) continue;
      if (existsSync(path.join(dir, "HEAD"))) {
        found.push(dir);
        visit(path.join(dir, "modules"));
      } else {
        visit(dir); // a submodule named `vendor/lib` sits under a plain `vendor` folder
      }
    }
  };
  visit(path.join(commonDir, "modules"));
  return found;
}

/** Reads the fingerprint of the repository `dirs` names; `listConfig` is `git config --list --show-origin --show-scope -z`. */
export function readGitControl(dirs: GitDirs, listConfig: () => string): GitControlSnapshot {
  let raw = "";
  let listed = true;
  try {
    raw = listConfig();
  } catch (error) {
    listed = false;
    // The config files are still digested below; only includes, hooksPath and filter names go unseen.
    noteSuppressedError("git-control-fingerprint.listConfig", error, "best-effort");
  }
  const listing = parseConfigListing(raw, dirs.toplevel);

  const entries = new Map<string, string>();
  const add = (label: string, file: string): void => {
    entries.set(label, file);
  };
  if (dirs.pointerFile) add(".git", dirs.pointerFile);
  add("config", path.join(dirs.commonDir, "config"));
  add("config.worktree", path.join(dirs.gitDir, "config.worktree"));
  add("info/attributes", path.join(dirs.commonDir, "info", "attributes"));
  const known = new Set(entries.values());
  for (const file of listing.originFiles) {
    if (!known.has(file)) add(`include ${path.relative(dirs.toplevel, file) || file}`, file);
  }
  const watched = [...entries.values(), path.join(dirs.commonDir, "info")];
  // An include whose target does not exist yet is invisible to the listing; its path is watched so the file appearing shows.
  for (const [file, values] of listing.entries) {
    for (const [key, value] of values) {
      if (!/^include(if\..+)?\.path$/.test(key)) continue;
      for (const target of value.split(VALUE_JOIN)) {
        if (target && !target.startsWith("~"))
          watched.push(path.resolve(path.dirname(file), target));
      }
    }
  }

  const hooksDirs = new Map<string, string>([["hooks", path.join(dirs.commonDir, "hooks")]]);
  if (listing.hooksPath && !listing.hooksPath.startsWith("~")) {
    hooksDirs.set(`hooksPath ${listing.hooksPath}`, path.resolve(dirs.toplevel, listing.hooksPath));
  }
  watched.push(path.join(dirs.commonDir, "modules"));
  for (const dir of submoduleGitDirs(dirs.commonDir)) {
    const label = `modules/${path.relative(path.join(dirs.commonDir, "modules"), dir)}`;
    add(`${label}/config`, path.join(dir, "config"));
    add(`${label}/info/attributes`, path.join(dir, "info", "attributes"));
    hooksDirs.set(`${label}/hooks`, path.join(dir, "hooks"));
    watched.push(path.join(dir, "modules"));
  }
  watched.push(...[...entries.values()].filter((file) => !watched.includes(file)));
  for (const [label, dir] of hooksDirs) {
    watched.push(dir);
    for (const name of hookEntries(dir)) {
      add(`${label}/${name}`, path.join(dir, name));
      watched.push(path.join(dir, name));
    }
  }

  const files = new Map<string, string>();
  for (const [label, file] of entries) {
    const digest = digestFile(file);
    if (digest !== undefined) files.set(label, digest);
  }
  const labelOf = new Map([...entries].map(([label, file]) => [file, label]));
  const settings = new Map<string, ReadonlyMap<string, string>>();
  for (const [file, values] of listing.entries) {
    const label = labelOf.get(file);
    if (label) settings.set(label, values);
  }
  return { files, filterDrivers: listing.filterDrivers, settings, listed, watched };
}

/**
 * Config keys whose value git never runs as a program and never reads code or
 * config from, so any change to them is bookkeeping (an editor's marker on a
 * branch, git's own housekeeping, display and identity). A key not listed here
 * asks. Reasons per key: `git-control-fingerprint.test.ts`.
 */
const BOOKKEEPING_KEYS: readonly RegExp[] = [
  /^branch\..+\.(remote|merge|rebase|pushremote|description|vscode-merge-base|github-pr-owner-number)$/i,
  /^gc\.(auto|autodetach|autopacklimit)$/i,
  /^maintenance\.(auto|autodetach|strategy)$/i,
  /^core\.(untrackedcache|autocrlf|ignorecase|precomposeunicode|filemode|symlinks|bare|logallrefupdates|repositoryformatversion)$/i,
  /^lfs\.repositoryformatversion$/i,
  /^index\.version$/i,
  /^pull\.(rebase|ff)$/i,
  /^push\.(default|autosetupremote)$/i,
  /^fetch\.prune$/i,
  /^submodule\..+\.active$/i,
  /^color\..+$/i,
  /^user\.(name|email)$/i,
  /^commit\.gpgsign$/i,
  /^init\.defaultbranch$/i,
  /^rerere\.enabled$/i,
  /^merge\.conflictstyle$/i,
  /^diff\.algorithm$/i,
  /^log\.(abbrevcommit|date|decorate|follow|graphcolors|mailmap|showroot)$/i
];
/** Keys git writes when it adds a remote or a submodule; an existing one is never rewritten silently. */
const ADDED_ONLY_KEYS = /^(remote\..+\.(url|pushurl|fetch|push|tagopt|prune)|submodule\..+\.url)$/i;
/** A `helper::` value names a program. */
const TRANSPORT_HELPER = /^[a-z][a-z0-9+.-]*::/i;
/** A url that starts with `-` would be read as an option. */
const OPTION_SHAPED_URL = /^-/;

/**
 * The keys that differ between `before` and `after` and are not bookkeeping:
 * what a git command writes about itself, or an editor about a branch, never
 * lands here. Empty means the whole change may be taken over.
 */
export function foreignConfigKeys(
  before: ReadonlyMap<string, string> | undefined,
  after: ReadonlyMap<string, string> | undefined
): string[] {
  const keys = new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])]);
  const foreign: string[] = [];
  for (const key of keys) {
    const was = before?.get(key);
    const now = after?.get(key);
    if (was === now || BOOKKEEPING_KEYS.some((pattern) => pattern.test(key))) continue;
    const addedOrDropped =
      ADDED_ONLY_KEYS.test(key) &&
      (now === undefined ||
        (was === undefined &&
          !TRANSPORT_HELPER.test(now) &&
          !(key.toLowerCase().endsWith("url") && OPTION_SHAPED_URL.test(now))));
    if (!addedOrDropped) foreign.push(key);
  }
  return foreign;
}

const OWN_WRITE_LABELS = ["config", "config.worktree"];

/**
 * The fingerprint to accept after a git command ran from `before`: `after`,
 * except that only the repository config's own bookkeeping (upstreams, remotes
 * added) is taken over. A hook, attribute, include or any other config key that
 * changed meanwhile was not written by the command and stays a difference.
 */
export function adoptOwnWrites(
  before: GitControlSnapshot,
  after: GitControlSnapshot
): GitControlSnapshot {
  const files = new Map(before.files);
  const settings = new Map(before.settings);
  if (before.listed && after.listed) {
    for (const label of OWN_WRITE_LABELS) {
      const digest = after.files.get(label);
      if (digest === before.files.get(label)) continue;
      if (foreignConfigKeys(before.settings.get(label), after.settings.get(label)).length > 0)
        continue;
      if (digest === undefined) files.delete(label);
      else files.set(label, digest);
      const next = after.settings.get(label);
      if (next) settings.set(label, next);
      else settings.delete(label);
    }
  }
  return { ...after, files, settings };
}

/**
 * Whether git, run on the host, could start a program the repository names: a
 * hook in any effective hooks directory or a configured filter driver. An
 * unlisted config says nothing, so it counts as yes.
 */
export function controlRunsProjectCode(snapshot: GitControlSnapshot): boolean {
  if (!snapshot.listed || snapshot.filterDrivers.length > 0) return true;
  return [...snapshot.files.keys()].some(
    (label) =>
      label.startsWith("hooks/") || label.startsWith("hooksPath ") || label.includes("/hooks/")
  );
}

/**
 * Whether git on the host would run nothing the repository names, under any
 * caller's overrides: no hook or filter, and every config key is bookkeeping
 * or a plain remote. The bar for a repository nobody has looked at yet.
 */
export function controlIsInert(snapshot: GitControlSnapshot): boolean {
  if (controlRunsProjectCode(snapshot)) return false;
  return [...snapshot.settings.values()].every(
    (values) => foreignConfigKeys(undefined, values).length === 0
  );
}

/** One digest for a whole fingerprint: what an approval is bound to. */
export function digestOfControl(snapshot: GitControlSnapshot): string {
  const hash = createHash("sha256");
  for (const label of [...snapshot.files.keys()].sort()) {
    hash.update(`${label}\0${snapshot.files.get(label)}\n`);
  }
  return hash.digest("hex");
}

/**
 * `+ added`, `~ changed`, `- removed` entries of `current` against `accepted`, in
 * label order. A changed config file names the non-bookkeeping keys that
 * differ (`~ config (core.sshcommand)`) when git listed both sides.
 */
export function diffControl(accepted: GitControlSnapshot, current: GitControlSnapshot): string[] {
  const labels = [...new Set([...accepted.files.keys(), ...current.files.keys()])].sort();
  const changes: string[] = [];
  for (const label of labels) {
    const before = accepted.files.get(label);
    const after = current.files.get(label);
    if (before === after) continue;
    const mark = before === undefined ? "+" : after === undefined ? "-" : "~";
    const named =
      mark === "~" && accepted.listed && current.listed
        ? foreignConfigKeys(accepted.settings.get(label), current.settings.get(label))
        : [];
    changes.push(`${mark} ${label}${named.length > 0 ? ` (${capList(named)})` : ""}`);
  }
  return changes;
}

function capList(keys: readonly string[]): string {
  const more = keys.length - MAX_REPORTED_CHANGES;
  const shown = keys.slice(0, MAX_REPORTED_CHANGES).join(", ");
  return more > 0 ? `${shown}, … (+${more})` : shown;
}

/** The changes as one line for a dialog or a tool error, long lists cut. */
export function summarizeControlChanges(changes: readonly string[]): string {
  return capList(changes);
}

/** `-c` settings that stop every filter driver of `drivers` from running. */
export function filterNeutralizingSettings(drivers: readonly string[]): string[] {
  return drivers.flatMap((name) => [
    `filter.${name}.process=`,
    `filter.${name}.clean=`,
    `filter.${name}.smudge=`,
    `filter.${name}.required=false`
  ]);
}
