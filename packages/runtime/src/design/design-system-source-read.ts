import {
  closeSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync
} from "node:fs";
import path from "node:path";

import { openZip } from "../tools/document/zip-read.js";
import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES,
  MAX_DOCUMENT_SOURCE_BYTES
} from "../tools/document/source-admission.js";
import {
  DesignRefusalError,
  refuse,
  type DesignErrorArgs,
  type DesignErrorCode
} from "./design-error.js";
import type { DesignImportReporter } from "./design-system-import-progress.js";
import { isOfficePresentation, readOfficeImport } from "./design-system-office.js";
import type { DesignWarning } from "./design-warning.js";
import { readFigDesignSystem } from "./fig-design-system.js";
import { renderFigDesignSystemFiles } from "./fig-design-system-files.js";
import { isFigFile, readFigFile } from "./fig-file.js";

/** Reading a picked source (folder, `.zip`, Markdown, `.fig`, PowerPoint template) into its files. */

export const refusedImport = (code: DesignErrorCode, args?: DesignErrorArgs): DesignRefusalError =>
  new DesignRefusalError(refuse(code, args));

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
export const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);
export const README_FILE = "README.md";

/** Relative posix path inside the source, or null when it must not be copied. */
export function safeRelativePath(raw: string): string | null {
  if (!raw || raw.includes("\\") || raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return null;
  const segments = raw.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  for (const segment of segments) {
    if (segment === "." || segment === "..") return null;
    // Hidden files, Finder resource forks, dependency trees: never part of a system.
    if (segment.startsWith(".") || segment === "__MACOSX" || segment === "node_modules") {
      return null;
    }
  }
  return segments.join("/");
}

function isZipFile(file: string): boolean {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(ZIP_MAGIC.length);
    const read = readSync(fd, head, 0, head.length, 0);
    return read === head.length && ZIP_MAGIC.every((byte, index) => head[index] === byte);
  } finally {
    closeSync(fd);
  }
}

export function readDirectory(root: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let total = 0;
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = safeRelativePath(prefix ? `${prefix}/${entry.name}` : entry.name);
      if (!rel) continue;
      const abs = path.join(dir, entry.name);
      // Symlinks could point anywhere on disk: copied systems hold real files only.
      const stat = lstatSync(abs);
      if (stat.isDirectory()) {
        walk(abs, rel);
        continue;
      }
      if (!stat.isFile()) continue;
      if (files.size >= MAX_DOCUMENT_ARCHIVE_ENTRIES) {
        throw refusedImport("import_too_many_files", { count: MAX_DOCUMENT_ARCHIVE_ENTRIES });
      }
      if (stat.size > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
        throw refusedImport("file_too_large", { file: rel });
      }
      total += stat.size;
      if (total > MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES) {
        throw refusedImport("folder_too_large");
      }
      files.set(rel, readFileSync(abs));
    }
  };
  walk(root, "");
  return files;
}

async function readZip(file: string): Promise<Map<string, Uint8Array>> {
  if (statSync(file).size > MAX_DOCUMENT_SOURCE_BYTES) {
    throw refusedImport("archive_too_large");
  }
  const zip = await openZip(file, (name) => !name.endsWith("/") && safeRelativePath(name) !== null);
  const files = new Map<string, Uint8Array>();
  for (const name of zip.names) {
    const rel = name.endsWith("/") ? null : safeRelativePath(name);
    const bytes = rel ? zip.bytes(name) : null;
    if (rel && bytes) files.set(rel, bytes);
  }
  return files;
}

export interface ReadSource {
  files: Map<string, Uint8Array>;
  name: string;
  warnings?: DesignWarning[];
}

export async function readSource(
  source: string,
  report: DesignImportReporter
): Promise<ReadSource> {
  const stat = statSync(source, { throwIfNoEntry: false });
  if (!stat) throw refusedImport("import_source_missing");
  const base = path.basename(source);
  if (stat.isDirectory()) {
    report.source("folder");
    report.phase("reading");
    return { files: readDirectory(source), name: base };
  }
  if (!stat.isFile()) throw refusedImport("import_unsupported");
  if (await isFigFile(source)) {
    report.source("figma");
    report.phase("converting_figma");
    const figma = await readFigImport(source);
    return { files: figma.files, name: figma.title, warnings: figma.warnings };
  }
  if (await isOfficePresentation(source)) {
    report.source("powerpoint");
    report.phase("converting_template");
    const office = await readOfficeImport(source, { report });
    return { files: office.files, name: office.title, warnings: office.warnings };
  }
  if (isZipFile(source)) {
    report.source("archive");
    report.phase("unpacking");
    return { files: await readZip(source), name: stem(base) };
  }
  const extension = path.extname(base).toLowerCase();
  if (!MARKDOWN_EXTENSIONS.has(extension)) throw refusedImport("import_unsupported");
  if (stat.size > MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES) {
    throw refusedImport("file_too_large", { file: base });
  }
  report.source("markdown");
  report.phase("reading");
  return {
    files: new Map([[README_FILE, readFileSync(source)]]),
    name: stem(base)
  };
}

/** A `.fig` as design-system files (`design-system/`), with what it could not carry over. */
export async function readFigImport(
  file: string
): Promise<{ title: string; files: Map<string, Uint8Array>; warnings: DesignWarning[] }> {
  const fig = await readFigFile(file);
  return renderFigDesignSystemFiles(readFigDesignSystem(fig, stem(path.basename(file))));
}

export const stem = (base: string): string =>
  base.slice(0, base.length - path.extname(base).length);
