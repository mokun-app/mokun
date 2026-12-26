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

export interface StoreAttachment {
  id: string;
  label: string;
  originalPath?: string;
  kind?: "image" | "document";
  mediaClass?: "image" | "document" | "tabular" | "archive" | "audio" | "video" | "binary";
  mediaType?: string;
  bytes?: number;
  status?: "ready" | "limited";
  chars?: number;
  limitation?: { code: string; message: string };
  reference?: StoreAttachmentReference;
}

/**
 * A context reference the user picked rather than a file they attached (the
 * browser pane's element picker): clients render it as a reference chip and
 * never list it among the chat's files.
 */
export interface StoreAttachmentReference {
  kind: "browser_element";
  url: string;
  title?: string;
  tag: string;
  selector: string;
  role?: string;
  name?: string;
  /**
   * A design viewer's selection of a page file: the selector of every selected
   * element, in order (`selector` is the first). Absent when the selection was
   * capped, so a present list is the whole selection.
   */
  selectors?: string[];
}

export interface StoreDocumentAttachment {
  id: string;
  filename: string;
  chars?: number;
  originalPath?: string;
  /** Source file size in bytes — lets remote clients label Size without disk access. */
  sourceBytes?: number;
  kind?: DocumentKind;
  sourceHash?: string;
  detectedMediaType?: string;
  extractionOutcome?: "complete" | "partial" | "failed" | "unavailable";
  truncated?: boolean;
  unitCount?: number;
  error?: string;
  limitation?: { code: string; message: string };
  reference?: StoreAttachmentReference;
}
