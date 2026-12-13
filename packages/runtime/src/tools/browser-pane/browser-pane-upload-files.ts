/**
 * Which local files the agent may send through a page's file input. A file
 * leaves the machine to whatever site the page belongs to, so the rules are
 * the read grants (the workspace and granted folders, `LocalFileResolver`)
 * plus refusals by structure: credential files (dotenv, keys, `.ssh`, `.aws`
 * — `isCredentialFilePath`), the runtime's own secret stores, anything that is
 * not one plain file (a link, a file with several hard links, a directory) and
 * a total over `BROWSER_UPLOAD_MAX_BYTES`.
 */

import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { isCredentialFilePath } from "../../replay/redaction.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isSandboxSecretPath } from "../shell-sandbox/cache-paths.js";
import type { LocalFileResolver } from "./browser-pane-local-files.js";

/**
 * Most bytes one upload sends in total.
 * @provenance cap
 */
export const BROWSER_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Most files one upload names.
 * @provenance cap
 */
export const BROWSER_UPLOAD_MAX_FILES = 20;

export type VettedUpload =
  | { ok: true; files: string[]; bytes: number }
  | { ok: false; error: string };

function refuse(error: string): { ok: false; error: string } {
  return { ok: false, error: `${error} Nothing was uploaded.` };
}

async function vetOne(
  requested: string,
  resolve: LocalFileResolver
): Promise<{ file: string; bytes: number } | string> {
  const name = path.basename(requested);
  const granted = resolve(requested);
  if (!granted) return `${name} is not a file in the workspace or a granted folder.`;
  let real: string;
  let root: string;
  try {
    real = await realpath(granted.path);
    root = await realpath(granted.root);
  } catch (error) {
    noteSuppressedError("browser-pane-upload-files.realpath", error, "probe");
    return `${name} cannot be read: ${unknownErrorMessage(error)}`;
  }
  if (isCredentialFilePath(requested) || isCredentialFilePath(real) || isSandboxSecretPath(real)) {
    return `${name} holds credentials and is never uploaded.`;
  }
  if (real !== root && !real.startsWith(root + path.sep)) {
    return `${name} is a link to a file outside the workspace and the granted folders.`;
  }
  const info = await lstat(real);
  if (!info.isFile()) return `${name} is not a plain file.`;
  if (info.nlink > 1) return `${name} has several hard links and is not uploaded.`;
  return { file: real, bytes: info.size };
}

/** Check every requested path; the first refusal refuses the whole upload. */
export async function vetUploadFiles(
  requested: readonly string[],
  resolve: LocalFileResolver | undefined
): Promise<VettedUpload> {
  if (requested.length === 0) return refuse("upload needs files: a list of file paths.");
  if (requested.length > BROWSER_UPLOAD_MAX_FILES) {
    return refuse(`An upload names at most ${BROWSER_UPLOAD_MAX_FILES} files.`);
  }
  if (!resolve) return refuse("Local files cannot be read in this session.");
  const files: string[] = [];
  let bytes = 0;
  for (const entry of requested) {
    const vetted = await vetOne(entry, resolve);
    if (typeof vetted === "string") return refuse(vetted);
    files.push(vetted.file);
    bytes += vetted.bytes;
  }
  if (bytes > BROWSER_UPLOAD_MAX_BYTES) {
    return refuse(
      `The files total ${Math.ceil(bytes / 1024 / 1024)} MB; an upload carries at most ${BROWSER_UPLOAD_MAX_BYTES / 1024 / 1024} MB.`
    );
  }
  return { ok: true, files, bytes };
}
