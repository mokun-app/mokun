/**
 * PDF reader — one addressed page unit per page (`p=N`).
 *
 * pdfjs text layer → layout-aware text (lines, columns, simple tables) per
 * page; pages WITHOUT a text layer are OCR'd individually through the
 * platform services adapter, so a mixed PDF keeps its text pages and only its
 * scans are recognised. Documents past the page limit are read up to it and
 * marked `partial` instead of failing.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { readFile } from "node:fs/promises";

import { detectTextLanguage } from "../../../agent/chat-language-quality.js";
import { openPdfDocument, type PdfjsDocument } from "../pdfjs-loader.js";
import { ocrPdfPages } from "../platform-services.js";
import type { DocumentTable, DocumentUnit } from "../types.js";
import { layoutPdfPage, type PdfTextItem } from "./pdf-layout.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";

export const MAX_DOCUMENT_PAGES = 500; // @provenance cap
export const MAX_OCR_PAGES = 100; // @provenance cap
/** A page with fewer visible characters than this has no usable text layer. */
const MIN_TEXT_LAYER_CHARS = 8;

export interface PdfReadResult {
  units: DocumentUnit[];
  pageCount: number;
  partial: boolean;
  /** Pages that stayed empty (no text layer and OCR unavailable / failed). */
  unreadPages: number[];
}

function firstLineTitle(text: string, max = 80): string | undefined {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[|#\s-]+/, "").trim())
    .find((l) => l.length > 0);
  if (!line) return undefined;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/**
 * Language hint for OCR from the readable pages: the language the text layer
 * is written in, in any script (engine auto-detects when empty). The old
 * EN/DE word count sent ["en","de"] for a Japanese PDF that quoted a few
 * English words, so Vision read its scans with a Latin-only recognizer.
 */
export function guessDocumentLanguages(text: string): string[] {
  const language = detectTextLanguage(text.slice(0, 20_000));
  return language ? [language] : [];
}

function pageUnit(
  index: number,
  text: string,
  tables: DocumentTable[],
  ocr = false,
  lowQuality = false
): DocumentUnit {
  const title = firstLineTitle(text);
  return {
    kind: "page",
    index,
    ...(title ? { title } : {}),
    ref: `p=${index}`,
    text,
    ...(tables.length ? { tables } : {}),
    ...(ocr ? { ocr: true } : {}),
    ...(lowQuality ? { ocrLowQuality: true } : {})
  };
}

/**
 * Form fields grouped by 1-based page: `Name (text) = "Max"`, `Zustimmung (checkbox) = off`,
 * `Land (combobox: Deutschland | Österreich) = (empty)` — enough for a small model to map
 * values to field names. Signature fields are reported, never filled.
 */
export async function formFieldsByPage(pdfDoc: PdfjsDocument): Promise<Map<number, string[]>> {
  const byPage = new Map<number, string[]>();
  if (pdfDoc.isPureXfa) {
    byPage.set(1, [
      "(XFA form — its fields cannot be listed or filled here; fill it in Acrobat or ask the sender for a regular PDF form)"
    ]);
    return byPage;
  }
  const fields = await pdfDoc.getFieldObjects().catch((error: unknown) => {
    noteSuppressedError("pdf.formFieldsByPage", error, "probe");
    return null;
  });
  for (const [name, widgets] of Object.entries(fields ?? {})) {
    const first = widgets.find((w) => w.type && w.type !== "button") ?? widgets[0];
    if (!first || first.type === "button") continue;
    const page = (first.page ?? 0) + 1;
    if (first.type === "signature") {
      byPage.set(page, [
        ...(byPage.get(page) ?? []),
        `${name} (digital signature — changing this PDF invalidates it)`
      ]);
      continue;
    }
    const raw = widgets.map((w) => w.value).find((v) => v !== undefined && v !== "" && v !== "Off");
    const value =
      first.type === "checkbox"
        ? raw === undefined
          ? "off"
          : "on"
        : raw === undefined
          ? "(empty)"
          : `"${Array.isArray(raw) ? raw.join(",") : asScalarString(raw)}"`;
    const readOnly = widgets.every((w) => w.editable === false) ? ", read-only" : "";
    const choices =
      first.type === "radiobutton"
        ? widgets
            .map((w) => w.exportValues)
            .filter((v): v is string => typeof v === "string" && v !== "Off")
        : (first.items ?? []).map((item) => asScalarString(item.displayValue ?? item.exportValue));
    const options = choices.length
      ? `: ${choices.slice(0, 20).join(" | ")}${choices.length > 20 ? " | …" : ""}`
      : "";
    const line = `${name} (${first.type ?? "field"}${options}${readOnly}) = ${value}`;
    byPage.set(page, [...(byPage.get(page) ?? []), line]);
  }
  return byPage;
}

async function layoutPage(pdfDoc: PdfjsDocument, pageNumber: number, tableCount: number) {
  const page = await pdfDoc.getPage(pageNumber);
  const content = await page.getTextContent();
  const items: PdfTextItem[] = [];
  for (const item of content.items) {
    if (typeof item.str !== "string" || !Array.isArray(item.transform)) continue;
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform;
    items.push({
      str: item.str,
      x,
      y,
      width: typeof item.width === "number" ? item.width : 0,
      size: Math.max(Math.hypot(c, d), Math.hypot(a, b), item.height ?? 0) || 10
    });
  }
  return layoutPdfPage(items, page.getViewport({ scale: 1 }).width, tableCount);
}

async function readTextLayer(filePath: string): Promise<{
  pages: Array<{ index: number; text: string; tables: DocumentTable[] }>;
  pageCount: number;
  fields: Map<number, string[]>;
}> {
  const pdfDoc = await openPdfDocument(new Uint8Array(await readFile(filePath)));
  try {
    const pageCount = pdfDoc.numPages;
    const pages: Array<{ index: number; text: string; tables: DocumentTable[] }> = [];
    let tableCount = 0;
    for (let i = 1; i <= Math.min(pageCount, MAX_DOCUMENT_PAGES); i++) {
      // A damaged page stays empty so the OCR pass below can still read it.
      try {
        const layout = await layoutPage(pdfDoc, i, tableCount);
        tableCount += layout.tables.length;
        pages.push({ index: i, text: layout.text, tables: layout.tables });
      } catch (error) {
        noteSuppressedError("pdf.readTextLayer.page", error, "best-effort");
        pages.push({ index: i, text: "", tables: [] });
      }
    }
    return { pages, pageCount, fields: await formFieldsByPage(pdfDoc) };
  } finally {
    await pdfDoc.destroy();
  }
}

export async function readPdfUnits(
  filePath: string,
  options: { ocr?: boolean } = {}
): Promise<PdfReadResult> {
  let pages: Array<{ index: number; text: string; tables: DocumentTable[] }> = [];
  let pageCount = 0;
  let fields = new Map<number, string[]>();
  try {
    ({ pages, pageCount, fields } = await readTextLayer(filePath));
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      throw new Error(
        "The PDF is password-protected: ask the user for the password — the protection has to be removed before it can be read."
      );
    }
    // Nothing else can open it: callers report the empty result as unreadable.
    console.warn(`[document] pdfjs could not open ${filePath}: ${unknownErrorMessage(error)}`);
  }

  const readable = pages.filter(
    (page) => page.text.replace(/\s/g, "").length >= MIN_TEXT_LAYER_CHARS
  );
  const scanned = pages
    .filter((page) => page.text.replace(/\s/g, "").length < MIN_TEXT_LAYER_CHARS)
    .map((page) => page.index);
  const ocrTargets = options.ocr === false ? [] : scanned.slice(0, MAX_OCR_PAGES);
  const ocr = new Map<number, { text: string; lowQuality: boolean }>();
  if (ocrTargets.length > 0) {
    const languages = guessDocumentLanguages(readable.map((page) => page.text).join("\n"));
    try {
      for (const result of await ocrPdfPages(filePath, ocrTargets, { languages })) {
        if (result.text.trim())
          ocr.set(result.page, {
            text: result.text.trim(),
            lowQuality: result.lowQuality === true
          });
      }
    } catch (error) {
      console.warn(`[document] OCR failed for ${filePath}: ${unknownErrorMessage(error)}`);
    }
  }

  const units: DocumentUnit[] = [];
  const unreadPages: number[] = [];
  for (const page of pages) {
    const ocrPage = ocr.get(page.index);
    // Form fields follow the page text (a scanned form still gets OCR for its printed text).
    const formLines = fields.get(page.index);
    const form = formLines ? `\n\n[form fields]\n${formLines.join("\n")}` : "";
    if (ocrPage) {
      const label = ocrPage.lowQuality
        ? "[OCR — scanned page, read poorly: words may be wrong; look at the page image (include_vision) before quoting it]"
        : "[OCR — scanned page]";
      units.push(
        pageUnit(page.index, `${label}\n${ocrPage.text}${form}`, [], true, ocrPage.lowQuality)
      );
    } else if (page.text.replace(/\s/g, "").length >= MIN_TEXT_LAYER_CHARS || form) {
      units.push(pageUnit(page.index, `${page.text}${form}`.trim(), page.tables));
      if (page.text.replace(/\s/g, "").length < MIN_TEXT_LAYER_CHARS) unreadPages.push(page.index);
    } else {
      unreadPages.push(page.index);
    }
  }
  const partial =
    pageCount > MAX_DOCUMENT_PAGES || (options.ocr !== false && scanned.length > MAX_OCR_PAGES);
  if (partial && units.length > 0) {
    const last = units[units.length - 1]!;
    const note =
      pageCount > MAX_DOCUMENT_PAGES
        ? `[partial: ${pageCount} pages — read the first ${MAX_DOCUMENT_PAGES}]`
        : `[partial: OCR stopped after ${MAX_OCR_PAGES} scanned pages]`;
    units[units.length - 1] = { ...last, text: `${last.text}\n\n${note}`, partial: true };
  }
  return { units, pageCount, partial, unreadPages };
}
