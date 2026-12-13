/**
 * Runtime-side (host, unsandboxed) access to paths below a workspace that a
 * cloned repository or the sandboxed shell controls. A symlink planted at
 * `.mokun`, `.mokun/downloads` or `DESIGN.md` would otherwise send a runtime
 * write or a prompt-context read outside the workspace.
 *
 *  - {@link openHarnessOwnedDir}: the only way the runtime creates or enters a
 *    directory it owns below a workspace.
 *  - {@link appendHarnessOwnedFile}: the only way the runtime appends to a file
 *    below a workspace (whole-file writes use `writeFileAtomic*`, whose rename
 *    replaces a planted link instead of following it).
 *  - {@link readPlainWorkspaceFile}: the only way a workspace file is loaded
 *    into a prompt or copied by the runtime without a tool call.
 */

import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  writeSync,
  type Stats
} from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";

import { isCredentialFilePath } from "../../replay/redaction.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const segmentsOf = (rel: string): string[] =>
  rel.split(/[\\/]+/).filter((part) => part && part !== ".");

const isInside = (realRoot: string, target: string): boolean => {
  const relative = path.relative(realRoot, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

function refuseEscape(rel: string, why: string): never {
  throw new Error(`Refusing ${rel}: ${why}.`);
}

/**
 * The absolute path of `<root>/<rel>`, created when missing. Every component
 * below `root` is `lstat`-ed: a symlink (or a non-directory) is refused and
 * missing components are made one at a time, so no link is ever followed.
 * The root is the caller's own workspace (created when missing); an empty path
 * (`.`) is the root itself. Throws when the path cannot
 * be a plain directory inside the workspace.
 */
export function openHarnessOwnedDirSync(
  root: string,
  rel: string,
  options: { mode?: number } = {}
): string {
  const parts = segmentsOf(rel);
  if (parts.includes("..")) refuseEscape(rel, "not a path below the workspace");
  mkdirSync(root, { recursive: true });
  const realRoot = realpathSync(root);
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    let stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) {
      try {
        mkdirSync(current, { mode: options.mode ?? 0o755 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      stat = lstatSync(current);
    }
    if (stat.isSymbolicLink()) refuseEscape(rel, "a component is a symbolic link");
    if (!stat.isDirectory()) refuseEscape(rel, "a component is not a directory");
  }
  if (!isInside(realRoot, realpathSync(current)))
    refuseEscape(rel, "it resolves outside the workspace");
  return current;
}

export function openHarnessOwnedDir(
  root: string,
  rel: string,
  options: { mode?: number } = {}
): Promise<string> {
  return new Promise((resolve) => resolve(openHarnessOwnedDirSync(root, rel, options)));
}

/**
 * Creates the folder of a write target that was already resolved and validated:
 * below the workspace root without following links, inside a write grant (the
 * user's own folder outside the root) as a plain recursive make.
 */
export async function openValidatedOutputDir(
  workspaceRoot: string,
  outputAbs: string
): Promise<void> {
  const dir = path.dirname(outputAbs);
  const rel = path.relative(workspaceRoot, dir);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    await fsp.mkdir(dir, { recursive: true });
    return;
  }
  await openHarnessOwnedDir(workspaceRoot, rel.split(path.sep).join("/"));
}

const APPEND_FLAGS =
  constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;
/**
 * Mode of a log the append creates.
 * @provenance design
 */
const APPEND_MODE = 0o644;

function refuseNonRegular(file: string): never {
  throw new Error(`Refusing ${file}: not a plain file.`);
}

/** Append `text` to `file`; a symbolic link or non-regular file in its place is refused. */
export function appendHarnessOwnedFileSync(file: string, text: string): void {
  const fd = openSync(file, APPEND_FLAGS, APPEND_MODE);
  try {
    if (!fstatSync(fd).isFile()) refuseNonRegular(file);
    const bytes = Buffer.from(text, "utf8");
    for (let offset = 0; offset < bytes.length; ) offset += writeSync(fd, bytes, offset);
  } finally {
    closeSync(fd);
  }
}

export async function appendHarnessOwnedFile(file: string, text: string): Promise<void> {
  const handle = await fsp.open(file, APPEND_FLAGS, APPEND_MODE);
  try {
    if (!(await handle.stat()).isFile()) refuseNonRegular(file);
    await handle.appendFile(text, "utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Install roots a link below the workspace may also resolve into (the user's
 * own skill and command dirs, which are linked on purpose). Lazy: the list is
 * built only when a link actually leaves the workspace.
 */
export type LinkRoots = readonly string[] | (() => readonly string[]);

function installRootOf(real: string, linkRoots: LinkRoots): string | undefined {
  for (const candidate of typeof linkRoots === "function" ? linkRoots() : linkRoots) {
    try {
      const realCandidate = realpathSync(candidate);
      if (isInside(realCandidate, real)) return realCandidate;
    } catch (error) {
      noteSuppressedError("harness-fs.installRoot", error, "probe");
    }
  }
  return undefined;
}

const warnedRefusals = new Set<string>();

/** One console line per refused file, so a link out of the workspace is not silent. */
export function warnHarnessRefusal(tag: string, filePath: string, what: string): void {
  if (warnedRefusals.has(filePath)) return;
  warnedRefusals.add(filePath);
  console.warn(
    `[${tag}] ${what} ${filePath} links outside the project or is a credential file; not loaded`
  );
}

export type PlainFileRead =
  | { ok: true; text: string; stat: Stats }
  | { ok: false; reason: "missing" | "refused" | "too-large" };

/**
 * `<root>/<rel>` as text when it is a regular file inside the workspace and not
 * a credential file. A link is followed only when its target also lies inside
 * the workspace (`AGENTS.md` -> `CLAUDE.md`) and is no credential file either.
 * The descriptor is opened without following a final link and the size is read
 * from it, so a swap after the check cannot widen the read. A hard link to a
 * secret cannot be planted: Seatbelt refuses link(2) without write rights on
 * the source, bwrap mounts the workspace apart from masked paths, and the
 * Windows sandbox account has no rights on the user's files.
 */
export function readPlainWorkspaceFile(
  root: string,
  rel: string,
  maxBytes: number,
  linkRoots: LinkRoots = []
): PlainFileRead {
  const parts = segmentsOf(rel);
  if (parts.length === 0 || parts.includes("..")) return { ok: false, reason: "refused" };
  const file = path.join(root, ...parts);
  let real: string;
  try {
    if (!lstatSync(file, { throwIfNoEntry: false })) return { ok: false, reason: "missing" };
    const realRoot = realpathSync(root);
    real = realpathSync(file);
    const anchor = isInside(realRoot, real) ? realRoot : installRootOf(real, linkRoots);
    if (anchor === undefined) return { ok: false, reason: "refused" };
    if (
      isCredentialFilePath(parts.join("/")) ||
      isCredentialFilePath(path.relative(anchor, real))
    ) {
      return { ok: false, reason: "refused" };
    }
  } catch (error) {
    noteSuppressedError("harness-fs.resolve", error, "probe");
    return { ok: false, reason: "refused" };
  }
  let fd: number;
  try {
    fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    noteSuppressedError("harness-fs.open", error, "probe");
    return { ok: false, reason: "refused" };
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { ok: false, reason: "refused" };
    if (stat.size > maxBytes) return { ok: false, reason: "too-large" };
    const buffer = Buffer.alloc(stat.size);
    let read = 0;
    while (read < buffer.length) {
      const n = readSync(fd, buffer, read, buffer.length - read, read);
      if (n === 0) break;
      read += n;
    }
    return { ok: true, text: buffer.subarray(0, read).toString("utf8"), stat };
  } finally {
    closeSync(fd);
  }
}

/**
 * Largest harness-owned `.mokun` file the runtime reads back.
 * @provenance cap
 */
export const HARNESS_FILE_MAX_BYTES = 16 * 1024 * 1024;

/**
 * Text of a harness-owned file below a workspace, or null when it is missing,
 * a link out of the workspace, a credential file or too large. Every host-side
 * reader of a `.mokun/...` file uses this: the directory is repo-controlled, so
 * a plain read would follow a planted link into the prompt.
 */
export function readHarnessOwnedText(
  root: string,
  rel: string,
  maxBytes: number = HARNESS_FILE_MAX_BYTES
): string | null {
  const read = readPlainWorkspaceFile(root, rel, maxBytes);
  if (!read.ok && read.reason === "too-large") {
    const where = path.join(root, rel);
    noteSuppressedError(
      `harness-fs.too-large ${where}`,
      new Error(`${where} exceeds ${maxBytes} bytes; it reads as missing and is rebuilt`)
    );
  }
  return read.ok ? read.text : null;
}

/**
 * {@link readHarnessOwnedText} for an absolute `file` that belongs to the folder
 * `anchorDir` (a sidecar beside its artifact). A file outside the anchor is
 * confined to its own folder.
 */
export function readHarnessOwnedTextBeside(
  file: string,
  anchorDir: string,
  maxBytes: number = HARNESS_FILE_MAX_BYTES
): string | null {
  const inside = isInside(path.resolve(anchorDir), path.resolve(file));
  const root = inside ? anchorDir : path.dirname(file);
  return readHarnessOwnedText(root, path.relative(root, file), maxBytes);
}
