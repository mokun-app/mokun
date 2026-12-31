/**
 * Credential files inside a project, closed to the OS-sandboxed shell. What a
 * command does cannot be read from its text (`cat .e*`, a script, `npm run`),
 * so the boundary sits below the process: the names come from
 * `utils/redaction.ts` (the one owner of what a credential file is) and each
 * adapter turns them into what it can enforce — a Seatbelt path regex on macOS,
 * a mask of the files present at spawn on Linux and Windows.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

import {
  CREDENTIAL_DOTENV_NAME,
  CREDENTIAL_EXTENSIONS,
  CREDENTIAL_FILE_NAMES,
  CREDENTIAL_TEMPLATE_SUFFIXES,
  isCredentialFileName,
  isCredentialTemplateName
} from "../utils/redaction.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { escapeRegExp } from "../utils/literal-string.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { escapeSeatbeltPath } from "./network-policy.js";
import type { ShellSandboxProfileInput } from "./types.js";

/**
 * Roots a user project can live in: the workspace and the folders granted next
 * to it. Toolchain caches and temp stay out — they hold vendor certificates and
 * the Android debug keystore a build reads.
 */
export function credentialRoots(input: ShellSandboxProfileInput): string[] {
  return [
    input.workspaceRoot,
    ...(input.extraWritablePaths ?? []),
    ...(input.readRoots ?? []),
    ...(input.extraReadOnlyPaths ?? []),
    ...(input.openedReads ?? [])
  ];
}

/**
 * Directories whose key and certificate files are public (CA bundles, test
 * keys of packages, a toolchain's trust store): extension-based names are not
 * credentials inside them. Exact-name secrets (`.env*`, `id_*`, `.netrc`,
 * `credentials*`) stay denied there too.
 */
export const DEPENDENCY_TREE_DIRECTORIES: readonly string[] = [
  "node_modules",
  ".venv",
  "venv",
  "site-packages",
  "vendor",
  "Pods",
  ".gradle",
  ".m2"
];

/** ERE for one literal, matching either letter case (the default macOS volume is case-insensitive). */
function caseless(literal: string): string {
  return [...literal]
    .map((char) => {
      if (/[A-Za-z]/.test(char)) return `[${char.toLowerCase()}${char.toUpperCase()}]`;
      return /[.\-+*?^$()[\]{}|\\]/.test(char) ? `\\${char}` : char;
    })
    .join("");
}

/** The basename alternatives of a credential file, as ERE over one path segment. */
function credentialBasenamePattern(): string {
  return [exactNamePattern(), extensionNamePattern()].join("|");
}

function exactNamePattern(): string {
  return [`${caseless(CREDENTIAL_DOTENV_NAME)}[^/]*`, ...CREDENTIAL_FILE_NAMES.map(caseless)].join(
    "|"
  );
}

function extensionNamePattern(): string {
  return CREDENTIAL_EXTENSIONS.map((extension) => `[^/]*${caseless(extension)}`).join("|");
}

/** A root as an ERE prefix; a quote cannot be written in a `#"…"` literal, so it matches any character. */
function rootPattern(root: string): string {
  return root
    .split('"')
    .map((part) => escapeRegExp(part))
    .join(".");
}

/** Roots without a root nested in an earlier one; the outer rule already covers it. */
function outermost(roots: readonly string[]): string[] {
  const unique = [...new Set(roots.filter(Boolean))].sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  for (const root of unique) {
    if (!kept.some((outer) => root === outer || root.startsWith(`${outer}/`))) kept.push(root);
  }
  return kept;
}

/**
 * Directories with a credential file's name (a virtualenv called `.env`) in a
 * root and one level below it. A regex cannot tell a directory from a file;
 * these are re-allowed by exact path so the directory lists. Its files were
 * never matched, whatever the depth: the pattern ends at the name.
 */
function credentialNamedDirectories(root: string): string[] {
  const found: string[] = [];
  const list = (dir: string): string[] => {
    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && isCredentialFileName(entry.name)) {
          found.push(path.join(dir, entry.name));
        }
      }
      return entries
        .filter((entry) => entry.isDirectory() && !SCAN_SKIPPED_DIRECTORIES.has(entry.name))
        .map((entry) => path.join(dir, entry.name));
    } catch (error) {
      noteSuppressedError("credential-deny.directories", error, "probe");
      return [];
    }
  };
  for (const child of list(root)) list(child);
  return found;
}

/**
 * Seatbelt rules for the credential files under `roots`. Reads of file data
 * are denied, metadata stays (`ls -la` lists them); unlinking a match is
 * denied so a rename cannot move the file under a name the regex misses, and a
 * rename of a directory keeps the file under the same root, where the regex
 * still matches. Template names (`.env.example`) are re-allowed afterwards:
 * the last matching rule wins. A file the user widened for the chat is re-allowed
 * for reads only (writes and unlink stay as above); `replaceable` files (byte-
 * identical copies of committed ones) may also be unlinked, so a build can
 * overwrite its resource copy. Emit before the secret rules.
 */
export function buildCredentialDenyRules(
  roots: readonly string[],
  readable: ReadonlySet<string> = new Set(),
  replaceable: ReadonlySet<string> = new Set()
): string[] {
  const names = credentialBasenamePattern();
  const templates = CREDENTIAL_TEMPLATE_SUFFIXES.map(caseless).join("|");
  const rules: string[] = [];
  for (const root of outermost(roots.map(canonicalizeSandboxPath))) {
    const prefix = `^${rootPattern(root)}/(.*/)?`;
    rules.push(`(deny file-read-data (regex #"${prefix}(${names})$"))`);
    rules.push(`(deny file-write-unlink (regex #"${prefix}(${names})$"))`);
    rules.push(`(allow file-read-data (regex #"${prefix}(${names})\\.(${templates})$"))`);
    rules.push(`(allow file-write-unlink (regex #"${prefix}(${names})\\.(${templates})$"))`);
    for (const directory of credentialNamedDirectories(root)) {
      rules.push(`(allow file-read-data (literal ${escapeSeatbeltPath(directory)}))`);
    }
    // Public certificates inside dependency trees: later than the deny, so they win.
    const trees = DEPENDENCY_TREE_DIRECTORIES.map(caseless).join("|");
    rules.push(
      `(allow file-read-data (regex #"${prefix}(${trees})/(.*/)?(${extensionNamePattern()})$"))`
    );
    rules.push(
      `(allow file-write-unlink (regex #"${prefix}(${trees})/(.*/)?(${extensionNamePattern()})$"))`
    );
  }
  for (const file of [...readable].sort()) {
    rules.push(`(allow file-read-data (literal ${escapeSeatbeltPath(file)}))`);
  }
  for (const file of [...replaceable].sort()) {
    rules.push(`(allow file-write-unlink (literal ${escapeSeatbeltPath(file)}))`);
  }
  return rules;
}

function isInsideRoot(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * The canonical path of a credential file a widening may open: a real
 * credential-named file (never a template) under one of `roots`. Credential
 * folders outside the roots (~/.ssh, ~/.aws) never qualify.
 */
export function grantableCredentialFile(
  file: string,
  roots: readonly string[]
): string | undefined {
  const base = path.basename(file);
  if (!path.isAbsolute(file) || !isCredentialFileName(base) || isCredentialTemplateName(base)) {
    return undefined;
  }
  const canonical = canonicalizeSandboxPath(file);
  return roots.some((root) => isInsideRoot(canonical, canonicalizeSandboxPath(root)))
    ? canonical
    : undefined;
}

/** The widened credential files of `input` that are still grantable, canonical. */
export function widenedCredentialFiles(input: ShellSandboxProfileInput): Set<string> {
  const roots = credentialRoots(input);
  const granted = new Set<string>();
  for (const file of input.widenedCredentialFiles ?? []) {
    const canonical = grantableCredentialFile(file, roots);
    if (canonical) granted.add(canonical);
  }
  return granted;
}

/** VCS metadata and build output, then the dependency trees; no walk enters them. */
const SCAN_SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  ...DEPENDENCY_TREE_DIRECTORIES
]);

/** @provenance cap — directory entries one spawn-time scan reads before it stops. */
export const CREDENTIAL_SCAN_MAX_ENTRIES = 100_000;

interface CredentialScan {
  files: string[];
  /** Directories the walk did not finish; their credential files are unknown, so adapters close them whole. */
  unscanned: string[];
}

/**
 * Credential files present under `root` now: one bounded walk that skips
 * dependency, VCS and build-output directories (`DEFAULT_SCAN_IGNORED_DIRS`);
 * a symlink is not followed. A file created after the walk is not in the result.
 * When the entry budget ends the walk, every directory it did not enter is
 * reported in `unscanned`; the root itself never is.
 */
function scanCredentialFiles(root: string, maxEntries: number): CredentialScan {
  const found: string[] = [];
  const unscanned: string[] = [];
  const queue = [root];
  let seen = 0;
  for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("credential-deny.readdir", error, "probe");
      continue;
    }
    for (const entry of entries) {
      // Past the budget the listing in hand is still read for files (no more
      // I/O); only directories the walk will not enter are left unscanned.
      const spent = ++seen > maxEntries;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SCAN_SKIPPED_DIRECTORIES.has(entry.name)) (spent ? unscanned : queue).push(abs);
      } else if (
        entry.isFile() &&
        isCredentialFileName(entry.name) &&
        !isCredentialTemplateName(entry.name)
      ) {
        found.push(abs);
      }
    }
    if (seen > maxEntries) return { files: found, unscanned: [...unscanned, ...queue] };
  }
  return { files: found, unscanned: [] };
}

/** @provenance cap — how long a scan result serves later spawns; the walk costs ~0.4 s on a large tree. */
export const CREDENTIAL_SCAN_TTL_MS = 5_000;
/** @provenance cap — roots remembered at once. */
const CREDENTIAL_SCAN_CACHE_ROOTS = 16;

const scanCache = new Map<string, { at: number; scan: CredentialScan }>();

export function clearCredentialScanCache(): void {
  scanCache.clear();
}

function cachedScan(root: string, maxEntries: number): CredentialScan {
  const now = Date.now();
  const hit = scanCache.get(root);
  if (hit && now - hit.at < CREDENTIAL_SCAN_TTL_MS) return hit.scan;
  const scan = scanCredentialFiles(root, maxEntries);
  if (scanCache.size >= CREDENTIAL_SCAN_CACHE_ROOTS)
    scanCache.delete(scanCache.keys().next().value!);
  scanCache.set(root, { at: now, scan });
  return scan;
}

/**
 * {@link scanCredentialFiles} memoized per root for {@link CREDENTIAL_SCAN_TTL_MS}.
 * A credential file created inside that window is not masked for the commands
 * that start in it, on top of the gap every mask has for files created during
 * a run. A miss is a fresh walk.
 */
export function findCredentialFiles(
  root: string,
  maxEntries = CREDENTIAL_SCAN_MAX_ENTRIES
): string[] {
  return cachedScan(root, maxEntries).files;
}

/**
 * Directories under `root` the credential walk gave up on (entry budget): a
 * mask built from {@link findCredentialFiles} alone would leave their
 * credential files readable, so adapters deny these directories whole.
 */
export function findUnscannedCredentialDirectories(
  root: string,
  maxEntries = CREDENTIAL_SCAN_MAX_ENTRIES
): string[] {
  return cachedScan(root, maxEntries).unscanned;
}
