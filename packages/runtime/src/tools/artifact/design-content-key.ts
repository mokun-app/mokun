/**
 * Content addressing for rendered design pictures: a key from exactly what a
 * picture is drawn from. Files are hashed by content, memoized per file by
 * mtime and size, so an unchanged file is never hashed twice in a process and a
 * touched but identical one (a reinstall) keeps its key.
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { resolveServedFile, type ArtifactMount } from "../browser-verify/served-files.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/** A key from the parts a picture is drawn from. */
export const contentKey = (parts: readonly string[]): string =>
  sha256(parts.join("\0")).slice(0, 32);

interface HashedFile {
  stamp: string;
  digest: string;
  /** Files this one loads by relative reference (pages and stylesheets only). */
  refs: readonly string[];
}

/** A file's hash is read again only when its mtime or size moved. */
const hashedFiles = new Map<string, HashedFile>();
/**
 * Memoized files kept; the least recently used goes first, so a long session
 * over many design systems does not grow the map without bound.
 * @provenance cap
 */
const MAX_HASHED_FILES = 4000;

function rememberHashed(file: string, hashed: HashedFile): void {
  hashedFiles.delete(file);
  hashedFiles.set(file, hashed);
  if (hashedFiles.size > MAX_HASHED_FILES) {
    const oldest = hashedFiles.keys().next().value;
    if (oldest !== undefined) hashedFiles.delete(oldest);
  }
}
const REFERENCING_FILE = /\.(?:html?|css|svg)$/i;
const REFERENCE_SYNTAX = [
  /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/gi,
  /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi,
  /@import\s+["']([^"']+)["']/gi
];

/** The path a reference names beside its page; null for a URL, an absolute path or a template slot. */
function relativeReference(reference: string): string | null {
  const bare = reference.split(/[?#]/, 1)[0]!.trim();
  if (!bare || bare.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(bare)) return null;
  if (/[{}$<>]/.test(bare)) return null;
  try {
    return decodeURIComponent(bare);
  } catch (error) {
    noteSuppressedError("design-content-key.reference", error, "probe");
    return bare;
  }
}

function relativeReferences(text: string): string[] {
  const found = new Set<string>();
  for (const pattern of REFERENCE_SYNTAX) {
    for (const match of text.matchAll(pattern)) {
      const reference = relativeReference(match[match.length - 1] ?? "");
      if (reference) found.add(reference);
    }
  }
  return [...found];
}

function hashFile(file: string): HashedFile | null {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const known = hashedFiles.get(file);
  if (known?.stamp === stamp) {
    rememberHashed(file, known);
    return known;
  }
  try {
    const bytes = readFileSync(file);
    const hashed: HashedFile = {
      stamp,
      digest: sha256(bytes),
      refs: REFERENCING_FILE.test(file) ? relativeReferences(bytes.toString("utf8")) : []
    };
    rememberHashed(file, hashed);
    return hashed;
  } catch (error) {
    noteSuppressedError("design-content-key.hash-file", error, "probe");
    return null;
  }
}

/** `served path=content hash` of each file in `entries` and of every file those load, as `assetDigests` names them. */
function digestsOf(
  entries: readonly string[],
  root: string,
  mounts: readonly ArtifactMount[]
): string[] {
  const seen = new Map<string, string>();
  const visit = (served: string): void => {
    if (seen.has(served)) return;
    const file = resolveServedFile(served, root, mounts);
    const hashed = file ? hashFile(file) : null;
    seen.set(served, hashed?.digest ?? "-");
    for (const reference of hashed?.refs ?? []) {
      const next = path.posix.join(path.posix.dirname(served), reference);
      if (!next.startsWith("..") && !path.posix.isAbsolute(next)) visit(next);
    }
  };
  for (const entry of entries) {
    if (!entry.startsWith("..") && !path.posix.isAbsolute(entry)) visit(entry);
  }
  return [...seen].map(([served, digest]) => `${served}=${digest}`).sort();
}

/**
 * `entry` and every file it loads that the page can reach (`resolveServedFile`:
 * from inside `root`, the folder the raster serves, or from a mounted folder),
 * as `served path=content hash` lines. A reference to a file that is not there
 * hashes as absent, so adding it changes the key.
 */
export function assetDigests(
  entry: string,
  root: string,
  mounts: readonly ArtifactMount[] = []
): string[] {
  return digestsOf([path.relative(root, entry).split(path.sep).join("/")], root, mounts);
}

/** `assetDigests` of what a piece of a page's markup in `root` loads. */
export function markupAssetDigests(markup: string, root: string): string[] {
  return digestsOf(
    relativeReferences(markup).map((reference) => path.posix.normalize(reference)),
    root,
    []
  );
}
