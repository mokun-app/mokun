/**
 * Portable PDF engine for `edit_document`:
 * the same op contract as the macOS helper's `pdf-edit` (PdfEdit.swift), on
 * `@cantoo/pdf-lib`, so Linux/Windows edit PDFs too. `pdf-engine.ts` picks the
 * helper when it is available (PDFKit keeps metadata and forms when removing
 * a password) and this engine otherwise; both run the same contract tests.
 *
 * Secure redaction: match boxes from pdf.js text positions, the page rendered
 * through the one rasterizer adapter, the boxes burned into that bitmap, and
 * the burned image page replaces the original — the text is gone, not hidden.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import type { PdfEditResult } from "../document/platform-services.js";
import {
  pageNumbers,
  type PdfDoc,
  type PdfLib,
  type PdfOpRun,
  type Raw
} from "./pdf-lib-common.js";
import { opFillForm, opSetMetadata } from "./pdf-lib-form.js";
import { opDeletePages, opExtract, opMerge, opReorder, opRotate } from "./pdf-lib-pages.js";
import { dropUnreachableObjects, removePages, scrubDocumentText } from "./pdf-lib-remove.js";
import { burnRedactionBoxes, type PdfBox } from "./pdf-redact-burn.js";
import { opSign, opStampPageNumbers, opWatermark } from "./pdf-lib-stamp.js";

async function loadPdfLib(): Promise<PdfLib> {
  return await import("@cantoo/pdf-lib");
}

/** The sentence the macOS helper reports for the same case. */
function metadataNotChecked(find: string): string {
  return `the document metadata (XMP) could not be read, so it was not checked for "${find}" and was left as it is`;
}

/** Text boxes (PDF user space) where `find` occurs on each 1-based page, from pdf.js positions. */
async function matchBoxes(bytes: Uint8Array, find: string): Promise<Map<number, PdfBox[]>> {
  const { openPdfDocument } = await import("../document/pdfjs-loader.js");
  const doc = await openPdfDocument(bytes.slice());
  const needle = find.toLowerCase();
  const byPage = new Map<number, PdfBox[]>();
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      for (const item of content.items) {
        const text = typeof item.str === "string" ? item.str : "";
        if (!text || !Array.isArray(item.transform)) continue;
        const [a = 0, b = 0, , d = 0, x = 0, y = 0] = item.transform;
        const size = Math.max(Math.hypot(a, b), Math.abs(d), item.height ?? 0) || 10;
        const width = item.width ?? text.length * size * 0.5;
        let at = text.toLowerCase().indexOf(needle);
        while (at >= 0) {
          const box = {
            x: x + (width * at) / text.length,
            y: y - size * 0.25,
            w: (width * needle.length) / text.length,
            h: size * 1.25
          };
          byPage.set(p, [...(byPage.get(p) ?? []), box]);
          at = text.toLowerCase().indexOf(needle, at + needle.length);
        }
      }
    }
  } finally {
    await doc.destroy();
  }
  return byPage;
}

function regionBoxes(doc: PdfDoc, op: Raw): Map<number, PdfBox[]> {
  const boxes = new Map<number, PdfBox[]>();
  const count = doc.getPageCount();
  const area = op.area && typeof op.area === "object" ? (op.area as Raw) : null;
  if (area) {
    const page = pageNumbers(area.page ?? 1, count)[0];
    const [x, y, w, h] = [area.x, area.y, area.width, area.height].map(Number);
    if (
      !page ||
      ![x, y, w, h].every(Number.isFinite) ||
      w! <= 0 ||
      h! <= 0 ||
      x! < 0 ||
      y! < 0 ||
      x! + w! > 1.0001 ||
      y! + h! > 1.0001
    )
      return boxes;
    const size = doc.getPage(page - 1).getSize();
    boxes.set(page, [
      {
        x: x! * size.width,
        y: size.height - (y! + h!) * size.height,
        w: w! * size.width,
        h: h! * size.height
      }
    ]);
    return boxes;
  }
  for (const page of pageNumbers(op.pages, count)) {
    const size = doc.getPage(page - 1).getSize();
    boxes.set(page, [{ x: 0, y: 0, w: size.width, h: size.height }]);
  }
  return boxes;
}

/** Swap the boxed pages for image pages with the boxes burned in; a reason when one cannot be rendered. */
async function burnRedactedPages(
  lib: PdfLib,
  doc: PdfDoc,
  current: Uint8Array,
  boxes: Map<number, PdfBox[]>
): Promise<string | null> {
  const { rasterizePdfPages } = await import("../document/platform-services.js");
  const scratch = await mkdtemp(path.join(tmpdir(), "mokun-redact-"));
  try {
    const snapshot = path.join(scratch, "current.pdf");
    await writeFile(snapshot, current);
    const rendered = await rasterizePdfPages(snapshot, [...boxes.keys()], {
      outDir: scratch,
      dpi: 200
    });
    const missing = [...boxes.keys()].filter(
      (page) => !rendered.pages.some((image) => image.page === page)
    );
    if (missing.length)
      return `page(s) ${missing.join(", ")} could not be rendered, so nothing was redacted`;
    const burned = new Map<number, Buffer>();
    for (const image of rendered.pages) {
      const { width, height } = doc.getPage(image.page - 1).getSize();
      burned.set(
        image.page,
        await burnRedactionBoxes(
          await readFile(image.path),
          boxes.get(image.page) ?? [],
          width,
          height
        )
      );
    }
    for (const [page, bytes] of burned) {
      const { width, height } = doc.getPage(page - 1).getSize();
      const png = await doc.embedPng(bytes);
      const replacement = doc.insertPage(page - 1, [width, height]);
      replacement.drawImage(png, { x: 0, y: 0, width, height });
      removePages(lib, doc, [page]);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return null;
}

/** Replace the pages holding matches (`find`), whole pages or one area with burned image pages. */
async function redactPages(
  lib: PdfLib,
  doc: PdfDoc,
  op: Raw
): Promise<{ change?: string; reason?: string; note?: string }> {
  const find = typeof op.find === "string" ? op.find : "";
  const current = await doc.save();
  let boxes: Map<number, PdfBox[]>;
  if (find) {
    boxes = await matchBoxes(current, find);
    if (!boxes.size) {
      // No page was redacted, so the op fails; what named it elsewhere still goes.
      const { places, unchecked } = scrubDocumentText(lib, doc, find);
      const from = places.join(" and ");
      const reason = [
        `"${find}" was not found in the text layer (scanned pages cannot be matched by text)`,
        ...(from ? [`no page was redacted, it was only removed from ${from}`] : []),
        ...(unchecked ? [metadataNotChecked(find)] : [])
      ].join("; ");
      return from ? { change: `removed "${find}" from ${from}`, reason } : { reason };
    }
  } else {
    // Region redaction: whole pages, or one area in top-left fractions — for scans without a text layer.
    boxes = regionBoxes(doc, op);
    if (!boxes.size)
      return {
        reason: op.area
          ? "area needs page and x, y, width, height as fractions of the page (0–1, from the top-left)"
          : "redact needs find, pages or area"
      };
  }
  const unrendered = await burnRedactedPages(lib, doc, current, boxes);
  if (unrendered) return { reason: unrendered };
  const total = [...boxes.values()].reduce((n, list) => n + list.length, 0);
  const pages = [...boxes.keys()].join(", ");
  const { places, unchecked } = find
    ? scrubDocumentText(lib, doc, find)
    : { places: [], unchecked: false };
  const also = places.length ? `; also removed from ${places.join(" and ")}` : "";
  return {
    change: find
      ? `redacted ${total} match(es) of "${find}" on page(s) ${pages} — those pages are now images (their text is gone, not hidden)${also}`
      : `redacted ${op.area ? "an area" : "whole page(s)"} on page(s) ${pages} — those pages are now images (their content is gone, not hidden)`,
    // The pages are redacted, so the op is applied; only the XMP check is missing.
    ...(unchecked ? { note: `Note: ${metadataNotChecked(find)}.` } : {})
  };
}

/** Apply helper-contract ops to `filePath` with pdf-lib; writes `out` only when an op changed the source. */
export async function pdfLibEdit(
  filePath: string,
  out: string,
  ops: readonly Raw[]
): Promise<PdfEditResult> {
  const lib = await loadPdfLib();
  const { PDFDocument } = lib;
  const source = new Uint8Array(await readFile(filePath));
  const password = ops.find((op) => op.op === "decrypt_with_password")?.password;
  let doc: PdfDoc;
  let decrypted = false;
  try {
    doc = await PDFDocument.load(source, { updateMetadata: false });
  } catch (error) {
    if (!/encrypted/i.test(String(error))) throw error;
    if (typeof password !== "string" || !password) {
      throw new Error(
        'the PDF is password-protected — add {op: "decrypt_with_password", password} with the password the user gave'
      );
    }
    // Decryption = the pages copied into a fresh document (metadata and form fields do not survive on this engine).
    const locked = await PDFDocument.load(source, { password });
    doc = await PDFDocument.create();
    for (const page of await doc.copyPages(locked, locked.getPageIndices())) doc.addPage(page);
    decrypted = true;
  }
  const changes: string[] = [];
  const failed: PdfEditResult["failed"] = [];
  const notes: string[] = [];
  const outputs: string[] = [];
  let sourceChanged = false;

  for (const [index, op] of ops.entries()) {
    const name = asScalarString(op.op);
    const before = changes.length;
    const fail = (reason: string) => failed.push({ index, op: name, reason });
    const run: PdfOpRun = {
      lib,
      doc,
      op,
      name,
      count: doc.getPageCount(),
      changes,
      notes,
      outputs,
      fail
    };
    await applyOp(run, decrypted);
    if (changes.length > before && name !== "extract_pages" && name !== "split")
      sourceChanged = true;
  }
  if (sourceChanged) {
    await dropUnreachableObjects(lib, doc);
    await writeFileAtomicAsync(out, await doc.save());
  }
  return { pages: doc.getPageCount(), changes, failed, notes, outputs, written: sourceChanged };
}

/** Run one op; an unknown op name is a failure, not a throw. */
async function applyOp(run: PdfOpRun, decrypted: boolean): Promise<void> {
  const { name, fail, changes } = run;
  switch (name) {
    case "decrypt_with_password":
      if (decrypted)
        changes.push(
          "password protection removed (the new file is not encrypted; metadata and form fields are not carried over on this engine)"
        );
      else fail("the PDF has no password");
      return;
    case "merge":
      return opMerge(run);
    case "delete_pages":
      return opDeletePages(run);
    case "reorder":
      return opReorder(run);
    case "rotate":
      return opRotate(run);
    case "extract_pages":
    case "split":
      return opExtract(run);
    case "sign":
      return opSign(run);
    case "watermark":
      return opWatermark(run);
    case "stamp_page_numbers":
      return opStampPageNumbers(run);
    case "set_metadata":
      return opSetMetadata(run);
    case "fill_form":
      return opFillForm(run);
    case "flatten":
      run.doc.getForm().flatten();
      changes.push("flattened: form fields are now part of the page content");
      return;
    case "redact": {
      const outcome = await redactPages(run.lib, run.doc, run.op);
      if (outcome.change) changes.push(outcome.change);
      if (outcome.reason) fail(outcome.reason);
      if (outcome.note) run.notes.push(outcome.note);
      return;
    }
    default:
      fail(`"${name}" is not a PDF op`);
  }
}
