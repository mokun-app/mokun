import type { OfficeIgnoredItem } from "../office-dropped.js";
import type { EditableKind } from "../../contracts/editable-kind.js";

export const MAX_EDIT_DOCUMENT_OPS = 100; // @provenance contract edit_document tells the model to batch by it

export type Raw = Record<string, unknown>;

export interface EditDocumentFailure {
  index: number;
  op: string;
  reason: string;
}

export interface EditDocumentOutcome {
  kind: EditableKind;
  /** Where the result was written (the file itself, or an `(edited)` copy). */
  outputAbs: string;
  changes: string[];
  failed: EditDocumentFailure[];
  note?: string;
  /** Cells written as text that read like a formula (capped); they stay text. */
  textLooksLikeFormula?: string[];
  /** Keys of applied ops that the op never read — reported, never silently dropped. */
  ignored?: OfficeIgnoredItem[];
  written: boolean;
  /** Additional files written (PDF split / extract). */
  extraOutputs?: string[];
}

export type { EditableKind };
