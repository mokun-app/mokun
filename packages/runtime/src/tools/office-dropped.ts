/**
 * Explicit dropped-content reporting for Office tools.
 *
 * Silent slice() was the class: the file succeeded, the model thought the
 * omitted blocks/sheets/slides were in the artifact. One shape for every
 * office renderer — index + kind + reason — so airlock fidelity and the
 * tool result stay in sync.
 */

export type OfficeDroppedKind =
  | "block"
  | "sheet"
  | "slide"
  | "table"
  | "row"
  | "column"
  | "bullet"
  | "textbox"
  | "chart";

export interface OfficeDroppedItem {
  index: number;
  kind: OfficeDroppedKind;
  reason: string;
  id?: string;
}

export function capWithDropped<T>(
  items: T[],
  max: number,
  kind: OfficeDroppedKind,
  reason: string
): { kept: T[]; dropped: OfficeDroppedItem[] } {
  if (items.length <= max) return { kept: items, dropped: [] };
  return {
    kept: items.slice(0, max),
    dropped: items.slice(max).map((_, offset) => ({
      index: max + offset,
      kind,
      reason
    }))
  };
}

export function formatDroppedWarning(dropped: OfficeDroppedItem[]): string | undefined {
  if (dropped.length === 0) return undefined;
  const preview = dropped
    .slice(0, 12)
    .map((item) => `${item.kind}[${item.index}]${item.id ? `:${item.id}` : ""} (${item.reason})`)
    .join("; ");
  const extra = dropped.length > 12 ? ` (+${dropped.length - 12} more)` : "";
  return `${dropped.length} item(s) OMITTED from the file: ${preview}${extra}. Re-send with mode "append" or raise the omitted items in a follow-up call.`;
}

/** Keys present on a block that belonged to another type and were not rendered. */
export interface OfficeIgnoredItem {
  index: number;
  keys: string[];
  reason: string;
}

export interface OfficeInventoryEntry {
  index: number;
  type: string;
  id?: string;
  preview: string;
}

export function formatIgnoredWarning(
  ignored: OfficeIgnoredItem[],
  opts?: { unit?: string; hint?: string }
): string | undefined {
  if (ignored.length === 0) return undefined;
  const unit = opts?.unit ?? "block";
  const hint =
    opts?.hint ??
    "One type per block — put figureList/bibliography/index/table/code on their own blocks.";
  const preview = ignored
    .slice(0, 8)
    .map((item) => `${unit}[${item.index}] ignored ${item.keys.join("/")}`)
    .join("; ");
  const extra = ignored.length > 8 ? ` (+${ignored.length - 8} more)` : "";
  return `${ignored.length} ${unit}(s) had extra keys that were not rendered: ${preview}${extra}. ${hint}`;
}

export function officeFidelity(
  requested: Record<string, number>,
  delivered: Record<string, number>,
  dropped: OfficeDroppedItem[]
): {
  requested: Record<string, number>;
  delivered: Record<string, number>;
  dropped: OfficeDroppedItem[];
} {
  return { requested, delivered, dropped };
}
