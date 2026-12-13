/**
 * Taking over the newer version of a copied page as the runtime reports it
 * (`previewTakeOver`, `takeOver`): the elements that differ between the copy
 * and its source, each as data (`tag` and shown `text`; the element name comes
 * from `design-element-name.ts`) with who changed it. Tolerant wire readers
 * only — the runtime owns the three-way merge, clients word it.
 */

import { lineageField, type ArtifactLineageView } from "./artifact-lineage.js";
import { isRecord } from "./is-record.js";

/** `theirs`: only the source changed it (taken); `ours`: only the copy did (kept); `both`: a conflict. */
export type TakeOverSide = "theirs" | "ours" | "both";
export type TakeOverAction = "changed" | "added" | "removed" | "reordered";

export interface TakeOverChangeView {
  /** Opaque; the key of `takeOver`'s `resolutions`. */
  id: string;
  side: TakeOverSide;
  action: TakeOverAction;
  /** The element's tag; `style` for a rule of the page's design edits (`text` is its selector). */
  tag: string;
  text?: string;
}

export interface TakeOverPreviewView {
  changes: TakeOverChangeView[];
  /** Exact even when `changes` is cut (`truncated`). */
  counts: Record<TakeOverSide, number>;
  truncated: boolean;
  conflicts: boolean;
  /** The copy kept no base: every difference is a conflict. */
  twoWay: boolean;
  /** The copy and its source are the same page. */
  upToDate: boolean;
  /** The page's modification time: `expectedModifiedAtMs` of `takeOver`. */
  modifiedAtMs?: number;
  lineage?: ArtifactLineageView;
}

export interface TakeOverResultView {
  /** False when the page needed no change (only the copy's base moved). */
  written: boolean;
  modifiedAtMs?: number;
  /** `both`: the source page as it was written next to the page. */
  variantRef?: string;
}

const SIDES: readonly TakeOverSide[] = ["theirs", "ours", "both"];
const ACTIONS: readonly TakeOverAction[] = ["changed", "added", "removed", "reordered"];

function readChange(value: unknown): TakeOverChangeView | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  return {
    id: value.id,
    // What a newer runtime may add is shown as a conflict the user looks at, never silently taken.
    side: SIDES.find((side) => side === value.side) ?? "both",
    action: ACTIONS.find((action) => action === value.action) ?? "changed",
    tag: typeof value.tag === "string" ? value.tag : "",
    ...(typeof value.text === "string" && value.text ? { text: value.text } : {})
  };
}

function readCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

/** The preview of an answer; null when the runtime refused it (the page is no copy, its source is gone). */
export function readTakeOverPreview(result: unknown): TakeOverPreviewView | null {
  if (!isRecord(result) || result.success !== true) return null;
  const changes = Array.isArray(result.changes)
    ? result.changes.flatMap((entry) => readChange(entry) ?? [])
    : [];
  const counts = isRecord(result.counts) ? result.counts : {};
  const listed = (side: TakeOverSide) => changes.filter((change) => change.side === side).length;
  const view: TakeOverPreviewView = {
    changes,
    counts: {
      theirs: readCount(counts.theirs, listed("theirs")),
      ours: readCount(counts.ours, listed("ours")),
      both: readCount(counts.both, listed("both"))
    },
    truncated: result.truncated === true,
    conflicts: result.conflicts === true || readCount(counts.both, listed("both")) > 0,
    twoWay: result.twoWay === true,
    upToDate: result.upToDate === true,
    ...lineageField(result.lineage)
  };
  if (typeof result.modifiedAtMs === "number") view.modifiedAtMs = result.modifiedAtMs;
  return view;
}

/** The outcome of a take-over that landed; null when the runtime refused it. */
export function readTakeOverResult(result: unknown): TakeOverResultView | null {
  if (!isRecord(result) || result.success !== true) return null;
  return {
    written: result.written !== false,
    ...(typeof result.modifiedAtMs === "number" ? { modifiedAtMs: result.modifiedAtMs } : {}),
    ...(typeof result.variantRef === "string" && result.variantRef
      ? { variantRef: result.variantRef }
      : {})
  };
}
