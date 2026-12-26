/** The `create_spreadsheet` result the model reads: warnings, counts, fidelity and the message. */

import { type XlsxSpec } from "../../document-writer.js";
import {
  formatDroppedWarning,
  officeFidelity,
  type OfficeDroppedItem
} from "../../office-dropped.js";
import {
  appliedPatchReport,
  type OfficeMutateMode,
  type OfficePatchApplied
} from "../../office-sidecar.js";
import { unchangedWriteMessage } from "../../write-result-contract.js";
import { markUnchangedWrite } from "../../write-result-contract.js";
import { coerceArray } from "../../office-table-normalize.js";
import { type FormulaTextCell } from "../../office-formula-text.js";
import { formulaTextReport } from "../../office-formula-text.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { type RefSourceBinding } from "../../chart/chart-source.js";
import { countRows, sourcesNote, spreadsheetSheetInventory } from "./spreadsheet-spec-parse.js";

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
export function spreadsheetWriteResult(args: Record<string, unknown>, o: XlsxWriteOutcome): string {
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
