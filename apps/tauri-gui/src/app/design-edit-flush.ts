/**
 * How the Design tab's edits reach the page. A change a control makes shows at once (the live
 * preview) and is a draft; a flush writes every pending draft (style, text or runs, tokens, tweaks)
 * as ONE batch, so one page version is one undo step. Flushes run one after the other: each names the
 * page state the one before left, and a change made while one is on its way goes into the next.
 * The pure parts live here; the hook that owns the drafts is `use-design-edit.ts`.
 */

import type { DesignEditTargetView } from "../domain/design-edit.js";
import {
  tweakChanges,
  type DesignTweakValue,
  type DesignTweakView
} from "../domain/design-tweaks.js";
import { uiText } from "../i18n/ui-text.js";
import { asAlike, type AlikeWrite } from "./design-edit-alike.js";
import {
  pendingChanges,
  writeDraftChanges,
  writtenAfter,
  type DesignEditAnswer,
  type DesignEditRequest,
  type WrittenDrafts
} from "./design-edit-requests.js";
import type { DesignMomentTicket } from "./design-moment-clock.js";

/**
 * Quiet time after the last change before the drafts are written: a design choice that merges a
 * burst of stepper clicks, slider moves and typing into one page version.
 * @provenance design
 */
export const DESIGN_EDIT_SETTLE_MS = 700;

export type DesignEditMode = "off" | "editing" | "tweaking";

/** The drafts of one session, as one flush reads them. */
export interface DraftSnapshot {
  mode: DesignEditMode;
  target: DesignEditTargetView | null;
  tweaks: readonly DesignTweakView[];
  style: Record<string, string>;
  text: string;
  runs: string[] | null;
  tokens: Record<string, string>;
  tweakDrafts: Record<string, DesignTweakValue>;
  /** The style goes to every element of the target's kind. */
  alike?: AlikeWrite | null;
}

/** What the snapshot still has to write on top of `written`. */
export function pendingOf(snapshot: DraftSnapshot, written: WrittenDrafts): DesignEditRequest[] {
  const changes = pendingChanges({
    editing: snapshot.mode === "editing" ? snapshot.target : null,
    tweaking: snapshot.mode === "tweaking",
    style: snapshot.style,
    text: snapshot.text,
    runs: snapshot.runs,
    tokens: snapshot.tokens,
    tweaks: tweakChanges(snapshot.tweaks, snapshot.tweakDrafts),
    written
  });
  return changes.map((change) => asAlike(change, snapshot.alike ?? null));
}

/** What one session has written so far; a flush records each landed change here, whichever session is open by then. */
export interface WrittenRecord {
  written: WrittenDrafts;
}

/**
 * Write what `snapshot` still has to write, in order. Each change that lands goes into `record` (and
 * `onLanded`); the first refusal stops the flush and its reason is returned in the runtime's words.
 * True: nothing is left to write.
 */
export async function flushDrafts(input: {
  snapshot: DraftSnapshot;
  record: WrittenRecord;
  write: (change: DesignEditRequest) => Promise<DesignEditAnswer>;
  onLanded: (written: WrittenDrafts) => void;
  startTiming?: (changes: readonly DesignEditRequest[]) => DesignMomentTicket | undefined;
}): Promise<{ ok: true } | { ok: false; error: string; refused?: boolean }> {
  const { record } = input;
  const changes = pendingOf(input.snapshot, record.written);
  if (changes.length === 0) return { ok: true };
  const result = await writeDraftChanges(
    input.write,
    changes,
    () => true,
    input.startTiming?.(changes)
  );
  if (result === null) return { ok: true };
  if (result.written.length > 0) {
    record.written = writtenAfter(record.written, result.written);
    input.onLanded(record.written);
  }
  if (result.error === null) return { ok: true };
  // Typed words stay where the user can read them; anything else refused is taken off the page.
  const keepsWords = changes.some((change) => change.kind === "text");
  return {
    ok: false,
    ...(result.refused && !keepsWords ? { refused: true } : {}),
    error:
      result.written.length > 0
        ? uiText("design.edit.partlySaved", { reason: result.error })
        : result.error
  };
}

/** Jobs one after the other: a job starts when the one before has ended, whatever its outcome. */
export function createWriteQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (job) => {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
  };
}
