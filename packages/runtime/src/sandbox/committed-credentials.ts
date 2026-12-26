/**
 * Credential files a repository tracks unchanged, readable by the sandboxed
 * shell. Its own module: host git reaches the sandbox spawn plan, which loads
 * the credential rules, so `credential-deny.ts` must not import it.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { isCredentialFileName, isCredentialTemplateName } from "../utils/redaction.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostGitSync } from "../workspace/host-git.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { credentialRoots, widenedCredentialFiles } from "./credential-deny.js";
import type { ShellSandboxProfileInput } from "./types.js";

/** @provenance cap — roots remembered at once. */
const COMMITTED_SCAN_CACHE_ROOTS = 16;
/** @provenance cap — how long one root's committed-credential listing serves later spawns. */
const COMMITTED_SCAN_TTL_MS = 5_000;
/** @provenance cap — a git listing slower than this counts as none (the files stay closed). */
const COMMITTED_SCAN_TIMEOUT_MS = 2_000;
/** @provenance cap — copies compared per root; a build output holds a handful. */
const COPY_SCAN_MAX_FILES = 64;
/** @provenance cap — larger candidates are not read to compare (fixtures are small). */
const COPY_COMPARE_MAX_BYTES = 1_048_576;
const committedCache = new Map<string, { at: number; files: string[]; copies: string[] }>();

function gitPaths(root: string, args: readonly string[]): string[] {
  const out = hostGitSync(["ls-files", "-z", ...args], {
    cwd: root,
    timeout: COMMITTED_SCAN_TIMEOUT_MS
  });
  return out.split("\0").filter(Boolean);
}

/**
 * Credential-named files the repository at `root` tracks, unchanged against
 * the index: their content is in the repository already (`git show` prints
 * it), so closing them only breaks the tools that load them (a test runner
 * reading a committed `.env.test`). A locally edited copy may hold a secret
 * that never left the machine and stays closed, like every untracked file.
 */
export function committedCredentialFiles(root: string): string[] {
  const now = Date.now();
  const hit = committedCache.get(root);
  if (hit && now - hit.at < COMMITTED_SCAN_TTL_MS) return hit.files;
  let files: string[] = [];
  let copies: string[] = [];
  try {
    const changed = new Set(gitPaths(root, ["--modified", "--deleted"]));
    files = gitPaths(root, ["--cached"])
      .filter((rel) => !changed.has(rel))
      .filter((rel) => {
        const base = path.posix.basename(rel);
        return isCredentialFileName(base) && !isCredentialTemplateName(base);
      })
      .map((rel) => canonicalizeSandboxPath(path.join(root, rel)));
    copies = identicalUntrackedCopies(root, files);
  } catch (error) {
    noteSuppressedError("committed-credentials.committed", error, "probe");
  }
  committedCache.set(root, { at: now, files, copies });
  if (committedCache.size > COMMITTED_SCAN_CACHE_ROOTS) {
    committedCache.delete(committedCache.keys().next().value!);
  }
  return files;
}

/**
 * Untracked files under `root` that are byte-identical copies of a committed
 * credential file — a build's resource copy (`target/test-classes/…/server.pfx`).
 * They hold nothing the repository does not, so reading or replacing them leaks
 * nothing; any other file of such a name, wherever it sits, stays closed.
 */
function identicalUntrackedCopies(root: string, committed: readonly string[]): string[] {
  if (committed.length === 0) return [];
  const byName = new Map<string, Buffer[]>();
  for (const file of committed) {
    const content = smallFile(file);
    if (!content) continue;
    const name = path.basename(file);
    byName.set(name, [...(byName.get(name) ?? []), content]);
  }
  if (byName.size === 0) return [];
  const specs = [...byName.keys()].map((name) => `:(glob)**/${name}`);
  const candidates = [
    ...gitPaths(root, ["--others", "--exclude-standard", "--", ...specs]),
    ...gitPaths(root, ["--others", "--ignored", "--exclude-standard", "--", ...specs])
  ].slice(0, COPY_SCAN_MAX_FILES);
  const copies: string[] = [];
  for (const rel of candidates) {
    const file = path.join(root, rel);
    const content = smallFile(file);
    const originals = byName.get(path.basename(rel)) ?? [];
    if (content && originals.some((original) => original.equals(content))) {
      copies.push(canonicalizeSandboxPath(file));
    }
  }
  return copies;
}

function smallFile(file: string): Buffer | undefined {
  try {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > COPY_COMPARE_MAX_BYTES) return undefined;
    return readFileSync(file);
  } catch (error) {
    noteSuppressedError("committed-credentials.smallFile", error, "probe");
    return undefined;
  }
}

/** Identical copies of committed credential files under `root` (cached with the committed listing). */
export function committedCredentialCopies(root: string): string[] {
  committedCredentialFiles(root);
  return committedCache.get(root)?.copies ?? [];
}

/** What the shell may read among the credential files: the chat's widenings, the committed ones and their copies. */
export function readableCredentialFiles(input: ShellSandboxProfileInput): Set<string> {
  const readable = widenedCredentialFiles(input);
  for (const root of credentialRoots(input)) {
    for (const file of committedCredentialFiles(path.resolve(root))) readable.add(file);
    for (const file of committedCredentialCopies(path.resolve(root))) readable.add(file);
  }
  return readable;
}

/** Credential-named files the shell may replace: the identical copies, which a build overwrites. */
export function replaceableCredentialFiles(input: ShellSandboxProfileInput): Set<string> {
  const replaceable = new Set<string>();
  for (const root of credentialRoots(input)) {
    for (const file of committedCredentialCopies(path.resolve(root))) replaceable.add(file);
  }
  return replaceable;
}

export function clearCommittedCredentialCache(): void {
  committedCache.clear();
}
