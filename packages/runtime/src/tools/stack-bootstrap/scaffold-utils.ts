import { AsyncLocalStorage } from "node:async_hooks";
import { lstatSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { openHarnessOwnedDir } from "../workspace-write/harness-fs.js";
import { trimEnds } from "../../utils/char-trim.js";

/**
 * Pre-write hook for every scaffold file — the executor write plane's
 * checkpoint. Scoped to one bootstrap call via AsyncLocalStorage so the many
 * stack executors need no plumbing; throwing refuses that file. The scope
 * also records what was written, so a refusal midway reports exactly the
 * files that already landed instead of claiming nothing changed.
 */
interface ScaffoldWriteScope {
  hook?: ((relPath: string) => void) | undefined;
  written: string[];
  /** Files skipped because a directory above them is a link. */
  refused: string[];
}

const scaffoldWriteScope = new AsyncLocalStorage<ScaffoldWriteScope>();

export function runWithScaffoldWriteHook<T>(
  hook: ((relPath: string) => void) | undefined,
  fn: () => Promise<T>,
  written: string[] = [],
  refused: string[] = []
): Promise<T> {
  return scaffoldWriteScope.run({ hook, written, refused }, fn);
}

/** Checkpoint a scaffold subject before writing it (no-op outside a hooked call). */
export function beforeScaffoldWrite(relPath: string): void {
  scaffoldWriteScope.getStore()?.hook?.(relPath);
}

function noteScaffoldWritten(relPath: string): void {
  scaffoldWriteScope.getStore()?.written.push(relPath);
}

export function sanitizeProjectName(dirName: string): string {
  const cleaned = trimEnds(dirName.replace(/[^a-zA-Z0-9-_]/g, "-"), "-");
  return cleaned || "app";
}

export function sanitizePythonPackageName(dirName: string): string {
  return sanitizeProjectName(dirName).toLowerCase().replace(/-/g, "_") || "app";
}

export function sanitizeRustCrateName(dirName: string): string {
  return sanitizeProjectName(dirName).toLowerCase().replace(/-/g, "_") || "app";
}

export function sanitizeGoModulePath(dirName: string): string {
  const base = sanitizeProjectName(dirName).toLowerCase();
  return `example.com/${base}`;
}

export function sanitizeSwiftModuleName(dirName: string): string {
  const raw = dirName.replace(/[^a-zA-Z0-9]/g, "");
  if (!raw) return "App";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** True when `abs` names anything, a link (even a dangling one) included. */
function entryExists(abs: string): boolean {
  return lstatSync(abs, { throwIfNoEntry: false }) !== undefined;
}

function noteScaffoldRefused(relPath: string): void {
  scaffoldWriteScope.getStore()?.refused.push(relPath);
}

/**
 * Write one scaffold file: its directories open without following a link and
 * the rename replaces whatever link sits at the name, so no template text
 * lands outside the workspace. False (and noted as refused) when a directory
 * component is a link.
 */
async function writeScaffoldFile(
  workspaceRoot: string,
  relPath: string,
  content: string | Uint8Array,
  mode?: number
): Promise<boolean> {
  try {
    const dir = await openHarnessOwnedDir(workspaceRoot, path.dirname(relPath));
    await writeFileAtomicAsync(path.join(dir, path.basename(relPath)), content, {
      durable: false,
      ...(mode !== undefined ? { mode } : {})
    });
    return true;
  } catch (error) {
    if (!/^Refusing /.test(unknownErrorMessage(error))) throw error;
    noteSuppressedError("scaffold-utils.writeScaffoldFile", error, "best-effort");
    noteScaffoldRefused(relPath);
    return false;
  }
}

export async function writeScaffoldFiles(
  workspaceRoot: string,
  files: Record<string, string>,
  options: { overwrite?: boolean } = {}
): Promise<string[]> {
  const pending = Object.entries(files).filter(
    ([relPath]) => options.overwrite || !entryExists(path.join(workspaceRoot, relPath))
  );
  // Checkpoint the whole batch before writing any of it: a refused file
  // leaves this batch untouched instead of half-written.
  for (const [relPath] of pending) beforeScaffoldWrite(relPath);
  const written: string[] = [];
  for (const [relPath, content] of pending) {
    if (!(await writeScaffoldFile(workspaceRoot, relPath, content))) continue;
    written.push(relPath);
    noteScaffoldWritten(relPath);
  }
  return written;
}

export async function writeTextFile(
  workspaceRoot: string,
  relPath: string,
  content: string,
  overwrite = false
): Promise<boolean> {
  if (entryExists(path.join(workspaceRoot, relPath)) && !overwrite) return false;
  beforeScaffoldWrite(relPath);
  if (!(await writeScaffoldFile(workspaceRoot, relPath, content))) return false;
  noteScaffoldWritten(relPath);
  return true;
}

/** Copy a template folder into the workspace file by file; existing entries (links included) stay unless `force`. */
export async function copyScaffoldTree(
  templateDir: string,
  workspaceRoot: string,
  options: { force?: boolean } = {}
): Promise<string[]> {
  const entries = await readdir(templateDir, { recursive: true, withFileTypes: true });
  const written: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const relPath = path.relative(templateDir, path.join(entry.parentPath, entry.name));
    if (!options.force && entryExists(path.join(workspaceRoot, relPath))) continue;
    beforeScaffoldWrite(relPath);
    const source = path.join(templateDir, relPath);
    const bytes = await readFile(source);
    const { mode } = await stat(source);
    if (!(await writeScaffoldFile(workspaceRoot, relPath, bytes, mode & 0o777))) continue;
    written.push(relPath);
    noteScaffoldWritten(relPath);
  }
  return written;
}
