/**
 * A design page's undo / redo as the runtime reports it (`designPageHistory`,
 * `undoDesignPage`, `redoDesignPage`): the changes Undo takes back and the
 * ones Redo re-applies, whoever made them. Wire readers and the one rule of
 * what is reachable now; the runtime owns the history itself.
 */

import { lineageField, type ArtifactLineageView } from "./artifact-lineage.js";
import { isRecord } from "./is-record.js";

export interface DesignPageChangeView {
  /** The checkpoint run that recorded the change (`expectedId` of the next step). */
  id: string;
  source: "user" | "model";
  kind: string;
  /** Empty for a `copy`: worded from `lineage`. */
  label: string;
  startedAt: number;
  /** `copy` only: where the page was copied from and at which version. */
  lineage?: ArtifactLineageView;
}

export interface DesignPageHistoryView {
  /** What Undo takes back, newest first. */
  changes: DesignPageChangeView[];
  /** What Redo re-applies, the one undone last first. */
  redo: DesignPageChangeView[];
  /** A copied page: its history starts with the copy (`start` of `designPageHistory`); never a step. */
  start?: DesignPageChangeView;
  /** The chat is running: a step answers `page_busy`. */
  busy: boolean;
  /** False: something else wrote the page since its newest change, a step answers `stale`. */
  intact: boolean;
}

function readChange(value: unknown): DesignPageChangeView | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  return {
    id: value.id,
    source: value.source === "user" ? "user" : "model",
    kind: typeof value.kind === "string" ? value.kind : "run",
    label: typeof value.label === "string" ? value.label : "",
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0,
    ...lineageField(value.lineage)
  };
}

function readChanges(value: unknown): DesignPageChangeView[] {
  return Array.isArray(value) ? value.flatMap((entry) => readChange(entry) ?? []) : [];
}

/** The history of an answer; null when the runtime refused it (the page has none to offer). */
export function readDesignPageHistory(result: unknown): DesignPageHistoryView | null {
  if (!isRecord(result) || result.success !== true) return null;
  return {
    changes: readChanges(result.changes),
    redo: readChanges(result.redo),
    ...(readChange(result.start) ? { start: readChange(result.start)! } : {}),
    busy: result.busy === true,
    intact: result.intact !== false
  };
}

/** The changes a step can take now: none while the chat runs, or once the page left its history. */
export function historyReach(history: DesignPageHistoryView | null): {
  undo: DesignPageChangeView | null;
  redo: DesignPageChangeView | null;
} {
  if (!history || history.busy || !history.intact) return { undo: null, redo: null };
  return { undo: history.changes[0] ?? null, redo: history.redo[0] ?? null };
}

/** Why a step did not land: the runtime's localized text, and its code when it named one. */
export interface DesignPageStepFailure {
  text: string | null;
  code: string | null;
}

/** The failure of an undo / redo answer; null when the step landed. */
export function readDesignPageStepFailure(result: unknown): DesignPageStepFailure | null {
  if (!isRecord(result) || result.success !== false) return null;
  return {
    text: typeof result.error === "string" && result.error ? result.error : null,
    code: typeof result.code === "string" ? result.code : null
  };
}

/** Failures after which the lists the client holds are out of date: read them again. */
export function stepFailureStalesHistory(failure: DesignPageStepFailure): boolean {
  return (
    failure.code === "stale" ||
    failure.code === "nothing_to_undo" ||
    failure.code === "nothing_to_redo" ||
    failure.code === "page_busy"
  );
}

/** The page's modification time after a step that landed: the baseline of the next write. */
export function readDesignPageStepTime(result: unknown): number | undefined {
  return isRecord(result) && typeof result.modifiedAtMs === "number"
    ? result.modifiedAtMs
    : undefined;
}
