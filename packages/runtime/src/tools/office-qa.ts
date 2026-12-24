/**
 * Office deliverable QA — what
 * `validate_artifact` checks for docx / xlsx / pptx / pdf:
 *
 *  - the file opens (re-read through the document extractor, like a user's app),
 *  - its inventory matches the spec Mokun wrote (tables, pictures, charts,
 *    sheets, slides) when the spec sidecar exists,
 *  - formula cells carry cached values (uncached ones show as `=SUM(…)` in
 *    previews and other readers),
 *  - no slide / page came out empty,
 *  - Word notes are real footnotes, not markers typed into the text
 *    (`scanTypedNoteMarkers` — also reported by create_document and
 *    edit_document at write time, so the model can still fix them).
 *
 * Structure only; visual QA is the rendered pages (`rendered`).
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { extractDocumentArtifact } from "./document/extract-artifact.js";
import { openZip } from "./document/zip-read.js";
import type { DocxSpec, XlsxSpec } from "./document-writer-types.js";
import {
  docxXmlNoteUnits,
  scanTypedNoteMarkers,
  typedNoteMarkerSummary
} from "./office-qa-typed-notes.js";
import type { PresentationSpec } from "./presentation/presentation-generator-types.js";
import { readOfficeSidecar } from "./office-sidecar.js";

export type OfficeQaSeverity = "error" | "warning";

export interface OfficeQaFinding {
  severity: OfficeQaSeverity;
  code: string;
  message: string;
}

export interface OfficeQaReport {
  kind: "docx" | "xlsx" | "pptx" | "pdf";
  opened: boolean;
  units: number;
  inventory: Record<string, number>;
  expected?: Record<string, number>;
  /** How the file looks when paged (office-render chain), when asked for. */
  rendered?: { engine: string; pages: number } | { unavailable: string };
  findings: OfficeQaFinding[];
}

const OFFICE_EXT = /\.(docx|xlsx|pptx|pdf)$/i;

export function isOfficeQaPath(file: string): boolean {
  return OFFICE_EXT.test(file);
}

function count(text: string | null, re: RegExp): number {
  return text ? (text.match(re) ?? []).length : 0;
}

/** Formula cells without a cached `<v>` across all worksheets. */
function uncachedFormulas(zip: Awaited<ReturnType<typeof openZip>>): number {
  let uncached = 0;
  for (const name of zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
    const xml = zip.text(name) ?? "";
    for (const match of xml.matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)) {
      const body = match[1]!;
      if (/<f[\s>]/.test(body) && !/<v>[^<]*<\/v>/.test(body)) uncached += 1;
    }
  }
  return uncached;
}

async function readSpec<T>(abs: string, sidecars: readonly string[]): Promise<T | null> {
  for (const candidate of sidecars) {
    if (!existsSync(candidate)) continue;
    const sidecar = await readOfficeSidecar<T>(abs, candidate);
    if (sidecar) return sidecar.spec;
  }
  return null;
}

function compare(findings: OfficeQaFinding[], what: string, expected: number, found: number): void {
  if (found < expected) {
    findings.push({
      severity: "error",
      code: `missing-${what}`,
      message: `${expected} ${what} in the spec, ${found} in the file.`
    });
  }
}

type Inspected = {
  inventory: Record<string, number>;
  expected: Record<string, number> | undefined;
};

function inspectPdf(
  units: readonly { index: number; text: string }[],
  findings: OfficeQaFinding[]
): Record<string, number> {
  const inventory: Record<string, number> = {};
  inventory.pages = units.length;
  const empty = units.filter((u) => !u.text.trim()).map((u) => u.index);
  if (empty.length)
    findings.push({
      severity: "warning",
      code: "empty-pages",
      message: `Page(s) without text: ${empty.join(", ")}.`
    });
  return inventory;
}

async function inspectDocx(
  abs: string,
  sidecars: readonly string[],
  zip: Awaited<ReturnType<typeof openZip>>,
  text: string,
  findings: OfficeQaFinding[]
): Promise<Inspected> {
  const inventory: Record<string, number> = {};
  let expected: Record<string, number> | undefined;
  const body = zip.text("word/document.xml");
  inventory.tables = count(body, /<w:tbl>/g);
  inventory.pictures = count(body, /<w:drawing>/g);
  inventory.headings = count(body, /<w:pStyle w:val="Heading\d"\/>/g);
  const notes = scanTypedNoteMarkers(docxXmlNoteUnits(body ?? ""));
  inventory.footnotes = notes.footnotes;
  const typedNotes = typedNoteMarkerSummary(notes);
  if (typedNotes) {
    findings.push({
      severity: "warning",
      code: "typed-note-markers",
      message: `${typedNotes} If they are notes, each belongs in a real Word footnote at the passage it supports (Word numbers it).`
    });
  }
  const spec = await readSpec<DocxSpec>(abs, sidecars);
  if (spec) {
    expected = {
      tables: spec.blocks.filter((b) => b.table).length,
      pictures: spec.blocks.filter((b) => b.image || b.chart).length
    };
    compare(findings, "tables", expected.tables!, inventory.tables);
    compare(findings, "pictures", expected.pictures!, inventory.pictures);
  }
  if (!text.trim())
    findings.push({
      severity: "error",
      code: "empty-document",
      message: "The document has no text."
    });
  return { inventory, expected };
}

async function inspectXlsx(
  abs: string,
  sidecars: readonly string[],
  zip: Awaited<ReturnType<typeof openZip>>,
  sheetCount: number,
  findings: OfficeQaFinding[]
): Promise<Inspected> {
  const inventory: Record<string, number> = {};
  let expected: Record<string, number> | undefined;
  inventory.sheets = sheetCount;
  inventory.pictures = zip.names.filter((n) => /^xl\/media\//.test(n)).length;
  inventory.uncachedFormulas = uncachedFormulas(zip);
  const spec = await readSpec<XlsxSpec>(abs, sidecars);
  if (spec) {
    expected = {
      sheets: spec.sheets.length,
      pictures: spec.sheets.reduce((n, s) => n + (s.charts?.length ?? 0), 0)
    };
    compare(findings, "sheets", expected.sheets!, inventory.sheets);
    compare(findings, "pictures", expected.pictures!, inventory.pictures);
  }
  if (inventory.uncachedFormulas > 0) {
    findings.push({
      severity: "warning",
      code: "uncached-formulas",
      message: `${inventory.uncachedFormulas} formula cell(s) have no cached value — Excel recalculates them, but previews and other readers show the formula text. Use simple formulas (SUM/AVERAGE/MIN/MAX/COUNT/ROUND over this sheet) or give the value.`
    });
  }
  return { inventory, expected };
}

async function inspectPptx(
  abs: string,
  sidecars: readonly string[],
  zip: Awaited<ReturnType<typeof openZip>>,
  findings: OfficeQaFinding[]
): Promise<Inspected> {
  const inventory: Record<string, number> = {};
  let expected: Record<string, number> | undefined;
  inventory.slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
  inventory.charts = zip.names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)).length;
  inventory.tables = zip.names
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .reduce((sum, n) => sum + count(zip.text(n), /<a:tbl>/g), 0);
  const empty = zip.names
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .filter(
      (n) =>
        !/<a:t>[^<]*\S[^<]*<\/a:t>/.test(zip.text(n) ?? "") &&
        !/<c:chart\b|<p:pic>/.test(zip.text(n) ?? "")
    )
    .map((n) => Number(/slide(\d+)\.xml$/.exec(n)![1]))
    .sort((a, b) => a - b);
  if (empty.length)
    findings.push({
      severity: "warning",
      code: "empty-slides",
      message: `Slide(s) without content: ${empty.join(", ")}.`
    });
  const spec = await readSpec<PresentationSpec>(abs, sidecars);
  if (spec) {
    expected = {
      slides: spec.slides.length,
      charts: spec.slides.filter((s) => s.chart).length,
      tables: spec.slides.filter((s) => s.table).length
    };
    compare(findings, "slides", expected.slides!, inventory.slides);
    compare(findings, "charts", expected.charts!, inventory.charts);
    compare(findings, "tables", expected.tables!, inventory.tables);
  }
  return { inventory, expected };
}

/** QA an Office/PDF deliverable. `sidecars` are candidate spec paths (may not exist). */
export async function officeQaReport(
  abs: string,
  sidecars: readonly string[] = [],
  options: { renderCacheDir?: string } = {}
): Promise<OfficeQaReport> {
  const kind = path.extname(abs).slice(1).toLowerCase() as OfficeQaReport["kind"];
  const findings: OfficeQaFinding[] = [];
  const artifact = await extractDocumentArtifact(abs);
  const opened =
    artifact.extractionOutcome !== "failed" && artifact.extractionOutcome !== "unavailable";
  if (!opened) {
    findings.push({
      severity: "error",
      code: "does-not-open",
      message: `The file does not open: ${artifact.error ?? "unreadable"}.`
    });
    return { kind, opened, units: 0, inventory: {}, findings };
  }
  if (artifact.extractionOutcome === "partial") {
    findings.push({
      severity: "warning",
      code: "partial",
      message: artifact.limitation?.message ?? "Only part of the file could be read."
    });
  }
  if (kind === "pdf") {
    return {
      kind,
      opened,
      units: artifact.units.length,
      inventory: inspectPdf(artifact.units, findings),
      findings
    };
  }
  const zip = await openZip(abs, (name) => /\.xml$/.test(name));
  const inspected =
    kind === "docx"
      ? await inspectDocx(abs, sidecars, zip, artifact.text, findings)
      : kind === "xlsx"
        ? await inspectXlsx(abs, sidecars, zip, artifact.units.length, findings)
        : kind === "pptx"
          ? await inspectPptx(abs, sidecars, zip, findings)
          : { inventory: {} as Record<string, number>, expected: undefined };
  const { inventory, expected } = inspected;
  const rendered = options.renderCacheDir
    ? await renderedPages(abs, options.renderCacheDir, findings)
    : undefined;
  return {
    kind,
    opened,
    units: artifact.units.length,
    inventory,
    ...(expected ? { expected } : {}),
    ...(rendered ? { rendered } : {}),
    findings
  };
}

/** Page the file through the renderer chain: page count, and pages that render without any text. */
async function renderedPages(
  abs: string,
  cacheDir: string,
  findings: OfficeQaFinding[]
): Promise<OfficeQaReport["rendered"]> {
  const { renderOfficeToPdf } = await import("./document/office-render.js");
  const result = await renderOfficeToPdf(abs, { cacheDir });
  if (!result.ok) return { unavailable: `no renderer here (tried: ${result.tried.join(", ")})` };
  const { readPdfUnits } = await import("./document/formats/pdf.js");
  const paged = await readPdfUnits(result.pdfPath, { ocr: false });
  if (paged.unreadPages.length && path.extname(abs).toLowerCase() === ".docx") {
    findings.push({
      severity: "warning",
      code: "blank-rendered-pages",
      message: `Rendered page(s) ${paged.unreadPages.join(", ")} show no text — a stray page break, or a picture-only page (fine if intended).`
    });
  }
  return { engine: result.engine, pages: paged.pageCount };
}
