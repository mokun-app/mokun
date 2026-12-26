/**
 * create_spreadsheet — Excel (.xlsx) from a compact JSON spec.
 * Word lives on create_document; PowerPoint on create_presentation.
 * Sheet parsing, inventory and notes: `spreadsheet-spec-parse.ts`.
 */

import { readFile } from "node:fs/promises";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";
import { buildXlsx, type XlsxSpec } from "../../document-writer.js";
import { type OfficeDroppedItem } from "../../office-dropped.js";
import {
  applyIndexedPatch,
  officePatchInsert,
  type OfficeMutateMode,
  type OfficePatchApplied,
  readMutableOfficeSidecar,
  readOfficeRenderBaseline,
  replacedEditsNote,
  resolveOfficeMode,
  saveOfficeSidecar
} from "../../office-sidecar.js";
import { coerceArray, coerceObject } from "../../office-table-normalize.js";
import { titleFileStem } from "../../title-file-stem.js";
import { type FormulaTextCell } from "../../office-formula-text.js";
import { resolveDeliverableFileTarget } from "../../artifact/write-target.js";
import { type WorkspaceGrant } from "../../sandbox-roots.js";
import { resolveChartSources, resolveSheetSources } from "../../chart/chart-source.js";
import { resolveOfficeTemplate } from "./office-template.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import {
  countRows,
  overlayXlsxMeta,
  parseSheet,
  parseXlsxSpec,
  sentRowCount,
  sheetFormulaText,
  spreadsheetSheetInventory
} from "./spreadsheet-spec-parse.js";
import { truncate } from "../../../utils/text-utils.js";
import { editCellsResult } from "./spreadsheet-edit-cells.js";
import { spreadsheetWriteResult } from "./spreadsheet-write-result.js";
export interface SpreadsheetToolDeps {
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** Workspace grants — edit_cells reaches write grants; creates default into them. */
  grants?: readonly WorkspaceGrant[];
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

/** Fidelity counts what the call SENT (after `from` filled rows in), not what
 * survived parsing — measured after parsing, a lost row could never show. */
function sentRowsOfCall(
  args: Record<string, unknown>,
  mode: OfficeMutateMode,
  patchEntries: unknown[]
): number {
  return sentRowCount(
    mode === "patch"
      ? patchEntries.map((entry) => {
          const record = coerceObject(entry);
          return record?.delete === true ? null : (record?.sheet ?? record);
        })
      : coerceArray(args.sheets)
  );
}

/** `append` / `patch`: the incoming sheets merged into the spec stored beside the file. */
async function mergeIntoWorkbook(
  mode: "append" | "patch",
  target: ReturnType<typeof resolveXlsxTarget>,
  incoming: SpreadsheetIncoming,
  args: Record<string, unknown>,
  deliveredRows: number,
  patchEntries: unknown[]
): Promise<{ error: string } | MergedWorkbook> {
  const mutable = await readMutableOfficeSidecar<XlsxSpec>(target, "xlsx", "create_spreadsheet");
  if ("error" in mutable) return { error: mutable.error };
  return mode === "append"
    ? appendSheets(mutable.sidecar, incoming, args, deliveredRows)
    : patchSheets(mutable.sidecar, incoming, args, patchEntries);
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
    const sentRows = sentRowsOfCall(args, mode, patchEntries);
    let deliveredRows = countRows(incoming.sheets);
    if (mode === "append" || mode === "patch") {
      const merged = await mergeIntoWorkbook(
        mode,
        target,
        incoming,
        args,
        deliveredRows,
        patchEntries
      );
      if ("error" in merged) return fail(merged.error);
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
