/**
 * `read_artifact` on a Word / Excel / PowerPoint file: the view a model edits
 * against, never the ZIP bytes. Like a whiteboard's outline, it is the file's
 * text plus the inventory the create_* tool patches by — so "rename the
 * heading" becomes one `patch` on an index, not a guessed rebuild of the whole
 * file (or a shell attempt to unzip and rewrite OOXML).
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { stat } from "node:fs/promises";
import path from "node:path";
import { documentBlockInventory } from "../../document-block-inventory.js";
import type { DocumentBlock } from "../../document-writer-types.js";
import { extractDocumentText } from "../../document-extractor.js";
import type { OfficeInventoryEntry } from "../../office-dropped.js";
import { readOfficeSidecar, type OfficeSidecarKind } from "../../office-sidecar.js";
import type { SlideSpec } from "../../presentation-generator-types.js";
import { presentationSlideInventory } from "../../presentation-spec-normalizer.js";
import { spreadsheetSheetInventory } from "./spreadsheet-spec-parse.js";
import { unknownErrorMessage, noteSuppressedError } from "../../../utils/unknown-error.js";

import { truncate } from "../../../utils/text-utils.js";
const OFFICE_TOOLS: Record<string, { kind: OfficeSidecarKind; tool: string; unit: string }> = {
  ".docx": { kind: "docx", tool: "create_document", unit: "block" },
  ".xlsx": { kind: "xlsx", tool: "create_spreadsheet", unit: "sheet" },
  ".pptx": { kind: "pptx", tool: "create_presentation", unit: "slide" }
};

function inventoryOf(
  kind: OfficeSidecarKind,
  spec: Record<string, unknown>
): Array<OfficeInventoryEntry | { index: number; preview: string }> {
  if (kind === "docx") return documentBlockInventory((spec.blocks ?? []) as DocumentBlock[]);
  if (kind === "pptx") return presentationSlideInventory((spec.slides ?? []) as SlideSpec[]);
  return spreadsheetSheetInventory(
    (spec.sheets ?? []) as Parameters<typeof spreadsheetSheetInventory>[0]
  );
}

const GRID_ROWS = 30;

/**
 * A workbook's sheets as A1-addressed rows ("Row 1 (header): A1 Monat | B1
 * Umsatz"): edit_document targets cells by address, and a model that sees only
 * data rows writes row N+1 into row N (overwriting an existing row).
 */
function sheetGrid(spec: Record<string, unknown>): string {
  const sheets = (spec.sheets ?? []) as Array<{
    name?: string;
    columns?: unknown[];
    rows?: unknown[][];
  }>;
  const letter = (index: number): string => {
    let out = "";
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
      out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    return out;
  };
  const show = (cell: unknown): string => {
    const value =
      cell !== null && typeof cell === "object" && "value" in cell
        ? (cell as { value: unknown }).value
        : cell;
    return value === null || value === undefined ? "" : asScalarString(value).slice(0, 40);
  };
  return sheets
    .map((sheet, index) => {
      const table = [sheet.columns ?? [], ...(sheet.rows ?? [])];
      const lines = table
        .slice(0, GRID_ROWS)
        .map(
          (row, r) =>
            `Row ${r + 1}${r === 0 && sheet.columns?.length ? " (header)" : ""}: ` +
            row.map((cell, c) => `${letter(c)}${r + 1} ${show(cell)}`).join(" | ")
        );
      const more =
        table.length > GRID_ROWS
          ? [`… ${table.length - GRID_ROWS} more rows (last is row ${table.length})`]
          : [];
      return [`Sheet ${index + 1}${sheet.name ? ` "${sheet.name}"` : ""}:`, ...lines, ...more].join(
        "\n"
      );
    })
    .join("\n\n");
}

/** The editable view of an Office artifact, or null when `abs` is not one. */
export async function readOfficeArtifactView(
  abs: string,
  rel: string,
  maxChars: number
): Promise<Record<string, unknown> | null> {
  const office = OFFICE_TOOLS[path.extname(abs).toLowerCase()];
  if (
    !office ||
    !(await stat(abs)
      .then((info) => info.isFile())
      .catch((error: unknown) => {
        noteSuppressedError("artifact-office-read.readOfficeArtifactView", error, "probe");
        return false;
      }))
  )
    return null;
  const sidecar = await readOfficeSidecar<Record<string, unknown>>(abs);
  const spec = sidecar?.kind === office.kind ? sidecar.spec : undefined;
  let text = "";
  let extractError: string | undefined;
  if (spec && office.kind === "xlsx") {
    text = sheetGrid(spec);
  } else {
    try {
      text = (await extractDocumentText(abs, { purpose: "context" })).text;
    } catch (error) {
      extractError = unknownErrorMessage(error);
    }
  }
  const message = spec
    ? `Edit with ${office.tool} mode "patch" on inventory[].index — send only what changes: a patch merges into the ${office.unit} ` +
      `it names (a new title keeps the rest). mode "append" adds at the end. Never recreate the file to change one part.`
    : office.kind === "xlsx"
      ? 'No Mokun spec for this workbook: change cells in place with edit_document [{op: "set", ref: "B7", value|formula}].'
      : "Not written by Mokun (no spec to patch): change it in place with edit_document (replace_text, fill_placeholders, …) — everything else in the file stays as it was.";
  return {
    success: true,
    path: rel,
    kind: office.kind,
    contentMode: "office-outline",
    content: text.length > maxChars ? `${truncate(text, maxChars, "")}\n… (truncated)` : text,
    ...(extractError ? { extractError } : {}),
    ...(spec ? { inventory: inventoryOf(office.kind, spec) } : {}),
    message
  };
}
