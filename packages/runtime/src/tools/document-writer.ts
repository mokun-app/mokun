/**
 * Office document generation — spec-driven DOCX and XLSX renderers.
 *
 * The model produces a COMPACT JSON spec; a deterministic renderer turns it
 * into a real Office file.
 */

export type {
  DocumentBlock,
  DocumentHeaderFooter,
  DocumentImageSpec,
  DocumentProperties,
  DocumentQuoteSpec,
  DocumentTableSpec,
  DocumentTextRun,
  DocumentTheme,
  DocxSpec,
  XlsxMergeRange,
  XlsxSheetSpec,
  XlsxSpec
} from "./document-writer-types.js";
export type { OfficeRichCell, OfficeSheetCell } from "./office-table-normalize.js";
export { normalizeHexColor } from "./document-writer-theme.js";
export { buildDocx } from "./document-writer-docx.js";
export { buildXlsx } from "./document-writer-xlsx.js";
