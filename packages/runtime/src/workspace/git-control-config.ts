/**
 * The repository's config as git lists it, and which changed keys are git's own
 * bookkeeping rather than a change to what it runs.
 */
import path from "node:path";

export interface ConfigListing {
  /** Files git read the repository's effective config from (global and system scope excluded). */
  originFiles: string[];
  hooksPath?: string;
  filterDrivers: string[];
  /** File → key → value of every entry read from `originFiles`. */
  entries: Map<string, Map<string, string>>;
}

export const VALUE_JOIN = "\u0001";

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

const UPSTREAM_KEY = /^branch\..+\.(remote|merge)$/i;

/**
 * The keys that differ and are not an upstream: a branch following a branch of
 * a remote that was configured before, or a local one (`.`). A remote given as
 * an address is not one, since git would contact it from then on.
 */
export function keysBesideUpstream(
  before: ReadonlyMap<string, string> | undefined,
  after: ReadonlyMap<string, string> | undefined
): string[] {
  const isUpstream = (key: string, value: string) =>
    key.toLowerCase().endsWith(".merge")
      ? value.startsWith("refs/heads/")
      : value === "." || before?.has(`remote.${value}.url`) === true;
  return [...new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])])].filter((key) => {
    const now = after?.get(key);
    if (before?.get(key) === now) return false;
    return !UPSTREAM_KEY.test(key) || (now !== undefined && !isUpstream(key, now));
  });
}
