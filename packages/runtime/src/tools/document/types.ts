/**
 * Document plane — structured units for PDF / Office / spreadsheets.
 * One artifact model feeds attach disclosure, workspace_read, and page vision.
 */

export type DocumentKind =
  | "pdf"
  | "presentation"
  | "spreadsheet"
  | "word"
  | "epub"
  | "email"
  | "media"
  | "image"
  | "text"
  | "unknown";

export type DocumentUnitKind = "page" | "slide" | "sheet" | "section" | "body";

/** One row of a tabular sidecar — its address travels with it. */
export interface DocumentTableRow {
  /** 1-based source row (sheet row, or table row within a page/slide/docx table). */
  row: number;
  /** Anchor for the row, e.g. `Kosten!A14:F14` or `table=2` (row-precise for sheets). */
  ref: string;
  /** Display text per column (formatted numbers/dates). */
  cells: string[];
  /** Raw values per column where they differ from display (numbers, ISO dates). */
  raw?: Array<string | number | boolean | null>;
}

/**
 * Tabular sidecar of a unit: addresses live HERE, not in the prose text, so
 * analysis, retrieval and citations can map any row back to its source.
 */
export interface DocumentTable {
  /** Sheet name (xlsx) — absent for CSV and non-sheet tables. */
  sheet?: string;
  /** Range covered, e.g. `A1:F40` (sheets) — absent for page/slide/docx tables. */
  range?: string;
  /** 1-based index among the document's tables (docx/pptx/pdf) or sheet index. */
  index: number;
  /** Column addresses (sheet letters `A`… or `1`… for non-sheet tables). */
  columns: string[];
  /** Detected header row (source row number) and its labels. */
  headerRow?: number;
  headers?: string[];
  rows: DocumentTableRow[];
  /** Hidden rows/columns that were kept but marked (sheet only). */
  hiddenRows?: number[];
  hiddenColumns?: string[];
}
export type DocumentExtractionOutcome = "complete" | "partial" | "failed" | "unavailable";

export interface DocumentSourceFacts {
  declaredExtension: string;
  detectedMediaType: string;
  sourceBytes: number;
  sourceHash?: string;
  /** Package parts never opened (OLE objects, macros, ActiveX) — reported as a limitation. */
  excludedParts?: string[];
}

export interface DocumentUnit {
  kind: DocumentUnitKind;
  /** 1-based index within this kind. */
  index: number;
  /** Short label for outlines (slide title, sheet name, first heading). */
  title?: string;
  text: string;
  /** Canonical anchor of this unit (`Kosten!A1:F40`, `p=4`, `slide=7`, `section=2`). */
  ref?: string;
  /** Tabular sidecars (sheets: one; pages/slides/sections: any recognised tables). */
  tables?: DocumentTable[];
  /** The unit is hidden in the source (hidden sheet) — kept, marked. */
  hidden?: boolean;
  /** The unit was cut by a safety limit (cells / pages) — `partial`, never silent. */
  partial?: boolean;
  /** Content came from OCR (scanned page) rather than a text layer. */
  ocr?: boolean;
  /** OCR still read the page poorly after the high-resolution retry — look at the page image. */
  ocrLowQuality?: boolean;
}

export interface DocumentArtifact {
  filename: string;
  kind: DocumentKind;
  units: DocumentUnit[];
  /** Full structured markdown (all units joined). */
  text: string;
  charCount: number;
  truncated: boolean;
  /** True when pages/slides can be rasterized for vision. */
  visionCapable: boolean;
  extractionOutcome: DocumentExtractionOutcome;
  source: DocumentSourceFacts;
  error?: string;
  limitation?: { code: string; message: string };
}

export interface DocumentDisclosure {
  /** Model-facing body (outline-only or outline + preview units). */
  text: string;
  /** True when full text was omitted / truncated for context. */
  disclosed: boolean;
  unitCount: number;
  /** Exact number of complete units present in `text`; omitted for mid-unit truncation. */
  disclosedUnitCount?: number;
  kind: DocumentKind;
  visionCapable: boolean;
}
