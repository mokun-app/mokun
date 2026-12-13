/**
 * What a design-system import could not carry over (runtime
 * `importDesignSystem.warnings`, `design/design-warning.ts`): a stable `code`
 * and `text` the runtime words in the connection's UI language, like a design
 * error's reason. Shape-checked here; nothing is decided from the code.
 */

import { isRecord } from "./is-record.js";

export interface DesignImportWarning {
  code: string;
  text: string;
}

/** The notes an import left, shown with the system it made. */
export interface DesignImportNotes {
  systemId: string;
  title: string;
  warnings: DesignImportWarning[];
}

/** How an import ended, as the native port reports it. */
export interface DesignSystemImportOutcome {
  success: boolean;
  /** The new library entry. */
  systemId?: string;
  title?: string;
  warnings?: DesignImportWarning[];
  error?: string;
}

/** The result's `warnings` list: entries with text only; an absent or malformed list is empty. */
export function readImportWarnings(value: unknown): DesignImportWarning[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): DesignImportWarning[] => {
    if (!isRecord(entry) || typeof entry.text !== "string") return [];
    const text = entry.text.trim();
    return text ? [{ code: typeof entry.code === "string" ? entry.code : "", text }] : [];
  });
}
