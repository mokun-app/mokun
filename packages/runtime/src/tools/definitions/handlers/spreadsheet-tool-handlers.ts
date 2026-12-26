/**
 * create_spreadsheet — Excel (.xlsx) from a compact JSON spec.
 * Word lives on create_document; PowerPoint on create_presentation.
 * Sheet parsing, inventory and notes: `spreadsheet-spec-parse.ts`.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";
import { buildXlsx, type XlsxSpec } from "../../document-writer.js";
import {
  formatDroppedWarning,
  officeFidelity,
  type OfficeDroppedItem
} from "../../office-dropped.js";
import {
  applyIndexedPatch,
  appliedPatchReport,
  officePatchInsert,
  type OfficeMutateMode,
  type OfficePatchApplied,
  readMutableOfficeSidecar,
  readOfficeRenderBaseline,
  replacedEditsNote,
  resolveOfficeMode,
  saveOfficeSidecar
} from "../../office-sidecar.js";
import { markUnchangedWrite, unchangedWriteMessage } from "../../tool-effects.js";
import {
  coerceArray,
  coerceObject,
  formulaTextReport,
  type FormulaTextCell,
  titleFileStem
} from "../../office-table-normalize.js";
import { resolveDeliverableFileTarget } from "../../artifact/write-target.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  resolveGrantedWritePath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import {
  resolveChartSources,
  resolveSheetSources,
  type RefSourceBinding
} from "../../chart/chart-source.js";
import { resolveOfficeTemplate } from "./office-template.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import {
  countRows,
  overlayXlsxMeta,
  parseSheet,
  parseXlsxSpec,
  sentRowCount,
  sheetFormulaText,
  sourcesNote,
  spreadsheetSheetInventory
} from "./spreadsheet-spec-parse.js";

import { truncate } from "../../../utils/text-utils.js";
export interface SpreadsheetToolDeps {
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** Workspace grants — edit_cells reaches write grants; creates default into them. */
  grants?: readonly WorkspaceGrant[];
}

/**
 * edit_cells target resolution for workbooks that may live outside
 * artifacts/ (uploads/, any in-workspace path, or the chat working folder).
 * In-place edits are writes: the workspace root plus WRITE grants only —
 * a read-only grant is never editable. Returns a user-facing error on
 * violation; `checkpointPath` is the physical subject for the write plane.
 */
export function resolveSpreadsheetEditTarget(
  workspaceRoot: string,
  requestedPath: string,
  grants: readonly WorkspaceGrant[] = []
): { abs: string; rel: string; checkpointPath: string } | { error: string } {
  const raw = requestedPath.trim();
  if (!raw) return { error: "edit_cells needs the workbook `path`." };
  const ctx = { workspaceRoot, grants };
  let abs: string;
  try {
    abs = resolveGrantedWritePath(raw, ctx);
  } catch {
    return {
      error:
        "edit_cells: the workbook must be in the chat workspace or the working folder (read-only folders cannot be edited)."
    };
  }
  return {
    abs,
    rel: displayGrantedPath(abs, ctx),
    checkpointPath: checkpointSubjectPath(abs, workspaceRoot)
  };
}

/**
 * In-place cell edits on existing workbooks (including uploaded files the
 * spec-renderer never wrote): resolved against the whole workspace, not just
 * artifacts/, then handed to the deterministic cell editor.
 */
async function editCellsResult(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: SpreadsheetToolDeps
): Promise<string> {
  const requestedEditPath =
    typeof args.path === "string" && args.path.trim()
      ? args.path.trim()
      : typeof args.file === "string" && args.file.trim()
        ? args.file.trim()
        : "";
  const target = resolveSpreadsheetEditTarget(workspaceRoot, requestedEditPath, deps.grants ?? []);
  if ("error" in target) {
    return JSON.stringify({ success: false, error: target.error });
  }
  const ops = coerceArray(args.cells ?? args.edits ?? args.patch);
  if (ops.length === 0) {
    return JSON.stringify({
      success: false,
      error:
        'edit_cells needs `cells`: [{ref: "B7", value: 42}, {ref: "D2", formula: "=SUM(B2:B9)"}] and the workbook `path`.'
    });
  }
  const sheetName =
    typeof args.sheet === "string" && args.sheet.trim() ? args.sheet.trim() : undefined;
  // One cell-edit plane: the cells become edit_document set ops (surgical, before → after).
  const { editDocument } = await import("../../office-edit/edit-document.js");
  const { editCellsAsDocumentOps } = await import("../../office-edit/edit-cells-alias.js");
  const outcome = await editDocument(target.abs, editCellsAsDocumentOps(ops, sheetName), {
    beforeWrite: (written) =>
      deps.checkpointManager?.recordBeforeWrite(
        written === target.abs ? target.checkpointPath : written
      )
  });
  if ("error" in outcome)
    return JSON.stringify({ success: false, error: outcome.error, path: target.rel });
  const outputRel =
    outcome.outputAbs === target.abs
      ? target.rel
      : path.join(path.dirname(target.rel), path.basename(outcome.outputAbs));
  const failureNote = outcome.failed.length
    ? ` ${outcome.failed.length} edit(s) failed: ${outcome.failed
        .slice(0, 6)
        .map((f) => f.reason)
        .join("; ")}.`
    : "";
  return JSON.stringify({
    success: outcome.written || outcome.failed.length === 0,
    path: outputRel,
    writtenPaths: outcome.written ? [outputRel] : [],
    format: "xlsx",
    mode: "edit_cells",
    status: !outcome.written ? "no-change" : outcome.failed.length ? "partial" : "ok",
    ...(outcome.written ? {} : { unchanged: true }),
    edits: outcome.changes,
    ...(outcome.failed.length ? { failed: outcome.failed } : {}),
    ...(outcome.note ? { note: outcome.note } : {}),
    ...(outcome.textLooksLikeFormula ? { textLooksLikeFormula: outcome.textLooksLikeFormula } : {}),
    message: `Edited ${outputRel}${sheetName ? ` (sheet "${sheetName}")` : ""}: ${outcome.changes.length} change(s).${failureNote} Check the before → after lines; mention the changed cells once, do not paste the workbook.`
  });
}

type SpreadsheetIncoming = ReturnType<typeof parseXlsxSpec>;

/** Where the workbook lands. */
function resolveXlsxTarget(
  args: Record<string, unknown>,
  workspaceRoot: string,
  deps: SpreadsheetToolDeps,
  mode: OfficeMutateMode
) {
  const title = typeof args.title === "string" ? truncate(args.title.trim(), 200, "") : "";
  const explicitPath = typeof args.path === "string" && args.path.trim() ? args.path.trim() : "";
  const requestedPath = explicitPath || `documents/${titleFileStem(title, "workbook")}.xlsx`;
  const withExtension = requestedPath.toLowerCase().endsWith(".xlsx")
    ? requestedPath
    : `${requestedPath}.xlsx`;
  return resolveDeliverableFileTarget(
    withExtension,
    {
      workspaceRoot,
      ...(deps.grants ? { grants: deps.grants } : {})
    },
    { explicit: Boolean(explicitPath), mode: mode === "create" ? "create" : "update" }
  );
}

/** The sheets of an `append` / `patch` call merged into the workbook stored beside the file. */
interface MergedWorkbook {
  incoming: SpreadsheetIncoming;
  patchApplied: OfficePatchApplied[];
  deliveredRows: number;
  formulaText: FormulaTextCell[];
}

/** `append`: the sheets after the stored ones. */
function appendSheets(
  sidecar: { spec: XlsxSpec },
  incoming: SpreadsheetIncoming,
  args: Record<string, unknown>,
  deliveredRows: number
): MergedWorkbook {
  return {
    incoming: {
      ...overlayXlsxMeta(sidecar.spec, incoming, args),
      sheets: [...sidecar.spec.sheets, ...incoming.sheets],
      dropped: incoming.dropped
    },
    patchApplied: [],
    deliveredRows,
    formulaText: sheetFormulaText(incoming.sheets, sidecar.spec.sheets.length + 1)
  };
}

/** `patch`: replace / delete / insert sheets by index. */
function patchSheets(
  sidecar: { spec: XlsxSpec },
  incoming: SpreadsheetIncoming,
  args: Record<string, unknown>,
  patchEntries: unknown[]
): MergedWorkbook {
  let deliveredRows = 0;
  const formulaText: FormulaTextCell[] = [];
  // Rows/columns/charts a patch sheet lost; an unreadable sheet is reported by applyIndexedPatch.
  const sheetDropped: OfficeDroppedItem[] = [];
  const patches = patchEntries.map((entry) => {
    const record = coerceObject(entry);
    const parsed =
      record && record.delete !== true
        ? parseSheet(
            record.sheet ?? record,
            incoming.theme ?? sidecar.spec.theme,
            Number(record.index) || 0
          )
        : null;
    if (parsed?.sheet) {
      sheetDropped.push(...parsed.dropped);
      deliveredRows += parsed.sheet.rows.length;
      formulaText.push(...sheetFormulaText([parsed.sheet], (Number(record?.index) || 0) + 1));
    }
    const insert = officePatchInsert(record?.insert);
    return {
      index: typeof record?.index === "number" ? record.index : -1,
      delete: record?.delete === true,
      ...(insert ? { insert } : {}),
      ...(parsed?.sheet ? { item: parsed.sheet } : {})
    };
  });
  const patched = applyIndexedPatch(
    sidecar.spec.sheets,
    patches,
    "sheet",
    (sheet) => spreadsheetSheetInventory([sheet])[0]?.preview
  );
  // sheets[] next to mode "patch" is not applied — say so instead of losing it.
  const unusedSheets: OfficeDroppedItem[] = coerceArray(args.sheets).map((_, index) => ({
    index,
    kind: "sheet",
    reason:
      'mode "patch" applies patch[] only — send this sheet as patch[].sheet or with mode "append"'
  }));
  const patchedSpec: SpreadsheetIncoming = {
    ...overlayXlsxMeta(sidecar.spec, incoming, args),
    sheets: patched.items,
    dropped: [...unusedSheets, ...sheetDropped, ...patched.dropped]
  };
  return { incoming: patchedSpec, patchApplied: patched.applied, deliveredRows, formulaText };
}

/** The workbook bytes, with the template workbook as base file when one was given. */
async function renderWorkbook(
  spec: XlsxSpec,
  args: Record<string, unknown>,
  workspaceRoot: string,
  deps: SpreadsheetToolDeps,
  renderWarnings: string[]
): Promise<{ buffer: Buffer } | { error: string }> {
  const template = await resolveOfficeTemplate(args.template, spec.template, {
    workspaceRoot,
    grants: deps.grants ?? []
  });
  if ("error" in template) return { error: template.error };
  if (template.ref && template.parts) {
    spec.template = template.ref;
    const t = template.parts.theme;
    spec.theme = {
      ...(t.bodyFont ? { font: t.bodyFont } : {}),
      ...(t.accent ? { headerFill: t.accent } : {}),
      ...spec.theme
    };
  }
  delete (spec as { dropped?: unknown }).dropped;
  // A template workbook is the base file: its theme, cell styles and fonts stay, its sheets are replaced.
  const templateBytes =
    template.abs && /\.(xlsx|xltx|xlsm|xltm)$/i.test(template.abs)
      ? await readFile(template.abs)
      : undefined;
  return {
    buffer: await buildXlsx(spec, {
      warnings: renderWarnings,
      ...(templateBytes ? { template: templateBytes } : {})
    })
  };
}

/** What one create_spreadsheet write produced, for the result the model reads. */
interface XlsxWriteOutcome {
  mode: OfficeMutateMode;
  target: { rel: string; redirect?: PathRedirect };
  spec: XlsxSpec;
  dropped: OfficeDroppedItem[];
  incomingCount: number;
  sentRows: number;
  deliveredRows: number;
  formulaText: FormulaTextCell[];
  sheetSources: RefSourceBinding[];
  patchApplied: OfficePatchApplied[];
  renderWarnings: string[];
  replacedNote: string;
  bytes: number;
  unchanged: boolean;
}

/** The `create_spreadsheet` result JSON: counts, fidelity and the message. */
function spreadsheetWriteResult(args: Record<string, unknown>, o: XlsxWriteOutcome): string {
  const { mode, target, spec, sheetSources, replacedNote, renderWarnings, unchanged } = o;
  const { sentRows, deliveredRows, patchApplied, incomingCount, bytes } = o;
  const incoming = { dropped: o.dropped };
  const formulaReport = formulaTextReport(o.formulaText, "cell");
  const warning = [
    replacedNote,
    formatDroppedWarning(incoming.dropped),
    formulaReport?.sentence ?? "",
    renderWarnings.length ? `Rendering: ${renderWarnings.join("; ")}.` : ""
  ]
    .filter(Boolean)
    .join(" ");
  const rows = countRows(spec.sheets);
  const requestedSheets =
    mode === "patch"
      ? coerceArray(args.patch ?? args.patches).length
      : coerceArray(args.sheets).length;
  const applied = mode === "patch" ? requestedSheets : incomingCount;
  const inventory = spreadsheetSheetInventory(spec.sheets);
  const patchReport = appliedPatchReport(patchApplied, "sheet");
  return JSON.stringify(
    markUnchangedWrite(
      {
        success: true,
        path: target.rel,
        ...(target.redirect ? { path_redirected: target.redirect } : {}),
        writtenPaths: [target.rel],
        format: "xlsx",
        bytes: bytes,
        mode,
        status: incoming.dropped.length > 0 ? "partial" : "ok",
        dropped: incoming.dropped,
        ...(formulaReport ? { textLooksLikeFormula: formulaReport.refs } : {}),
        inventory,
        ...patchReport.fields,
        mutate: {
          requested: requestedSheets,
          applied,
          total: spec.sheets.length
        },
        _fidelity: {
          ...officeFidelity(
            { sheets: requestedSheets, rows: sentRows },
            { sheets: applied, rows: deliveredRows },
            incoming.dropped
          ),
          total: { sheets: spec.sheets.length, rows }
        },
        ...(sheetSources.length > 0 ? { dataSources: sheetSources } : {}),
        ...(warning ? { warning } : {}),
        message: unchanged
          ? `${unchangedWriteMessage(target.rel)}${warning ? ` WARNING: ${warning}` : ""}`
          : `Created XLSX (${spec.sheets.length} sheet(s), ${rows} row(s))${sourcesNote(sheetSources)}${mode === "append" ? ` — appended ${applied}, total ${spec.sheets.length}` : ""} at ${target.rel}.${patchReport.sentence}${warning ? ` WARNING: ${warning}` : ""} Mention this path to the user once; do not paste the file contents. Use inventory[].index with mode "patch" to replace/delete/insert.`
      },
      unchanged
    )
  );
}

export async function handleSpreadsheetTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: SpreadsheetToolDeps
): Promise<string | null> {
  if (name !== "create_spreadsheet") return null;
  const fail = (error: string) => JSON.stringify({ success: false, error });

  try {
    if (args.mode === "edit_cells") return await editCellsResult(workspaceRoot, args, deps);

    const mode = resolveOfficeMode(args.mode, args);
    const target = resolveXlsxTarget(args, workspaceRoot, deps, mode);
    const refContext = { workspaceRoot, grants: deps.grants ?? [] };
    const sheetSources = await resolveSheetSources(args, refContext);
    await resolveChartSources(args, ["sheets", "patch", "patches"], refContext);
    let incoming = parseXlsxSpec(args);
    let patchApplied: OfficePatchApplied[] = [];
    const incomingCount = incoming.sheets.length;
    let formulaText = mode === "patch" ? [] : sheetFormulaText(incoming.sheets, 1);
    const patchEntries = mode === "patch" ? coerceArray(args.patch ?? args.patches) : [];
    // Fidelity counts what the call SENT (after `from` filled rows in), not what
    // survived parsing — measured after parsing, a lost row could never show.
    const sentRows = sentRowCount(
      mode === "patch"
        ? patchEntries.map((entry) => {
            const record = coerceObject(entry);
            return record?.delete === true ? null : (record?.sheet ?? record);
          })
        : coerceArray(args.sheets)
    );
    let deliveredRows = countRows(incoming.sheets);
    if (mode === "append" || mode === "patch") {
      const mutable = await readMutableOfficeSidecar<XlsxSpec>(
        target,
        "xlsx",
        "create_spreadsheet"
      );
      if ("error" in mutable) return fail(mutable.error);
      const merged =
        mode === "append"
          ? appendSheets(mutable.sidecar, incoming, args, deliveredRows)
          : patchSheets(mutable.sidecar, incoming, args, patchEntries);
      ({ incoming, patchApplied, deliveredRows, formulaText } = merged);
    }

    if (incoming.sheets.length === 0) {
      return fail(
        "create_spreadsheet needs `sheets`: [{name?, columns, rows, widths?, zebra?, theme?, freezePanes?, mergeCells?}]. Cells may be values or {value, formula, numFmt, bold, fill, link}."
      );
    }

    const spec: XlsxSpec = { ...incoming };
    const renderWarnings: string[] = [];
    const rendered = await renderWorkbook(spec, args, workspaceRoot, deps, renderWarnings);
    if ("error" in rendered) return fail(rendered.error);
    const { buffer } = rendered;
    const baseline = await readOfficeRenderBaseline(target);
    const replacedNote = mode === "create" ? replacedEditsNote(baseline) : "";
    deps.checkpointManager?.recordBeforeWrite(target.checkpointPath);
    await writeFileAtomicAsync(target.abs, buffer);
    const { unchanged } = await saveOfficeSidecar(
      target,
      "xlsx",
      spec,
      deps.checkpointManager,
      baseline
    );
    return spreadsheetWriteResult(args, {
      mode,
      target,
      spec,
      dropped: incoming.dropped,
      incomingCount,
      sentRows,
      deliveredRows,
      formulaText,
      sheetSources,
      patchApplied,
      renderWarnings,
      replacedNote,
      bytes: buffer.length,
      unchanged
    });
  } catch (error) {
    return fail(unknownErrorMessage(error, "create_spreadsheet failed"));
  }
}
