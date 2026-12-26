import { createHash } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statSync
} from "node:fs";
import path from "node:path";

import { carryOpenArtifactComments } from "../chat/artifact-comments.js";
import { recordCopy } from "../chat/artifact-copies-index.js";
import {
  writeLineage,
  type Lineage,
  type LineageBase,
  type LineageSource,
  type LineageTarget
} from "../tools/artifact/artifact-lineage.js";
import { looseArtifactFiles } from "../tools/artifact/artifact-loose-files.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { snapshotBasePages, writeBasePage } from "./design-unit-base.js";
import { trimLeading, trimTrailing } from "../utils/char-trim.js";

/**
 * Copying one artifact unit (`artifacts/<folder>`, or a page that sits
 * directly in `artifacts/`) out of a chat session folder: the one place that
 * knows a loose page travels with the local files it references, that comment
 * pins travel with their page and a whiteboard with its board spec while
 * thumbnails and the rest of `.mokun/` stay with the chat, and that every copy gets its lineage record
 * (`tools/artifact/artifact-lineage.ts`) with the source's version at copy time.
 */

const HTML_PAGE = /\.html?$/i;

/** Folder names come from disk already; only separators and control characters go (any script stays). */
export function safeFolderName(name: string, fallback: string = "design"): string {
  return (
    trimLeading(trimTrailing(name.replace(/[\p{Cc}/\\:]+/gu, "-"), "-"), "-.").trim() || fallback
  );
}

/** The folder name a unit gets in a copy: its folder, or the page's name for a loose page. */
export function unitFolderName(unit: string): string {
  return safeFolderName(path.basename(unit).replace(HTML_PAGE, ""));
}

/** What a copy records about itself: where it came from and where it sits. */
export interface UnitLineageInput {
  source: LineageSource;
  target: LineageTarget;
  /** Where the copy finally sits when `destDir` is a staging folder that is renamed into place. */
  finalRoot?: string;
}

const COMMENTS_SUFFIX = ".comments.json";

/**
 * Bytes read at a time when a unit is hashed (a streaming bound, not a size limit).
 * @provenance design
 */
const HASH_CHUNK_BYTES = 1_048_576;

function hashFile(hash: ReturnType<typeof createHash>, file: string): void {
  const fd = openSync(file, "r");
  try {
    const chunk = Buffer.alloc(HASH_CHUNK_BYTES);
    for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0;) {
      hash.update(chunk.subarray(0, n));
      n = readSync(fd, chunk, 0, chunk.length, null);
    }
  } finally {
    closeSync(fd);
  }
}

interface UnitFile {
  /** `/`-separated path relative to the unit's root. */
  rel: string;
  abs: string;
}

/** The files of a folder unit (`.mokun/` left out) and, by the page they belong to, its comment files. */
function scanUnit(root: string): { files: UnitFile[]; commentFiles: UnitFile[] } {
  const files: UnitFile[] = [];
  const commentFiles: UnitFile[] = [];
  const visit = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.name === ".mokun") {
        const specs = path.join(abs, "specs");
        if (!existsSync(specs)) continue;
        for (const spec of readdirSync(specs)) {
          if (!spec.endsWith(COMMENTS_SUFFIX)) continue;
          const page = spec.slice(0, -COMMENTS_SUFFIX.length);
          commentFiles.push({ rel: rel ? `${rel}/${page}` : page, abs: path.join(specs, spec) });
        }
      } else if (entry.isDirectory()) {
        visit(abs, entryRel);
      } else {
        files.push({ rel: entryRel, abs });
      }
    }
  };
  visit(root, "");
  return { files, commentFiles };
}

/** The files of `unit` under `sessionRoot` as a copy carries them. */
function unitFiles(sessionRoot: string, unit: string): UnitFile[] {
  const source = path.join(sessionRoot, ...unit.split("/"));
  if (!HTML_PAGE.test(unit)) {
    return statSync(source).isFile()
      ? [{ rel: path.basename(source), abs: source }]
      : scanUnit(source).files;
  }
  const base = path.dirname(source);
  return looseArtifactFiles(source, base).map((abs) => ({
    rel: path.relative(realpathSync(base), abs).split(path.sep).join("/"),
    abs
  }));
}

/** What a stat walk of a unit says: enough to tell that nothing changed, without reading a byte. */
export interface UnitStamp {
  modifiedAt: number;
  files: number;
  bytes: number;
}

/** The stamp of `unit` as it is now; null when the unit is gone or cannot be walked. */
export function unitStamp(sessionRoot: string, unit: string): UnitStamp | null {
  if (!existsSync(path.join(sessionRoot, ...unit.split("/")))) return null;
  const stamp: UnitStamp = { modifiedAt: 0, files: 0, bytes: 0 };
  try {
    for (const file of unitFiles(sessionRoot, unit)) {
      const stat = lstatSync(file.abs);
      stamp.modifiedAt = Math.max(stamp.modifiedAt, stat.mtimeMs);
      stamp.files += 1;
      stamp.bytes += stat.size;
    }
  } catch (error) {
    noteSuppressedError("design-unit-copy.stamp", error, "probe");
    return null;
  }
  return stamp;
}

/** The version of a copy's folder as it is now (`.mokun/` left out), computed as `unitVersion` does for a source. */
export function folderVersion(copyRoot: string): LineageBase {
  return unitVersion(copyRoot, "");
}

/** The version of `unit` as it is now: what a lineage's `base` is compared with. */
export function unitVersion(sessionRoot: string, unit: string): LineageBase {
  const hash = createHash("sha256");
  let modifiedAt = 0;
  for (const file of unitFiles(sessionRoot, unit).sort((a, b) => a.rel.localeCompare(b.rel))) {
    const stat = lstatSync(file.abs);
    hash.update(`${file.rel}\0${stat.isSymbolicLink() ? "link" : "file"}\0`);
    if (stat.isSymbolicLink()) hash.update(readlinkSync(file.abs));
    else hashFile(hash, file.abs);
    modifiedAt = Math.max(modifiedAt, stat.mtimeMs);
  }
  return { hash: hash.digest("hex"), modifiedAt };
}

/** The open pins of every page of the unit, carried to the same page of the copy. */
function carryUnitComments(sessionRoot: string, unit: string, destDir: string): void {
  const source = path.join(sessionRoot, ...unit.split("/"));
  const loose = HTML_PAGE.test(unit);
  const sourceRoot = loose ? path.dirname(source) : source;
  // A loose page sits in a folder that is not its own (a workspace): only its own pins are looked up.
  const pages = loose
    ? [path.basename(source)]
    : scanUnit(source).commentFiles.map((file) => file.rel);
  for (const rel of pages) {
    const copy = path.join(destDir, ...rel.split("/"));
    if (!existsSync(copy)) continue;
    try {
      carryOpenArtifactComments(path.join(sourceRoot, ...rel.split("/")), copy);
    } catch (error) {
      noteSuppressedError("design-unit-copy.carry-comments", error, "best-effort");
    }
  }
}

/**
 * A page that is a whiteboard stays one in the copy: its board spec and the
 * manifest that names it travel along. The version history stays with the source.
 */
function carryUnitBoards(sessionRoot: string, unit: string, destDir: string): void {
  for (const file of unitFiles(sessionRoot, unit)) {
    if (!HTML_PAGE.test(file.rel)) continue;
    const name = path.basename(file.abs);
    const meta = path.join(path.dirname(file.abs), ".mokun");
    const spec = path.join(meta, "specs", `${name}.whiteboard.json`);
    const manifest = path.join(meta, `${name}.artifact.json`);
    if (!existsSync(spec) || !existsSync(manifest)) continue;
    const toMeta = path.join(destDir, path.dirname(file.rel), ".mokun");
    mkdirSync(path.join(toMeta, "specs"), { recursive: true });
    cpSync(spec, path.join(toMeta, "specs", `${name}.whiteboard.json`));
    try {
      const record = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
      writeFileAtomic(
        path.join(toMeta, `${name}.artifact.json`),
        `${JSON.stringify({ ...record, versions: [] }, null, 2)}\n`
      );
    } catch (error) {
      noteSuppressedError("design-unit-copy.carry-board", error, "best-effort");
    }
  }
}

/**
 * Copy `unit` (a ref under `sessionRoot`) into `destDir`. A folder is copied
 * as it is (without `.mokun/`); a loose page lands in `destDir` with its
 * referenced files at the paths it references them by. With `lineage` the copy
 * is recorded (`.mokun/lineage.json` in `destDir`, base = the source's version
 * now) and the open pins of its pages travel with it. A copy into code gets
 * neither those pins nor a whiteboard's spec and manifest.
 */
export function copyArtifactUnit(
  sessionRoot: string,
  unit: string,
  destDir: string,
  lineage?: UnitLineageInput
): void {
  copyUnitFiles(sessionRoot, unit, destDir);
  // A code folder is the user's repository: the manifest carries the chat's prompts.
  if (lineage?.target.kind !== "code") carryUnitBoards(sessionRoot, unit, destDir);
  if (!lineage) return;
  writeUnitLineage(sessionRoot, unit, destDir, lineage);
  if (lineage.target.kind !== "code") carryUnitComments(sessionRoot, unit, destDir);
}

/** Record that `destDir` is a copy of `unit`, taken now: the one lineage write of every copy site. */
export function writeUnitLineage(
  sessionRoot: string,
  unit: string,
  destDir: string,
  lineage: UnitLineageInput
): void {
  const { finalRoot, ...record } = lineage;
  const at = new Date().toISOString();
  writeLineage(destDir, { ...record, base: unitVersion(sessionRoot, unit), at });
  try {
    // A copy in code is never merged: code is not HTML.
    if (lineage.target.kind !== "code") {
      snapshotBasePages(
        unitFiles(sessionRoot, unit).filter((file) => HTML_PAGE.test(file.rel)),
        destDir
      );
    }
  } catch (error) {
    noteSuppressedError("design-unit-copy.base", error, "best-effort");
  }
  try {
    recordCopy({
      copyRoot: path.resolve(finalRoot ?? destDir),
      sourceRoot: path.resolve(sessionRoot),
      unit,
      copyHash: folderVersion(destDir).hash,
      at
    });
  } catch (error) {
    noteSuppressedError("design-unit-copy.index", error, "best-effort");
  }
}

/**
 * A take-over made the copy's page current with its source: the lineage's
 * `base` becomes the source unit's version now and the page's base snapshot
 * the source page taken over (the other pages of the unit keep theirs).
 */
export function refreshCopyBase(
  copyRoot: string,
  lineage: Lineage,
  source: { root: string; unit: string },
  page: { rel: string; theirs: string }
): void {
  writeBasePage(copyRoot, page.rel, page.theirs);
  writeLineage(copyRoot, { ...lineage, base: unitVersion(source.root, source.unit) });
}

function copyUnitFiles(sessionRoot: string, unit: string, destDir: string): void {
  const source = path.join(sessionRoot, ...unit.split("/"));
  if (HTML_PAGE.test(unit)) {
    const base = path.dirname(source);
    for (const file of looseArtifactFiles(source, base)) {
      const to = path.join(destDir, path.relative(realpathSync(base), file));
      mkdirSync(path.dirname(to), { recursive: true });
      cpSync(file, to);
    }
    return;
  }
  if (!statSync(source).isDirectory()) throw new Error(`${unit} is not an artifact folder`);
  cpSync(source, destDir, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (file) => !path.relative(source, file).split(path.sep).includes(".mokun")
  });
}
