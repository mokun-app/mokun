/**
 * Canvas "What changed" — Swift `FileChangePreview` / `CanvasChangesView`.
 * The runtime diffs the file against its state before the newest checkpoint
 * run that touched it (`fileChangePreview`); the client only renders.
 */

import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

export interface FileChange {
  /** The run that made the change (the request it answered). */
  label: string;
  changedAt: number | null;
  /** The run created the file — there is no earlier version. */
  created: boolean;
  /** Office / PDF files compare as their extracted text. */
  comparedAsDocument: boolean;
  diff: string;
  additions: number;
  deletions: number;
  truncated: boolean;
}

export type FileChangeView =
  | { kind: "change"; change: FileChange }
  | { kind: "error"; message: string };

export function readFileChangeResult(value: unknown): FileChangeView {
  if (!value || typeof value !== "object")
    return { kind: "error", message: uiText("app.domain.fileChange.noEarlier") };
  const record = value as Record<string, unknown>;
  if (record.success !== true) {
    return {
      kind: "error",
      message:
        typeof record.error === "string" ? record.error : uiText("app.domain.fileChange.noEarlier")
    };
  }
  return {
    kind: "change",
    change: {
      label: typeof record.label === "string" ? record.label : "",
      changedAt: typeof record.changedAt === "number" ? record.changedAt : null,
      created: record.created === true,
      comparedAsDocument: record.compared === "document",
      diff: typeof record.diff === "string" ? record.diff : "",
      additions: typeof record.additions === "number" ? record.additions : 0,
      deletions: typeof record.deletions === "number" ? record.deletions : 0,
      truncated: record.truncated === true
    }
  };
}

function relativeTime(changedAt: number, now: number): string {
  const seconds = Math.round((changedAt - now) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60]
  ];
  const format = new Intl.RelativeTimeFormat(formatLocale, { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(seconds, "second");
}

/** "+12 −3 · Polish the plan · 5 minutes ago", what was compared, and a cut note. */
export function fileChangeSummary(change: FileChange, now = Date.now()): string {
  const parts: string[] = [];
  if (!change.created) parts.push(`+${change.additions} −${change.deletions}`);
  const label = change.label.trim();
  if (label) parts.push(label.length > 80 ? `${label.slice(0, 79)}…` : label);
  if (change.changedAt !== null) parts.push(relativeTime(change.changedAt, now));
  if (change.comparedAsDocument) parts.push(uiText("app.domain.fileChange.comparedAsText"));
  if (change.truncated) parts.push(uiText("app.domain.fileChange.cutShort"));
  return parts.join(" · ");
}
