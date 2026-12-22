import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { refuse, type DesignDepsResult, type DesignRefusal } from "./design-error.js";
import type { DesignWarning, WarningsResult } from "./design-warning.js";
import {
  readDesignPackCatalog,
  readDesignPackSystemMarkdown,
  type DesignPackCatalog,
  type DesignPackSystem
} from "./design-pack.js";
import { NO_IMPORT_REPORT, type DesignImportReporter } from "./design-system-import-progress.js";
import {
  copyDesignSystem,
  readDesignSystem,
  writeDesignSystem,
  type DesignSystemImportLayout
} from "./design-system-import.js";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";

/**
 * The user's design-system library: systems imported once in the Design tab
 * (`design-system-import.ts`) and offered next to the pack systems for every
 * new design until the user removes them. One folder per system under
 * `<configDir>/design-systems/<id>/` — `system.json` (picker entry),
 * `DESIGN.md` and `design-system/`, the same layout a project gets when the
 * system is applied to it. Ids share the pack's id space and never take a
 * pack id, so a design fact names either kind with one `designSystem` field.
 */

export const DESIGN_SYSTEM_LIBRARY_DIR = "design-systems";

const ENTRY_FILE = "system.json";
const PROJECT_DESIGN_FILE = "DESIGN.md";
const LIBRARY_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_SLUG_CHARS = 60;
/** @provenance cap longest title a user may give a library system, in Latin-character equivalents. */
const MAX_TITLE_LATIN_CHARS = 80;

export interface ImportedDesignSystem extends DesignPackSystem {
  imported: true;
  layout: DesignSystemImportLayout;
  files: number;
  tokens: number;
  /** Seconds since the epoch, like the chat project records. */
  importedAt: number;
}

export interface LibraryImportOptions {
  /** Told which phase the import is in (`design-system-import-progress.ts`). */
  report?: DesignImportReporter;
  /** Draws the saved system's catalog picture; it is the import's last phase and never fails it. */
  preview?: (system: ImportedDesignSystem) => Promise<unknown>;
}

/** What the `importDesignSystem` IPC method answers: the system, or a typed failure, and its import notes. */
export type ImportDesignSystemResult = DesignDepsResult &
  WarningsResult & { system?: ImportedDesignSystem };

export type LibraryImportResult =
  | {
      ok: true;
      system: ImportedDesignSystem;
      /** What the source could not carry over; empty for a clean import. */
      warnings: DesignWarning[];
    }
  | DesignRefusal;

export const designSystemLibraryDir = (configDir: string): string =>
  path.join(configDir, DESIGN_SYSTEM_LIBRARY_DIR);

/** ASCII identifier from a title; titles without ASCII letters or digits fall back to a fixed stem. */
function slugOf(title: string): string {
  const slug = trimTrailing(
    trimEnds(
      title
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-"),
      "-"
    ).slice(0, MAX_SLUG_CHARS),
    "-"
  );
  return slug || "design-system";
}

/** The title's id: its slug, or the first numbered slug nothing else holds. */
function libraryIdFor(title: string, taken: ReadonlySet<string>): string {
  const slug = slugOf(title);
  if (!taken.has(slug)) return slug;
  for (let n = 2; ; n += 1) {
    const candidate = `${slug}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A URL stays as written; a path is made absolute so one folder has one key. */
const sourceKey = (source: string): string =>
  /^[a-z][a-z0-9+.-]*:\/\//i.test(source) ? source : path.resolve(source);

function readRawEntry(libraryDir: string, id: string): Record<string, unknown> | null {
  if (!LIBRARY_ID.test(id)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path.join(libraryDir, id, ENTRY_FILE), "utf8"));
  } catch (error) {
    noteSuppressedError("design-system-library.read-entry", error, "probe");
    return null;
  }
  return isRecord(raw) && typeof raw.title === "string" && raw.title.trim() ? raw : null;
}

function readEntry(libraryDir: string, id: string): ImportedDesignSystem | null {
  const raw = readRawEntry(libraryDir, id);
  if (!raw) return null;
  const count = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    id,
    title: raw.title as string,
    category: "",
    summary: typeof raw.summary === "string" ? raw.summary : "",
    swatches: (Array.isArray(raw.swatches) ? raw.swatches : []).filter(
      (color): color is string => typeof color === "string" && /^#[0-9A-F]{6}$/i.test(color)
    ),
    imported: true,
    layout: raw.layout === "files" ? "files" : "markdown",
    files: count(raw.files),
    tokens: count(raw.tokens),
    importedAt: count(raw.importedAt)
  };
}

/** One library system by id, or null — without reading the others. */
export function readDesignSystemLibraryEntry(
  libraryDir: string,
  id: string
): ImportedDesignSystem | null {
  return readEntry(libraryDir, id);
}

/** Library systems, oldest import first (the picker appends new ones at the end). */
export function listDesignSystemLibrary(libraryDir: string): ImportedDesignSystem[] {
  let names: string[];
  try {
    names = readdirSync(libraryDir);
  } catch (error) {
    noteSuppressedError("design-system-library.list", error, "probe");
    return [];
  }
  return names
    .flatMap((name) => {
      const entry = readEntry(libraryDir, name);
      return entry ? [entry] : [];
    })
    .sort((a, b) => a.importedAt - b.importedAt || a.id.localeCompare(b.id));
}

/** The pack catalog with the library's systems after the pack's own. */
export function readDesignCatalog(
  libraryDir: string,
  pack: DesignPackCatalog = readDesignPackCatalog()
): DesignPackCatalog {
  return {
    ...pack,
    designSystems: [...pack.designSystems, ...listDesignSystemLibrary(libraryDir)]
  };
}

/** Folder names the library holds, valid entries or not: none of them is free as an id. */
function usedLibraryIds(libraryDir: string): string[] {
  try {
    return readdirSync(libraryDir);
  } catch (error) {
    noteSuppressedError("design-system-library.used-ids", error, "probe");
    return [];
  }
}

/** Digest of what a library folder holds (`DESIGN.md` and `design-system/`), not its entry file. */
function contentDigest(folder: string): string {
  const hash = createHash("sha256");
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )) {
      const abs = path.join(dir, entry.name);
      if (dir === folder && entry.name === ENTRY_FILE) continue;
      hash.update(`${path.relative(folder, abs)}\0`);
      if (entry.isDirectory()) walk(abs);
      else hash.update(readFileSync(abs));
    }
  };
  walk(folder);
  return hash.digest("hex");
}

/**
 * The library folder a fresh import replaces: the entry that came from the
 * same source, or — for entries stored before sources were recorded — one
 * with this title whose content is byte for byte what was just staged.
 */
function replacedEntry(
  libraryDir: string,
  names: readonly string[],
  key: string,
  title: string,
  staged: string
): string | undefined {
  const bySource = names.find((name) => readRawEntry(libraryDir, name)?.source === key);
  if (bySource) return bySource;
  let stagedDigest: string | undefined;
  return names.find((name) => {
    const raw = readRawEntry(libraryDir, name);
    if (!raw || raw.source !== undefined || raw.title !== title) return false;
    try {
      stagedDigest ??= contentDigest(staged);
      return contentDigest(path.join(libraryDir, name)) === stagedDigest;
    } catch (error) {
      noteSuppressedError("design-system-library.legacy-digest", error, "probe");
      return false;
    }
  });
}

/**
 * Import a picked source into the library. Importing the same source again
 * (an updated download in place) replaces its entry, and so does importing
 * identical content under an entry that predates recorded sources; any other
 * system keeps its own id, numbered when a title's slug is already taken, so
 * an import never overwrites a different system.
 */
export async function importDesignSystemToLibrary(
  source: string,
  libraryDir: string,
  pack: DesignPackCatalog = readDesignPackCatalog(),
  options: LibraryImportOptions = {}
): Promise<LibraryImportResult> {
  const report = options.report ?? NO_IMPORT_REPORT;
  const read = await readDesignSystem(source, report);
  if (!read.ok) return read;
  const { system } = read;
  report.title(system.title);
  report.phase("saving");
  const key = sourceKey(source);
  const staging = path.join(libraryDir, `.import-${process.pid}-${randomBytes(4).toString("hex")}`);
  try {
    mkdirSync(staging, { recursive: true });
    writeDesignSystem(system, staging);
    const existing = usedLibraryIds(libraryDir);
    const replaced = replacedEntry(libraryDir, existing, key, system.title, staging);
    const taken = new Set([
      ...pack.designSystems.map((entry) => entry.id),
      ...existing.filter((name) => name !== replaced)
    ]);
    const id = replaced ?? libraryIdFor(system.title, taken);
    const entry: ImportedDesignSystem = {
      id,
      title: system.title,
      category: "",
      summary: system.summary,
      swatches: system.swatches,
      imported: true,
      layout: system.layout,
      files: system.files.size,
      tokens: system.tokens,
      importedAt: Date.now() / 1000
    };
    const target = path.join(libraryDir, id);
    const { id: _id, imported: _imported, category: _category, ...stored } = entry;
    // The staging folder is renamed into place whole, so every file in it lands at once.
    writeFileSync(
      path.join(staging, ENTRY_FILE),
      `${JSON.stringify({ ...stored, source: key }, null, 2)}\n`
    );
    if (replaced) rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
    await drawPreview(entry, report, options.preview);
    return { ok: true, system: entry, warnings: system.warnings ?? [] };
  } catch (error) {
    return refuse("import_failed", { detail: unknownErrorMessage(error) });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function drawPreview(
  entry: ImportedDesignSystem,
  report: DesignImportReporter,
  preview: LibraryImportOptions["preview"]
): Promise<void> {
  if (!preview) return;
  report.phase("preview");
  try {
    await preview(entry);
  } catch (error) {
    noteSuppressedError("design-system-library.draw-preview", error, "best-effort");
  }
}

/** Remove a library system. Projects that use it keep their own copy. */
export function removeDesignSystemFromLibrary(libraryDir: string, id: string): boolean {
  if (!readEntry(libraryDir, id)) return false;
  rmSync(path.join(libraryDir, id), { recursive: true, force: true });
  return true;
}

export type LibraryRenameResult = { ok: true; system: ImportedDesignSystem } | DesignRefusal;
/** A rename as the IPC dependency answers it: the stored entry, or the refusal's code. */
export type LibraryRenameReply = DesignDepsResult & { system?: ImportedDesignSystem };

/**
 * Give a library system another title. The id stays: projects and drafts name
 * the system by it, and its folder is not moved. A title past the cap is cut
 * at a grapheme boundary; the stored title comes back in the result.
 */
export function renameDesignSystemInLibrary(
  libraryDir: string,
  id: string,
  title: string
): LibraryRenameResult {
  const raw = readRawEntry(libraryDir, id);
  if (!raw) return refuse("unknown_design_system");
  const flat = title.replace(/\s+/g, " ").trim();
  if (!flat) return refuse("name_required");
  const next = flat.slice(0, latinEquivalentCutIndex(flat, MAX_TITLE_LATIN_CHARS)).trim();
  const folder = path.join(libraryDir, id);
  try {
    writeFileAtomic(
      path.join(folder, ENTRY_FILE),
      `${JSON.stringify({ ...raw, title: next }, null, 2)}\n`
    );
  } catch (error) {
    noteSuppressedError("design-system-library.rename", error, "best-effort");
    return refuse("save_failed");
  }
  const system = readEntry(libraryDir, id);
  return system ? { ok: true, system } : refuse("unknown_design_system");
}

/**
 * Copy a library system into a project root (`DESIGN.md` + `design-system/`,
 * replacing what was there). Returns its title, or null when the id is not in
 * the library.
 */
export function applyLibraryDesignSystem(
  libraryDir: string,
  id: string,
  projectRoot: string
): string | null {
  const entry = readEntry(libraryDir, id);
  if (!entry) return null;
  return copyDesignSystem(path.join(libraryDir, id), projectRoot) ? entry.title : null;
}

/** What the picker previews of one system: its entry and its `DESIGN.md` text. */
export interface DesignSystemPreview {
  system: DesignPackSystem;
  markdown: string;
}

/** A pack or library system's preview, or null when the id is unknown. */
export function readDesignSystemPreview(
  libraryDir: string,
  id: string,
  pack: DesignPackCatalog = readDesignPackCatalog()
): DesignSystemPreview | null {
  const packSystem = pack.designSystems.find((system) => system.id === id);
  if (packSystem) {
    const markdown = readDesignPackSystemMarkdown(id);
    return markdown === null ? null : { system: packSystem, markdown };
  }
  const entry = readEntry(libraryDir, id);
  if (!entry) return null;
  try {
    return {
      system: entry,
      markdown: readFileSync(path.join(libraryDir, id, PROJECT_DESIGN_FILE), "utf8")
    };
  } catch (error) {
    noteSuppressedError("design-system-library.preview", error, "probe");
    return null;
  }
}
