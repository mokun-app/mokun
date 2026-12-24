/**
 * The secret stores the Windows sandbox may not read (credential folders,
 * browser profiles, shell history, Mokun's own secrets) are lasting stores,
 * not a session's choice. As session read-denies, srt-win writes them on every
 * session start and revokes them as orphans after the last runtime died: an
 * ACE on a browser profile propagates through its whole tree, about 80 s on a
 * plain restart. Recorded once as exclusions of the profile read grant
 * (`srt-win profile grant --exclude`), they hold in every session at no cost;
 * the session keeps a read-deny only for what is not recorded.
 *
 * A store inside (or above) a toolchain write root stays a session deny: the
 * library forgets a kept write root an exclusion reaches, and a session that
 * asks for it is refused. Mokun's own state files join them (`mokunStateFiles`).
 */

import { existsSync, lstatSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { isAtomicTempSibling } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { clearEmptyFilesAt } from "../../utils/misplaced-file.js";
import { resolveMokunStateProtection, resolveSandboxSecretDenyPaths } from "./cache-paths.js";
import { trimTrailing } from "../../utils/char-trim.js";

type SrtModule = typeof import("@anthropic-ai/sandbox-runtime");

export type ProfileExclusionModules = Pick<
  SrtModule,
  "getWindowsProfileReadStatusAsync" | "grantWindowsProfileRead"
>;

type SrtWinSpawn = { exe: string; prependArgs: readonly string[] };

function normalized(target: string): string {
  return trimTrailing(path.win32.normalize(target), "\\/").toLowerCase();
}

function contains(outer: string, inner: string): boolean {
  return inner === outer || inner.startsWith(`${outer}\\`);
}

/** Every secret store no sandboxed command reads. */
export function secretDenyReadPaths(): string[] {
  const secrets = resolveSandboxSecretDenyPaths();
  return [...secrets.directories, ...secrets.files];
}

/**
 * The session's own secret denies: what the profile grant has not recorded. srt-win creates a
 * missing target to carry its deny, an empty file unless the path ends in a separator; a file in
 * the place of `.ssh` or Mokun's secrets would keep their owner from ever creating the directory.
 */
export function sessionSecretDenies(recorded: ReadonlySet<string>): string[] {
  const { directories, files } = resolveSandboxSecretDenyPaths();
  const open = (target: string): boolean => !recorded.has(target);
  return [
    ...directories.filter(open).map((directory) => `${directory}${path.sep}`),
    ...files.filter(open)
  ];
}

/** Before the grant and the denies: an empty file in the place of a secret directory goes. */
export function clearMisplacedSecretFiles(): void {
  if (process.platform === "win32") clearEmptyFilesAt(resolveSandboxSecretDenyPaths().directories);
}

/**
 * The secrets that can be recorded as profile exclusions, relative to the
 * profile: inside it, and neither inside nor above a toolchain write root.
 */
export function lastingSecretExclusions(
  home: string,
  secrets: readonly string[],
  writeRoots: readonly string[]
): string[] {
  const profile = normalized(home);
  const roots = writeRoots.map(normalized);
  const relative = secrets
    .filter((secret) => {
      const target = normalized(secret);
      return (
        target !== profile &&
        contains(profile, target) &&
        !roots.some((root) => contains(root, target) || contains(target, root))
      );
    })
    .map((secret) => path.win32.relative(home, secret));
  return [...new Set(relative)];
}

/** Whether `relative` is one of the recorded exclusions or lies inside one. */
export function isRecordedExclusion(relative: string, recorded: readonly string[]): boolean {
  const target = normalized(relative);
  return recorded.some((entry) => contains(normalized(entry), target));
}

/**
 * Refresh a current profile read grant, recording the lasting secret stores
 * with it where they are not yet, and return the absolute paths now recorded.
 *
 * The grant is a snapshot: inside a container (the profile root, `AppData\Local`,
 * …) srt-win grants each child it found, so a folder created since (an R
 * library, a Python install) or a file replaced by rename (`.gitconfig` after
 * `git config --global`) stays unreadable to the sandbox account until the
 * grant walks again. An unchanged walk takes about 0.1 s. While another
 * runtime's session is live the walk is refused and the recorded grant holds
 * as it is. Empty, so every secret stays a session deny, without a current grant.
 */
export async function refreshProfileGrant(
  modules: ProfileExclusionModules,
  srtWin: SrtWinSpawn,
  secrets: readonly string[],
  writeRoots: readonly string[],
  home: string = os.homedir()
): Promise<Set<string>> {
  const wanted = lastingSecretExclusions(home, secrets, writeRoots);
  try {
    let status = await modules.getWindowsProfileReadStatusAsync({ srtWin });
    if (status.state !== "current") return new Set();
    const missing = wanted.filter((rel) => !isRecordedExclusion(rel, status.extraExclusions));
    const started = Date.now();
    try {
      await modules.grantWindowsProfileRead({
        srtWin,
        ...(missing.length > 0 ? { exclude: missing } : {})
      });
      console.warn(
        `[shell-sandbox] profile grant refreshed in ${Date.now() - started} ms (${missing.length} secret store(s) recorded)`
      );
      status = await modules.getWindowsProfileReadStatusAsync({ srtWin });
    } catch (error) {
      noteSuppressedError("windows-secret-exclusions.refreshProfileGrant", error, "best-effort");
    }
    const recorded = status.extraExclusions;
    return new Set(
      secrets.filter((secret) => {
        const rel = path.win32.relative(home, secret);
        return wanted.includes(rel) && isRecordedExclusion(rel, recorded);
      })
    );
  } catch (error) {
    console.warn("[shell-sandbox] secret stores stay session denies:", error);
    return new Set();
  }
}

/**
 * The files directly inside Mokun's state directories that no sandboxed command
 * reads (the stores: MCP config, provider settings, memory database, models).
 * They are recorded with the profile grant instead of stamped per spawn: the
 * runtime replaces them by rename while a background command still holds its
 * deny, and srt-win refuses to stamp a replaced file again, failing every
 * later command. A file created later in these directories is not granted at
 * all. Directories stay per-spawn denies: a write root may appear inside one.
 */
export function mokunStateFiles(writable: readonly string[]): string[] {
  const state = resolveMokunStateProtection(writable);
  return state.directories.flatMap((dir) => {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !isAtomicTempSibling(entry.name))
      .map((entry) => path.join(dir, entry.name))
      .filter(
        (file) =>
          !state.readableInside.some(
            (root) =>
              file === root || file.toLowerCase().startsWith(`${root.toLowerCase()}${path.sep}`)
          )
      );
  });
}

/** The per-spawn denies left once the recorded ones and the files nothing granted are dropped. */
export function withoutRecorded(
  denies: { denyRead: string[]; denyWrite: string[] },
  current: { recorded: ReadonlySet<string>; ungrantedFilesIn: readonly string[] }
): { denyRead: string[]; denyWrite: string[] } {
  const stamped = (target: string): boolean =>
    !current.recorded.has(target) &&
    !(
      current.ungrantedFilesIn.includes(path.dirname(target)) &&
      lstatSync(target, { throwIfNoEntry: false })?.isFile() === true
    );
  return {
    denyRead: denies.denyRead.filter(stamped),
    denyWrite: denies.denyWrite.filter(stamped)
  };
}
