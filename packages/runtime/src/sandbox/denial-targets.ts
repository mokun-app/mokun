/**
 * What a denial line names: credential files, git repository folders, held
 * sockets, read-only project documents and toolchain homes, plus the facts a
 * chat's user can widen the sandbox by.
 */
import path from "node:path";
import { isCredentialFileName, isCredentialTemplateName } from "../utils/redaction.js";
import type { SandboxWidening, ReadOnlyDocument } from "./types.js";
import { grantableCredentialFile } from "./credential-deny.js";
import { statSync } from "node:fs";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { holdsGitRepository } from "./nested-repositories.js";
import { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";
import { R_LIBRARY_NOT_WRITABLE } from "./denial-signatures.js";

const DENIAL_LINE_RE =
  /operation not permitted|permission denied|access is denied|\bEPERM\b|\bEACCES\b/i;

/**
 * The credential files a denial line names (`cat: .env: Operation not
 * permitted`, `open '/app/.env'`), by file name alone, as the output spells
 * them. The sandbox closes credential files to the shell whatever the command
 * is spelled like, so a program that needs its `.env` fails with exactly this.
 */
export function deniedCredentialFiles(output: string): string[] {
  const found = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    if (!DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      const base = token.split(/[\\/]/).pop() ?? "";
      if (isCredentialFileName(base) && !isCredentialTemplateName(base)) found.add(token);
    }
  }
  return [...found];
}

export function deniedCredentialFile(output: string): string | undefined {
  return deniedCredentialFiles(output)[0];
}

/**
 * What a denial named, as facts a chat's user can widen the sandbox by: the
 * credential files it lists (resolved against `cwd`, existing, inside `roots`),
 * and the hosts the registry proxy refused. A credential folder outside the
 * roots (~/.ssh) is never a fact: no widening opens it.
 */
export function sandboxDenialFacts(input: {
  output: string;
  cwd: string | undefined;
  roots: readonly string[];
  refusedHosts?: readonly string[];
}): SandboxWidening {
  const credentialFiles = new Set<string>();
  for (const token of deniedCredentialFiles(input.output)) {
    const absolute = path.resolve(input.cwd ?? input.roots[0] ?? ".", token);
    const file = grantableCredentialFile(absolute, input.roots);
    if (file && isExistingFile(file)) credentialFiles.add(file);
  }
  return { credentialFiles: [...credentialFiles], hosts: [...(input.refusedHosts ?? [])] };
}

function isExistingFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch (error) {
    noteSuppressedError("denial-signatures.isExistingFile", error, "probe");
    return false;
  }
}

/**
 * The first folder a denial line names that holds a git repository, resolved
 * against `cwd`. The Seatbelt profile keeps such a folder (and its parents up
 * to the workspace) in place so a repository's hooks and config cannot be moved
 * aside and recreated; a `mv` / `rm -r` of it fails with a bare EPERM.
 */
export function deniedRepositoryFolder(output: string, cwd: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    if (!DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      if (!token || DENIAL_LINE_RE.test(token)) continue;
      const target = path.resolve(cwd, token);
      try {
        if (statSync(target).isDirectory() && holdsGitRepository(target)) return token;
      } catch (error) {
        noteSuppressedError("denial-signatures.deniedRepositoryFolder", error, "probe");
      }
    }
  }
  return undefined;
}

/** A rename or unlink, the operations a pin refuses, as `mv`, `rm` and a syscall error print it. */
const MOVE_OR_REMOVE_LINE = /^(?:mv|rm|rmdir): |\b(?:rename|unlink|rmdir) '/;
/** Node names the refused syscall; any other one is nothing a pin does. */
const SYSCALL_ERROR_LINE = /\bE(?:PERM|ACCES): [^,\n]+, [a-z]+ '/;

/**
 * The held sockets behind the pinned paths a denial line names. `pinned` holds
 * each socket and every folder above it, so a denied `mv` or `rm` of a folder
 * names one of them, and the sockets are the pinned paths with none below.
 * `certain` when a line says it was a move or removal; a line that names only
 * the path leaves the pin one possible cause.
 */
export function deniedSocketPaths(
  output: string,
  cwd: string | undefined,
  pinned: readonly string[]
): { sockets: string[]; certain: boolean } {
  const sockets = pinned.filter((at) => !pinned.some((other) => other.startsWith(`${at}/`)));
  const held = new Set<string>();
  let certain = false;
  for (const line of output.split(/\r?\n/)) {
    if (!FILESYSTEM_DENIAL_LINE_RE.test(line)) continue;
    const moved = MOVE_OR_REMOVE_LINE.test(line);
    if (!moved && SYSCALL_ERROR_LINE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      if (!token || (!cwd && !path.isAbsolute(token))) continue;
      const target = canonicalizeSandboxPath(path.resolve(cwd ?? "/", token));
      if (!pinned.includes(target)) continue;
      certain ||= moved;
      for (const socket of sockets) {
        if (socket === target || socket.startsWith(`${target}/`)) held.add(socket);
      }
    }
  }
  return { sockets: [...held], certain };
}

/**
 * The project documents a denial line names, by path or, for a relative
 * spelling, by resolving against `cwd`. The sandbox keeps them read-only
 * inside the folder that holds them, so the failure is the same bare EPERM as
 * any other denial; the model must learn which file it was.
 */
export function deniedReadOnlyDocuments(
  output: string,
  cwd: string | undefined,
  documents: readonly ReadOnlyDocument[]
): ReadOnlyDocument[] {
  const found = new Set<ReadOnlyDocument>();
  for (const line of output.split(/\r?\n/)) {
    if (!FILESYSTEM_DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      if (!token) continue;
      const target = cwd ? path.resolve(cwd, token) : path.resolve(token);
      for (const document of documents) {
        if (target === path.resolve(document.path)) found.add(document);
      }
    }
  }
  return [...found];
}

/**
 * Toolchain homes the shell may not write (`resolveToolchainCachePaths` names
 * why), keyed on the denied PATH in the output, with the setting that moves
 * that state into the workspace and needs no escalate.
 */
const TOOL_HOME_FIXES: readonly { home: RegExp; fix: string; denial?: RegExp }[] = [
  {
    home: /[\\/]\.cache[\\/]node[\\/]corepack(?:[\\/]|$)/,
    fix: "set `COREPACK_HOME` to a folder in the workspace"
  },
  {
    home: /[\\/]\.local[\\/]share[\\/]uv[\\/]python(?:[\\/]|$)/,
    fix: "set `UV_PYTHON_INSTALL_DIR` to a folder in the workspace"
  },
  {
    home: /[\\/]ms-playwright(?:[\\/]|$)/,
    fix: "set `PLAYWRIGHT_BROWSERS_PATH` to a folder in the workspace"
  },
  {
    home: /[\\/]pypoetry[\\/]virtualenvs(?:[\\/]|$)/,
    fix: "set `POETRY_VIRTUALENVS_IN_PROJECT=1` so the environment is created in the project"
  },
  {
    home: /[\\/](?:\.gem|\.local[\\/]share[\\/]gem|Library[\\/]Ruby[\\/]Gems)(?:[\\/]|$)/,
    fix: "install into the project with `BUNDLE_PATH=vendor/bundle` (or `bundle config set --local path vendor/bundle`)"
  },
  {
    // R's user library (Windows `AppData/Local/R/win-library/<ver>`, macOS
    // `Library/R/<arch>/<ver>/library`, Linux `R/<platform>-library/<ver>`) is
    // closed on purpose: what is installed there runs later outside the sandbox.
    home: /[\\/](?:AppData[\\/]Local[\\/]R[\\/]win-library|Library[\\/]R[\\/](?:[^\\/]+[\\/])?\d[\d.]*[\\/]library|R[\\/][\w.-]+-library)(?:[\\/]|$)/,
    denial: R_LIBRARY_NOT_WRITABLE,
    fix: "install into a project library (`renv::init()`, then `renv::install(...)`), or set `R_LIBS_USER` to a folder in the workspace and create that folder first (R ignores a missing one)"
  }
];
export const FILESYSTEM_DENIAL_LINE_RE =
  /operation not permitted|permission denied|read-only file system|\bEROFS\b|\bEPERM\b|\bEACCES\b|don't have write permissions/i;

export function deniedToolHomeFixes(output: string): string[] {
  const fixes = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const denied = FILESYSTEM_DENIAL_LINE_RE.test(line);
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      for (const entry of TOOL_HOME_FIXES) {
        if ((denied || entry.denial?.test(line)) && entry.home.test(token)) fixes.add(entry.fix);
      }
    }
  }
  return [...fixes];
}
