/**
 * Chat-mode working folder — one user-chosen directory per session with
 * read/write, Cowork-style. Not a second workspace root: chat storage stays
 * the project, this folder is an extra sandbox root the model may work in.
 *
 * Writes to artifacts/ / skill_output/ / uploads/ stay on those reserved
 * trees. Unreserved relative paths resolve inside the working folder.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripWindowsVerbatimPrefix } from "@mokun/core";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

export function normalizeWorkingFolderPath(raw: string): string {
  const trimmed = stripWindowsVerbatimPrefix(raw.trim());
  if (!trimmed) return "";
  const expanded = trimmed.startsWith("~/") ? path.join(os.homedir(), trimmed.slice(2)) : trimmed;
  return trimTrailing(path.resolve(expanded), "/");
}

/** True when `candidate` is the folder or a path inside it. */
export function isInsideWorkingFolder(candidate: string, folder: string): boolean {
  const abs = normalizeWorkingFolderPath(candidate);
  const root = normalizeWorkingFolderPath(folder);
  if (!abs || !root) return false;
  return abs === root || abs.startsWith(root + path.sep);
}

const UNIX_FORBIDDEN_PREFIXES = [
  "/system",
  "/usr",
  "/bin",
  "/sbin",
  "/etc",
  "/private",
  "/applications",
  "/library",
  "/dev",
  "/proc",
  "/var",
  "/boot",
  "/sys",
  "/run",
  "/lib",
  "/lib32",
  "/lib64",
  // Package-manager prefixes: their bin folders are on the login PATH. The rest
  // of /opt holds ordinary project and application folders and stays grantable.
  "/opt/homebrew",
  "/opt/local"
];

/** Folders that hold every user's home: granting one exposes the dotfiles of each. */
const UNIX_HOME_PARENTS = ["/users", "/home"];

/** macOS's shared folder sits beside the homes but is no one's home. */
const UNIX_SHARED_HOME_FOLDER = "/users/shared";

/**
 * Any user's own home folder (`/home/alice`, `/Users/alice`, root's `/root`),
 * not only the current user's: a grant on it is as broad as granting this
 * user's home. Folders inside a home are ordinary grants.
 */
function isUserHomeFolder(lower: string): boolean {
  if (lower === "/root") return true;
  return UNIX_HOME_PARENTS.includes(path.posix.dirname(lower)) && lower !== UNIX_SHARED_HOME_FOLDER;
}

/** User-writable trees that sit under otherwise-forbidden prefixes (macOS). */
const UNIX_ALLOWED_UNDER_FORBIDDEN = [
  "/var/folders/",
  "/private/var/folders/",
  "/tmp/",
  "/private/tmp/"
];

function isForbiddenWorkingFolder(abs: string): string | null {
  if (!abs || abs === path.parse(abs).root) {
    return "Pick a project folder, not the filesystem root.";
  }
  if (homeDirs().includes(abs)) {
    return "Home is too broad — pick a dedicated working folder.";
  }
  const lower = abs.toLowerCase();
  if (process.platform !== "win32") {
    if (UNIX_HOME_PARENTS.includes(lower) || isUserHomeFolder(lower)) {
      return "Home is too broad — pick a dedicated working folder.";
    }
    if (UNIX_ALLOWED_UNDER_FORBIDDEN.some((prefix) => lower.startsWith(prefix))) {
      return null;
    }
    for (const prefix of UNIX_FORBIDDEN_PREFIXES) {
      if (lower === prefix || lower.startsWith(`${prefix}/`)) {
        return "That system folder cannot be used as a working folder.";
      }
    }
  } else if (
    /^[a-z]:\\(?:windows|program files(?: \(x86\))?|programdata)(?:\\|$)/i.test(abs) ||
    /^[a-z]:\\$/i.test(abs)
  ) {
    return "That system folder cannot be used as a working folder.";
  } else if (/^[a-z]:\\users$/i.test(abs)) {
    return "Home is too broad — pick a dedicated working folder.";
  }
  return null;
}

/** The home directory as configured and where it really lives (a symlinked home matches either). */
function homeDirs(): string[] {
  const home = path.resolve(os.homedir());
  try {
    return [home, realpathSync(home)];
  } catch (error) {
    noteSuppressedError("chat-working-folder-policy.homeDirs", error, "probe");
    return [home];
  }
}

/** Judges the path as given and where it really lands, so a symlink cannot smuggle in a forbidden folder. */
function forbiddenWorkingFolderReason(abs: string): string | null {
  const direct = isForbiddenWorkingFolder(abs);
  if (direct) return direct;
  try {
    const real = realpathSync(abs);
    return real === abs ? null : isForbiddenWorkingFolder(real);
  } catch (error) {
    noteSuppressedError("chat-working-folder-policy.realpath", error, "probe");
    return null;
  }
}

export interface WorkingFolderGrantResult {
  ok: true;
  path: string;
}

export interface WorkingFolderGrantError {
  ok: false;
  error: string;
}

/** Validate a single directory grant. Callers persist the returned path. */
export function validateWorkingFolderGrant(
  raw: string | null | undefined
): WorkingFolderGrantResult | WorkingFolderGrantError {
  if (raw == null || !String(raw).trim()) {
    return { ok: false, error: "A folder path is required." };
  }
  const abs = normalizeWorkingFolderPath(raw);
  const forbidden = forbiddenWorkingFolderReason(abs);
  if (forbidden) return { ok: false, error: forbidden };
  try {
    if (!existsSync(abs) || !statSync(abs).isDirectory()) {
      return { ok: false, error: "That path is not an existing folder." };
    }
  } catch {
    return { ok: false, error: "That path is not an existing folder." };
  }
  return { ok: true, path: abs };
}
