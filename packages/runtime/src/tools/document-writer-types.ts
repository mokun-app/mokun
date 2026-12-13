/**
 * Shared Office spec types for the deterministic docx/xlsx renderers.
 */

import type { ChartSpec } from "./chart/chart-spec.js";
import type { OfficeRichCell, OfficeSheetCell } from "./office-table-normalize.js";

export interface DocumentTheme {
  headerFill?: string;
  headerColor?: string;
  zebraFill?: string;
  borderColor?: string;
  font?: string;
  fontSize?: number;
}

export interface DocumentTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  superscript?: boolean;
  subscript?: boolean;
  fontFamily?: string;
  fontSize?: number;
  fontColor?: string;
  link?: string;
  /** Internal bookmark target (cross-reference). */
  anchor?: string;
  /** Footnote emitted immediately after this run. */
  footnote?: string;
}

export interface DocumentCitationSpec {
  id: string;
  /** Document ref of a folder / attachment source (`Lizenzen.xlsx#Kosten!C5`) — renders as file · location. */
  ref?: string;
  author?: string;
  year?: string;
  title?: string;
  source?: string;
  url?: string;
  pages?: string;
}

export interface DocumentImageSpec {
  src: string;
  width?: number;
  height?: number;
  caption?: string;
  id?: string;
}

export interface DocumentQuoteSpec {
  text: string;
  author?: string;
  source?: string;
}

export interface DocumentTableSpec {
  columns: string[];
  /** Plain values or rich cells ({value, numFmt, bold, fill, align, …}) — the shared cell model. */
  rows: Array<Array<OfficeSheetCell>>;
  zebra?: boolean;
  theme?: DocumentTheme;
  /** Relative column widths (any unit; scaled to the page). */
  widths?: number[];
  /** 0-based merge ranges, row 0 = header row (same shape as spreadsheets). */
  mergeCells?: XlsxMergeRange[];
}

export interface DocumentBlock {
  id?: string;
  heading?: string;
  level?: number;
  paragraph?: string;
  runs?: DocumentTextRun[];
  bullets?: string[];
  numbered?: boolean;
  listStyle?: "bullet" | "numbered";
  table?: DocumentTableSpec;
  /** Chart from the shared spec — embedded as a picture. */
  chart?: ChartSpec;
  footnote?: string;
  /** Extra footnote texts on the same paragraph; renderer assigns markers. */
  footnotes?: string[];
  pageBreak?: boolean;
  alignment?: "left" | "center" | "right" | "justify";
  image?: DocumentImageSpec;
  quote?: DocumentQuoteSpec;
  toc?: { depth?: number; title?: string };
  code?: { language?: string; text: string };
  citation?: DocumentCitationSpec;
  xref?: { target: string; kind?: "heading" | "figure" | "citation" };
  indexEntry?: string | string[];
  figureList?: boolean;
  bibliography?: boolean;
  index?: boolean;
}

export interface DocumentHeaderFooter {
  text?: string;
  alignment?: "left" | "center" | "right";
  pageNumber?: boolean;
}

export interface DocumentProperties {
  author?: string;
  title?: string;
  subject?: string;
  keywords?: string;
  company?: string;
}

export interface DocxSpec {
  title?: string;
  /** Template ref (styles come from it); kept for append / patch re-renders. */
  template?: string;
  theme?: DocumentTheme;
  blocks: DocumentBlock[];
  properties?: DocumentProperties;
  header?: DocumentHeaderFooter;
  footer?: DocumentHeaderFooter;
  pageNumber?: boolean;
  citationStyle?: "apa" | "mla" | "chicago" | "harvard" | "din1505";
}

export interface XlsxMergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface XlsxSheetSpec {
  name?: string;
  columns: string[];
  rows: Array<Array<OfficeSheetCell>>;
  widths?: number[];
  zebra?: boolean;
  theme?: DocumentTheme;
  freezePanes?: { row?: number; col?: number };
  mergeCells?: XlsxMergeRange[];
  /** Charts placed as pictures beside the data (ExcelJS has no native charts). */
  charts?: ChartSpec[];
}

export interface XlsxSpec {
  theme?: DocumentTheme;
  /** Template ref (theme fonts / accent); kept for append / patch re-renders. */
  template?: string;
  sheets: XlsxSheetSpec[];
  properties?: DocumentProperties;
}

export type { OfficeRichCell, OfficeSheetCell };
