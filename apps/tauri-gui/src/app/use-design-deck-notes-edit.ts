/**
 * Editing the speaker notes of the slide the preview shows (`editDesignPage`
 * `{ kind: "notes" }`). The text the user types is kept per slide until a
 * write lands: it is saved a moment after typing stops, at once when the
 * slide, the page or the pane changes, and never overwritten by the slide
 * list the page's new file time brings in. A write names the page state it
 * was made against; a refusal as `stale` keeps the text and tries again when
 * the listing reports a newer page. While the verbs on the page wait
 * (`readOnly`) nothing is written.
 */

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { slideAt, type DesignDeckSlide } from "../domain/design-presenter.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { designTargetKey, useTargetLine, type ActionGuard } from "./design-action-target.js";
import { writeBaseline } from "./design-edit-requests.js";

/**
 * Quiet time after the last keystroke before the notes are saved.
 * @provenance design
 */
export const NOTES_SAVE_DELAY_MS = 800;

interface Pending {
  sessionId: string;
  ref: string;
  index: number;
  text: string;
}

/** Notes a write confirmed, shown until the slide list has caught up with it. */
interface Landed {
  text: string;
  at: number;
}

export type NotesWriteAnswer =
  | { kind: "saved"; modifiedAtMs: number | undefined }
  | { kind: "stale" }
  | { kind: "failed"; message: string };

/** One notes write; `expected` is the page's `modifiedAt` as last seen. */
export async function requestNotesWrite(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string },
  slide: number,
  notes: string,
  expected: number | undefined
): Promise<NotesWriteAnswer> {
  const outcome = await chatStore.executeRaw(
    "editDesignPage",
    {
      ref: page.ref,
      edit: { kind: "notes", slide, notes },
      ...(expected !== undefined ? { expectedModifiedAtMs: expected } : {})
    },
    { sessionId: page.sessionId }
  );
  if (outcome.kind !== "ok") return { kind: "failed", message: outcome.message };
  const result = outcome.result;
  if (isRecord(result) && result.success === false) {
    if (result.code === "stale") return { kind: "stale" };
    return {
      kind: "failed",
      message:
        typeof result.error === "string" && result.error
          ? result.error
          : uiText("app.design.changeNotSaved")
    };
  }
  return {
    kind: "saved",
    modifiedAtMs:
      isRecord(result) && typeof result.modifiedAtMs === "number" ? result.modifiedAtMs : undefined
  };
}

export interface DesignDeckNotesEdit {
  /** The slide the notes belong to (zero-based); null: no slide is shown. */
  slide: number | null;
  /** The shown slide's notes: the unsaved text, else what was last saved or listed. */
  text: string;
  onChange: (text: string) => void;
  /** Save what is typed now. */
  flush: () => void;
  error: string | null;
  dismissError: () => void;
}

const slotOf = (key: string, index: number): string => `${key}#${index}`;

export function useDesignDeckNotesEdit(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  slides: readonly DesignDeckSlide[];
  /** The slide the page agent reports. */
  current: number | null;
  /** The pane is on screen; hiding it saves what is typed. */
  active: boolean;
  /** The verbs on the page wait (a draft is written or an earlier version is shown). */
  readOnly: boolean;
}): DesignDeckNotesEdit {
  const { chatStore, page, slides, current, active, readOnly } = input;
  const sessionId = page?.sessionId ?? null;
  const ref = page?.ref ?? null;
  const listed = page?.modifiedAt;
  const key = designTargetKey({ sessionId, ref });
  const line = useTargetLine(key);
  const setError = line.set;
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const pending = useRef(new Map<string, Pending>());
  const landed = useRef(new Map<string, Landed>());
  // The page state our own writes left, per page; and where a refusal as stale was made.
  const known = useRef(new Map<string, number>());
  const staleAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Writes go one after the other: each names the state the one before left.
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef({ chatStore, listed, key, readOnly, setError });
  latest.current = { chatStore, listed, key, readOnly, setError };

  const save = useCallback((slot: string): void => {
    const entry = pending.current.get(slot);
    if (!entry || latest.current.readOnly) return;
    const target = designTargetKey({ sessionId: entry.sessionId, ref: entry.ref });
    // The write answers to the page it was typed on, whichever page is shown by then.
    const guard: ActionGuard = { key: target, current: () => latest.current.key === target };
    const run = async (): Promise<void> => {
      if (pending.current.get(slot) !== entry) return;
      const sameTarget = latest.current.key === target;
      const baseline = writeBaseline(
        false,
        known.current.get(target),
        sameTarget ? latest.current.listed : undefined
      );
      const answer = await requestNotesWrite(
        latest.current.chatStore,
        entry,
        entry.index,
        entry.text,
        baseline
      );
      const onScreen = guard.current();
      if (answer.kind === "saved") {
        if (answer.modifiedAtMs !== undefined) {
          known.current.set(target, answer.modifiedAtMs);
          landed.current.set(slot, { text: entry.text, at: answer.modifiedAtMs });
        }
        // Text typed meanwhile is a newer entry and stays.
        if (pending.current.get(slot) === entry) pending.current.delete(slot);
        if (onScreen) latest.current.setError(null, guard);
      } else if (answer.kind === "stale") {
        if (baseline !== undefined) staleAt.current = baseline;
        if (onScreen) latest.current.setError(uiText("design.edit.stale"), guard);
      } else if (onScreen) {
        latest.current.setError(answer.message, guard);
      }
      rerender();
    };
    const written = writes.current.then(run);
    writes.current = written.catch(() => undefined);
    void written.catch((cause: unknown) => {
      if (guard.current()) latest.current.setError(unknownErrorMessage(cause), guard);
    });
  }, []);

  const flush = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    for (const slot of [...pending.current.keys()]) save(slot);
  }, [save]);

  const index = slideAt(slides, current)?.index ?? null;
  const slot = sessionId && ref && index !== null ? slotOf(key, index) : null;

  const onChange = useCallback(
    (text: string): void => {
      if (!sessionId || !ref || index === null) return;
      const slotKey = slotOf(key, index);
      const base = landed.current.get(slotKey)?.text ?? slideAt(slides, index)?.notes ?? "";
      if (text === base) pending.current.delete(slotKey);
      else pending.current.set(slotKey, { sessionId, ref, index, text });
      rerender();
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(flush, NOTES_SAVE_DELAY_MS);
    },
    [sessionId, ref, index, key, slides, flush]
  );

  // A slide, page or pane change saves what is typed; so does the end of the view.
  useEffect(() => {
    if (!active) return;
    return flush;
  }, [active, key, index, flush]);

  // A write waits for a page that can be edited, and for a newer listing after a stale refusal.
  useEffect(() => {
    const stale = staleAt.current;
    if (stale !== null && (listed === undefined || listed <= stale)) return;
    staleAt.current = null;
    if (!readOnly && pending.current.size > 0) {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(flush, NOTES_SAVE_DELAY_MS);
    }
  }, [readOnly, listed, flush]);

  // The slide list reached our write: its notes are the saved ones.
  useEffect(() => {
    const newest = latest.current.listed;
    if (newest === undefined) return;
    for (const [landedSlot, entry] of landed.current) {
      if (newest >= entry.at) landed.current.delete(landedSlot);
    }
  }, [slides]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );

  const shown = slot
    ? (pending.current.get(slot)?.text ?? landed.current.get(slot)?.text)
    : undefined;
  return {
    slide: index,
    text: shown ?? slideAt(slides, index)?.notes ?? "",
    onChange,
    flush,
    error: line.text,
    dismissError: () => setError(null)
  };
}
