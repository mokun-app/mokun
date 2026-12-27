/**
 * ZIP of a page that sits directly in a chat area (`artifacts/page.html`)
 * instead of in its own folder: the page plus the local files it references,
 * laid out as they are on disk (`looseArtifactFiles`).
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { zipSync } from "fflate";

import { looseArtifactFiles } from "../tools/artifact/artifact-loose-files.js";

/** The deepest folder holding every file, so relative references keep working in the archive. */
function commonDirectory(files: readonly string[]): string {
  const split = files.map((file) => path.dirname(file).split(path.sep));
  const first = split[0] ?? [];
  let length = first.length;
  for (const parts of split) {
    let i = 0;
    while (i < length && parts[i] === first[i]) i += 1;
    length = i;
  }
  return first.slice(0, length).join(path.sep) || path.sep;
}

export type LooseZip =
  | {
      ok: true;
      body: Buffer;
      mimeType: string;
      filename: string;
      note?: undefined;
      noteLine?: undefined;
    }
  | { ok: false; status: number; message: string };

/** `<stem>.zip` holding `<stem>/…` with the page and its local files in their on-disk layout. */
export function zipLoosePage(pageAbs: string, root: string): LooseZip {
  if (!/\.html?$/i.test(pageAbs)) {
    return { ok: false, status: 415, message: "Only HTML pages export" };
  }
  const files = looseArtifactFiles(pageAbs, root);
  if (files.length === 0) return { ok: false, status: 404, message: "Page not found" };
  const stem = path.basename(pageAbs).replace(/\.html?$/i, "");
  const base = commonDirectory(files);
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) {
    entries[`${stem}/${path.relative(base, file).split(path.sep).join("/")}`] = readFileSync(file);
  }
  return {
    ok: true,
    body: Buffer.from(zipSync(entries, { level: 6 })),
    mimeType: "application/zip",
    filename: `${stem}.zip`
  };
}
