/**
 * `edit_document` — ONE edit contract for Word, Excel and PowerPoint files,
 * mirroring the whiteboard edit plane: ops in, host applies them, every change
 * is reported before → after, every op that cannot apply is returned with its
 * reason. Edits are surgical OOXML patches (untouched parts keep their bytes);
 * structural workbook ops go through ExcelJS behind a round-trip preflight. The
 * written file is re-opened through the document plane; if it does not open,
 * the original is restored. Op arguments live in `edit-op-args.ts`, the
 * per-format appliers in `edit-{docx,xlsx,pptx}-op.ts`, PDFs in
 * `edit-pdf-document.ts`.
 */

import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import {
  assertDocumentSourceAdmissible,
  DocumentSourceAdmissionError
} from "../document/source-admission.js";
import type { OfficeIgnoredItem } from "../office-dropped.js";
import { formulaTextReport, type FormulaTextCell } from "../office-table-normalize.js";
import {
  docxXmlNoteUnits,
  scanTypedNoteMarkers,
  typedNoteMarkerSummary
} from "../office-qa-typed-notes.js";
import { FileLock } from "../workspace-write/guards.js";
import { docxHeadingTexts, refreshTocAfterHeadingEdit } from "./docx-toc-refresh.js";
import { applyDocxOp } from "./edit-docx-op.js";
import {
  MAX_EDIT_DOCUMENT_OPS,
  type EditableKind,
  type EditDocumentFailure,
  type EditDocumentOutcome,
  type Raw
} from "./edit-document-types.js";
import {
  FOOTNOTE_OPS,
  WORD_FOOTNOTE_OPS,
  trackOpReads,
  writesTypedNoteMarker
} from "./edit-op-audit.js";
import {
  OpArgumentError,
  VALUE_KEYS,
  firstPresent,
  opName,
  parseEditOps,
  str,
  xmlSafeOps
} from "./edit-op-args.js";
import { editPdfDocument } from "./edit-pdf-document.js";
import { applyPptxOp } from "./edit-pptx-op.js";
import { applyXlsxSurgicalOp, libraryOp } from "./edit-xlsx-op.js";
import { OoxmlPackage } from "./ooxml-package.js";
import type { PdfEngine } from "./pdf-ops.js";
import {
  applyXlsxLibraryOp,
  changedRegion,
  editedCopyPath,
  loadWorkbook,
  xlsxRoundTripRisks,
  XLSX_LIBRARY_OPS,
  type XlsxLibraryOp
} from "./xlsx-library-ops.js";
import { markRecalc, refreshFormulaResults } from "./xlsx-formula-cache.js";
import { xlsxSheets } from "./xlsx-ops.js";

export type { EditableKind, EditDocumentFailure, EditDocumentOutcome };

export function editableKind(file: string): EditableKind | null {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".docx" || ext === ".docm") return "docx";
  if (ext === ".xlsx" || ext === ".xlsm") return "xlsx";
  if (ext === ".pptx" || ext === ".pptm") return "pptx";
  if (ext === ".pdf") return "pdf";
  return null;
}

/** An Excel structural op, held until the surgical ops have been applied. */
interface LibraryPlan {
  index: number;
  name: string;
  op: XlsxLibraryOp;
}

/** Library ops that leave cell coordinates and sheet names alone, so a later cell edit still means what it says. */
const COORDINATE_SAFE_LIBRARY_OPS = new Set<XlsxLibraryOp["op"]>(["copy_style", "number_format"]);

/** What applying every op to the package produced so far. */
interface OpRun {
  changes: string[];
  failed: EditDocumentFailure[];
  /** Structural ops queued since the last ExcelJS flush. */
  library: LibraryPlan[];
  ignored: OfficeIgnoredItem[];
  formulaText: FormulaTextCell[];
}

/**
 * The package ops apply to. A workbook flush through ExcelJS replaces `pkg`
 * with the re-opened result, so a cell op after a structural op sees the
 * shifted sheet.
 */
interface EditSession {
  abs: string;
  pkg: OoxmlPackage;
  /** ExcelJS wrote bytes the package has not seen as edits. */
  libraryWrote: boolean;
  outputAbs: string;
  /** The file as opened, for the round-trip preflight. */
  original: Buffer;
  /** What the preflight found, computed at the first structural write. */
  risks?: string[];
  notes: string[];
}

/** Apply one op to the package, recording its outcome (and unread keys) in `run`. */
async function applyOneOp(
  session: EditSession,
  kind: Exclude<EditableKind, "pdf">,
  rawOp: Raw,
  index: number,
  author: string,
  requestedPath: string | undefined,
  run: OpRun
): Promise<void> {
  const reads = trackOpReads(rawOp);
  const op = reads.op;
  const name = opName(op);
  try {
    if (
      kind === "xlsx" &&
      (XLSX_LIBRARY_OPS.has(name) || (name === "set" && str(op.numFmt ?? op.format)))
    ) {
      const planned =
        name === "set" ? libraryOp("number_format", { ...op, range: op.ref }) : libraryOp(name, op);
      if ("reason" in planned) {
        run.failed.push({ index, op: name, reason: planned.reason });
        return;
      }
      run.library.push({ index, name, op: planned });
      if (name !== "set" || (!firstPresent(op, VALUE_KEYS).found && op.formula === undefined))
        return;
    }
    if (kind === "xlsx" && run.library.some((p) => !COORDINATE_SAFE_LIBRARY_OPS.has(p.op.op)))
      await flushLibraryPlans(session, run);
    const { pkg } = session;
    const outcome =
      kind === "docx"
        ? applyDocxOp(pkg, name, op, author)
        : kind === "pptx"
          ? applyPptxOp(pkg, name, op)
          : applyXlsxSurgicalOp(pkg, name, op);
    if (outcome.ok) {
      run.changes.push(outcome.summary);
      run.formulaText.push(...(outcome.formulaText ?? []));
    } else run.failed.push({ index, op: name || "(missing op)", reason: outcome.reason });
  } catch (error) {
    if (!(error instanceof OpArgumentError)) throw error;
    run.failed.push({ index, op: name || "(missing op)", reason: error.message });
  }
  const unread = reads
    .unread()
    .filter((key) => !(/^(?:path|file)$/.test(key) && rawOp[key] === requestedPath));
  if (unread.length)
    run.ignored.push({
      index,
      keys: unread,
      reason: `${name || "op"} does not use ${unread.join("/")}`
    });
}

/** Notes for the caller: a refreshed TOC, typed footnote markers, and how to make real footnotes. */
async function collectNotes(
  pkg: OoxmlPackage,
  kind: Exclude<EditableKind, "pdf">,
  ops: Raw[],
  run: OpRun,
  headingsBefore: string[] | null
): Promise<string[]> {
  const notes: string[] = [];
  const toc =
    headingsBefore && run.changes.length > 0
      ? await refreshTocAfterHeadingEdit(pkg, headingsBefore)
      : null;
  if (toc) notes.push(toc.note);
  // Report-only (office-qa owns the check): typed markers or "[^n]: …" lines this call wrote into running text.
  const typedNotes =
    kind === "docx" &&
    run.changes.length > 0 &&
    ops.some((op) => !FOOTNOTE_OPS.has(opName(op)) && writesTypedNoteMarker(op))
      ? typedNoteMarkerSummary(
          scanTypedNoteMarkers(docxXmlNoteUnits(pkg.text("word/document.xml") ?? ""))
        )
      : undefined;
  if (typedNotes) notes.push(typedNotes);
  // A footnote sent on a Word op that does not take one (applied or failed): say which ops do.
  if (
    typedNotes ||
    (kind === "docx" &&
      run.ignored.some((item) => item.keys.some((key) => /^footnotes?$/i.test(key))))
  ) {
    notes.push(WORD_FOOTNOTE_OPS);
  }
  return notes;
}

/**
 * Queued structural workbook ops through ExcelJS, then the package re-opened
 * from the result. A workbook with parts the library cannot round-trip goes to
 * an `(edited)` copy instead of the original.
 */
async function flushLibraryPlans(session: EditSession, run: OpRun): Promise<void> {
  const plans = run.library;
  run.library = [];
  if (/\.xlsm$/i.test(session.abs)) {
    for (const item of plans)
      run.failed.push({
        index: item.index,
        op: item.name,
        reason: "structural edits are not available for macro workbooks (.xlsm)"
      });
    return;
  }
  const workbook = await loadWorkbook(session.pkg.toBuffer());
  let applied = 0;
  const regions: NonNullable<ReturnType<typeof changedRegion>>[] = [];
  for (const item of plans) {
    const region = changedRegion(workbook, item.op);
    const outcome = applyXlsxLibraryOp(workbook, item.op);
    if (outcome.ok) {
      run.changes.push(outcome.summary);
      run.formulaText.push(...(outcome.formulaText ?? []));
      applied += 1;
      // A new sheet exists only once its op has run.
      const changed = region ?? (item.op.op === "add_sheet" && changedRegion(workbook, item.op));
      if (changed) regions.push(changed);
    } else run.failed.push({ index: item.index, op: item.name, reason: outcome.reason });
  }
  // ExcelJS bytes only for a workbook it actually changed: a no-op round trip would drop charts and styles.
  if (applied === 0) return;
  const flagged = /fullCalcOnLoad="1"/.test(session.pkg.text("xl/workbook.xml") ?? "");
  session.pkg = OoxmlPackage.openBytes(new Uint8Array(await workbook.xlsx.writeBuffer()));
  session.libraryWrote = true;
  // The library drops an earlier recalculation flag.
  if (flagged) markRecalc(session.pkg);
  if (plans.some((item) => !COORDINATE_SAFE_LIBRARY_OPS.has(item.op.op)))
    refreshFormulaResults(session.pkg, xlsxSheets(session.pkg), {
      regions: regions.map(({ sheet, ...bounds }) => ({ ...bounds, sheet: sheet.name }))
    });
  if (session.outputAbs !== session.abs) return;
  const risks = (session.risks ??= await xlsxRoundTripRisks(session.original));
  if (!risks.length) return;
  session.outputAbs = editedCopyPath(session.abs, existsSync);
  session.notes.push(
    `The workbook contains ${risks.join(", ")}, which a structural edit cannot keep — the original is unchanged and the result was written to ${path.basename(session.outputAbs)}.`
  );
}

interface EditDocumentOptions {
  author?: string;
  beforeWrite: (target: string) => void;
  /** Readable absolute path for a ref (PDF merge inputs) — the read grants. */
  resolveInput?: (ref: string) => string | null;
  /** Test seam — production picks the helper, else pdf-lib. Force a PDF engine (tests); default: the helper when available, else pdf-lib. */
  pdfEngine?: PdfEngine;
  /** The file as the call named it — an op repeating it (`ops[].path`) is not an unused key. */
  requestedPath?: string;
}

/**
 * Apply ops to an Office file in place (or to an `(edited)` copy when a library round-trip would lose parts).
 * Two edits of one file queue instead of interleaving their read-modify-write.
 */
export async function editDocument(
  abs: string,
  rawOps: unknown,
  options: EditDocumentOptions
): Promise<EditDocumentOutcome | { error: string }> {
  await FileLock.acquire(abs);
  try {
    return await editDocumentLocked(abs, rawOps, options);
  } finally {
    FileLock.release(abs);
  }
}

async function editDocumentLocked(
  abs: string,
  rawOps: unknown,
  options: EditDocumentOptions
): Promise<EditDocumentOutcome | { error: string }> {
  const kind = editableKind(abs);
  if (!kind) return { error: "edit_document edits .docx, .xlsx, .pptx and .pdf files." };
  const { ops, indices, rejected } = parseEditOps(rawOps);
  const sent = ops.length + rejected.length;
  if (sent > MAX_EDIT_DOCUMENT_OPS)
    return {
      error: `edit_document takes at most ${MAX_EDIT_DOCUMENT_OPS} ops per call (got ${sent}); nothing was applied - send them in batches.`
    };
  if (sent === 0)
    return { error: 'edit_document needs ops: [{op: "replace_text", find, replace}, …].' };
  if (ops.length === 0)
    return { kind, outputAbs: abs, changes: [], failed: rejected, written: false };
  if (kind === "pdf") {
    const outcome = await editPdfDocument(abs, ops, options);
    if ("error" in outcome) return outcome;
    const mapped = outcome.failed.map((f) => ({ ...f, index: indices[f.index] ?? f.index }));
    return { ...outcome, failed: [...rejected, ...mapped].sort((a, b) => a.index - b.index) };
  }
  const original = await readFile(abs);
  const pkg = await OoxmlPackage.open(new Uint8Array(original));
  const author = options.author ?? "Mokun";
  const headingsBefore = kind === "docx" ? docxHeadingTexts(pkg) : null;
  const run: OpRun = { changes: [], failed: [], library: [], ignored: [], formulaText: [] };
  const session: EditSession = {
    abs,
    pkg,
    libraryWrote: false,
    outputAbs: abs,
    original,
    notes: []
  };
  const safe = xmlSafeOps(ops);
  if (safe.note) session.notes.push(safe.note);
  for (const [at, rawOp] of safe.ops.entries())
    await applyOneOp(session, kind, rawOp, indices[at] ?? at, author, options.requestedPath, run);
  if (run.library.length) await flushLibraryPlans(session, run);
  run.failed.push(...rejected);
  run.failed.sort((a, b) => a.index - b.index);

  const notes = [
    ...session.notes,
    ...(await collectNotes(session.pkg, kind, safe.ops, run, headingsBefore))
  ];
  const bytes: Buffer | null =
    session.pkg.changed() || session.libraryWrote ? session.pkg.toBuffer() : null;
  const { outputAbs } = session;
  const { changes, failed } = run;
  const formulaReport = formulaTextReport(run.formulaText, "set");
  if (formulaReport) notes.push(formulaReport.sentence);
  const applied = run.ignored.filter((item) => !failed.some((f) => f.index === item.index));
  const reported = {
    ...(applied.length ? { ignored: applied } : {}),
    ...(formulaReport ? { textLooksLikeFormula: formulaReport.refs } : {}),
    ...(notes.length ? { note: notes.join(" ") } : {})
  };
  if (!bytes || changes.length === 0)
    return { kind, outputAbs: abs, changes, failed, written: false, ...reported };
  options.beforeWrite(outputAbs);
  await writeFileAtomicAsync(outputAbs, bytes);
  const check = await verifyWritten(outputAbs);
  if (check.state === "corrupt") {
    if (outputAbs === abs) await writeFileAtomicAsync(abs, original);
    else await rm(outputAbs, { force: true });
    return {
      error: `The edited file did not open (${check.detail}); the original was kept. Report this edit as not applied.`
    };
  }
  const unverified =
    check.state === "unverified"
      ? {
          note: [
            ...notes,
            `The edit was written but could not be re-opened to verify it (${check.detail}).`
          ].join(" ")
        }
      : reported;
  return { kind, outputAbs, changes, failed, written: true, ...reported, ...unverified };
}

/** Admission refusals that are about the file's size or protection, not about the edit having broken it. */
const UNVERIFIABLE_ADMISSION = new Set<string>([
  "source_too_large",
  "protected",
  "unsafe_archive",
  "unsafe_package"
]);

type WrittenCheck = { state: "ok" } | { state: "unverified" | "corrupt"; detail: string };

/**
 * Re-open the written file. A file the admission gate refuses for size or
 * protection is unverified, not corrupt; once admitted, an extractor that cannot
 * read it (`failed`, or `unavailable` after admission) means the edit broke it.
 */
async function verifyWritten(file: string): Promise<WrittenCheck> {
  try {
    await assertDocumentSourceAdmissible(file);
  } catch (error) {
    const detail = unknownErrorMessage(error);
    return error instanceof DocumentSourceAdmissionError && UNVERIFIABLE_ADMISSION.has(error.code)
      ? { state: "unverified", detail }
      : { state: "corrupt", detail };
  }
  try {
    const check = await extractDocumentArtifact(file);
    return check.extractionOutcome === "failed" || check.extractionOutcome === "unavailable"
      ? { state: "corrupt", detail: check.error ?? "unreadable" }
      : { state: "ok" };
  } catch (error) {
    return { state: "corrupt", detail: unknownErrorMessage(error) };
  }
}
