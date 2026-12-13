import { formatNumberCode } from "./document/formats/xlsx-number-format.js";
import type { DocumentTheme, OfficeSheetCell } from "./document-writer-types.js";

export const DEFAULT_THEME: Required<
  Pick<
    DocumentTheme,
    "headerFill" | "headerColor" | "zebraFill" | "borderColor" | "font" | "fontSize"
  >
> = {
  headerFill: "1F3864",
  headerColor: "FFFFFF",
  zebraFill: "F2F5FA",
  borderColor: "C9D2DE",
  font: "Calibri",
  fontSize: 11
};

export function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const hex = raw.trim().replace(/^#/, "").toUpperCase();
  return /^[0-9A-F]{6}$/.test(hex) ? hex : fallback;
}

export function resolveTheme(...themes: Array<DocumentTheme | undefined>): typeof DEFAULT_THEME {
  const merged = Object.assign({}, ...themes.filter(Boolean)) as DocumentTheme;
  return {
    headerFill: normalizeHexColor(merged.headerFill, DEFAULT_THEME.headerFill),
    headerColor: normalizeHexColor(merged.headerColor, DEFAULT_THEME.headerColor),
    zebraFill: normalizeHexColor(merged.zebraFill, DEFAULT_THEME.zebraFill),
    borderColor: normalizeHexColor(merged.borderColor, DEFAULT_THEME.borderColor),
    font:
      typeof merged.font === "string" && merged.font.trim()
        ? merged.font.trim()
        : DEFAULT_THEME.font,
    fontSize:
      typeof merged.fontSize === "number" && merged.fontSize >= 6 && merged.fontSize <= 72
        ? merged.fontSize
        : DEFAULT_THEME.fontSize
  };
}

/** Display text of a shared cell: numbers through their numFmt (Excel codes), else the value. */
export function formatOfficeCell(cell: OfficeSheetCell | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell !== "object") return cellText(cell);
  const value = cell.value ?? null;
  if (typeof value === "number" && cell.numFmt) return formatNumberCode(value, cell.numFmt);
  return cellText(value);
}

/** Numeric cells (plain or rich) — right-aligned by the table renderers. */
export function isNumericCell(cell: OfficeSheetCell | undefined): boolean {
  return (
    typeof cell === "number" ||
    (cell !== null && typeof cell === "object" && typeof cell.value === "number")
  );
}

export function cellText(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  return String(value);
}
