/**
 * The parts of the edit session that run beside its drafts (`use-design-edit.ts`): the flush handles,
 * what starts a flush (a quiet moment, leaving the page, the window hiding), taking unflushed drafts
 * back, and ending the overlay of written drafts once the page's listing shows the write.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { DesignEdit } from "./use-design-edit.js";
import type { DesignEditTargetView, DesignTokenView } from "../domain/design-edit.js";
import {
  tweaksAfterWrites,
  type DesignTweakValue,
  type DesignTweakView
} from "../domain/design-tweaks.js";
import {
  NOTHING_WRITTEN,
  beginSavePaint,
  targetAfterWrites,
  tokensAfterWrite,
  writtenTweaks,
  type DesignEditAnswer,
  type DesignEditRequest,
  type WrittenDrafts
} from "./design-edit-requests.js";
import {
  DESIGN_EDIT_SETTLE_MS,
  flushDrafts,
  type DesignEditMode,
  type DraftSnapshot,
  type WrittenRecord
} from "./design-edit-flush.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import type { EditPreviews } from "./use-design-edit-previews.js";

/** A fresh record of what a session has written. */
export function newRecord(): WrittenRecord {
  return { written: NOTHING_WRITTEN };
}

/** The flush, end and end-of-element-session handles; the stable ones always call the newest. */
export function useFlushHandles(input: {
  latest: { current: DraftSnapshot };
  record: { current: WrittenRecord };
  modeNow: { current: DesignEditMode };
  queue: <T>(job: () => Promise<T>) => Promise<T>;
  write: (change: DesignEditRequest) => Promise<DesignEditAnswer>;
  page: { sessionId: string; ref: string } | null;
  moments: DesignMomentClock | undefined;
  close: () => void;
  setWritten: (written: WrittenDrafts) => void;
  setError: (error: string) => void;
  /** The runtime refused a change of the open session: what it refused is taken back. */
  onRefused: () => void;
  onWritten: (() => void) | undefined;
}): {
  flush: () => Promise<boolean>;
  end: () => Promise<boolean>;
  endEditing: () => Promise<boolean>;
  /** This render's `end`: it writes to the page this render shows (for a cleanup that runs after the page moved on). */
  endNow: () => Promise<boolean>;
  flushPending: () => void;
} {
  const { latest, record, modeNow } = input;
  const flushFor = (owner: WrittenRecord, frozen: () => DraftSnapshot): Promise<boolean> =>
    input.queue(async () => {
      const result = await flushDrafts({
        snapshot: frozen(),
        record: owner,
        write: input.write,
        onLanded: (next) => {
          if (record.current === owner) input.setWritten(next);
          input.onWritten?.();
        },
        startTiming: (changes) => beginSavePaint(input.moments, input.page, changes)
      });
      if (!result.ok) {
        input.setError(result.error);
        if (result.refused && record.current === owner) input.onRefused();
      }
      return result.ok;
    });
  const flush = (): Promise<boolean> => flushFor(record.current, () => latest.current);
  const endNow = (): Promise<boolean> => {
    const frozen = latest.current;
    const flushed = flushFor(record.current, () => frozen);
    input.close();
    return flushed;
  };
  const endRef = useRef(endNow);
  endRef.current = endNow;
  const flushRef = useRef(flush);
  flushRef.current = flush;
  return {
    flush: useCallback(() => flushRef.current(), []),
    end: useCallback(() => endRef.current(), []),
    endEditing: useCallback(
      () => (modeNow.current === "editing" ? endRef.current() : Promise.resolve(true)),
      // `modeNow` is a ref.
      []
    ),
    endNow,
    flushPending: () => void flush()
  };
}

/**
 * What starts a flush besides a selection ending: another page or design, leaving the tab (the
 * drafts are written to the page they belong to), the window hiding, and a quiet moment after the
 * last change — a burst of changes is one flush.
 */
export function useFlushTriggers(input: {
  pageKey: string | null;
  handles: Pick<ReturnType<typeof useFlushHandles>, "end" | "endNow" | "flushPending" | "flush">;
  hasDrafts: boolean;
  drafts: readonly unknown[];
  /** Typing in the picked element: once the end of it is written, the element is armed for typing again. */
  typing: TypingState;
  /** The shell's guard: a quit writes the pending drafts first. */
  leaveGuard: LeaveGuard | undefined;
  onPage: () => void;
}): void {
  const { endNow, end, flushPending } = input.handles;
  useDraftsLeaveProbe(input.leaveGuard, input.hasDrafts, input.handles.flush);
  // The effect runs with the render that holds the last typed text.
  useEffect(() => {
    if (input.typing.ended) flushPending();
    // `flushPending` is this render's; the end of typing decides.
  }, [input.typing.ended]);
  useEffect(() => {
    // Enter typed again without another click: the element is armed once its text is written.
    if (input.typing.ended && !input.hasDrafts) input.typing.setEnded(false);
    // `setEnded` is stable; the end of typing and the drafts decide.
  }, [input.typing.ended, input.hasDrafts]);
  useEffect(() => {
    input.onPage();
    return () => void endNow();
    // `endNow` of the render that showed this page writes to this page.
  }, [input.pageKey]);
  useEffect(() => {
    const hide = (): void => void end();
    window.addEventListener("pagehide", hide);
    return () => window.removeEventListener("pagehide", hide);
  }, [end]);
  useEffect(() => {
    if (!input.hasDrafts) return;
    const timer = setTimeout(flushPending, DESIGN_EDIT_SETTLE_MS);
    return () => clearTimeout(timer);
    // A new draft restarts the quiet moment; `flushPending` is this render's, the timer fires with it.
  }, [input.hasDrafts, ...input.drafts]);
}

/** The shell's quit asks this session to write its pending drafts instead of asking the user about them. */
function useDraftsLeaveProbe(
  guard: LeaveGuard | undefined,
  hasDrafts: boolean,
  flush: () => Promise<boolean>
): void {
  const latest = useRef({ hasDrafts, flush });
  latest.current = { hasDrafts, flush };
  useEffect(
    () =>
      guard?.register(() => latest.current.hasDrafts, {
        scope: "design-edit",
        flush: () => latest.current.flush()
      }),
    [guard]
  );
  useEffect(() => guard?.changed(), [guard, hasDrafts]);
}

/** The mode a flush reads, what ending the overlay writes into, and the close of a session. */
export function useSessionState(input: {
  session: { current: number };
  record: { current: WrittenRecord };
  setters: OverlaySetters;
  setMode: (mode: DesignEditMode) => void;
  setTokensLoading: (loading: boolean) => void;
  setTypingEnded: (ended: boolean) => void;
}): { modeNow: { current: DesignEditMode }; overlay: OverlaySetters; close: () => void } {
  const modeNow = useRef<DesignEditMode>("off");
  const overlay = input.setters;
  return { modeNow, overlay, close: useSessionClose({ ...input, modeNow, overlay }) };
}

/** The session ends: its flag, drafts, previews and element go; a write in flight finishes on its own. */
function useSessionClose(input: {
  session: { current: number };
  modeNow: { current: DesignEditMode };
  record: { current: WrittenRecord };
  overlay: OverlaySetters;
  setMode: (mode: DesignEditMode) => void;
  setTokensLoading: (loading: boolean) => void;
  setTypingEnded: (ended: boolean) => void;
}): () => void {
  const { session, modeNow, record, overlay } = input;
  return useCallback((): void => {
    session.current += 1;
    modeNow.current = "off";
    record.current = newRecord();
    input.setMode("off");
    input.setTokensLoading(false);
    input.setTypingEnded(false);
    endOverlay(record, { current: null }, overlay, false);
    overlay.setTarget(null);
    overlay.setTokens([]);
    overlay.setTweaks([]);
    overlay.setDraftText("");
    overlay.setDraftRuns(null);
    // The setters are stable; `resetPreviews` is the one thing that can change.
  }, [overlay.resetPreviews]);
}

/**
 * Typing in the page's element: `ended` after Enter or Tab (the page stops typing into it and the draft
 * is written), `typing` while changes arrive. Setting `ended` ends `typing`.
 */
export interface TypingState {
  ended: boolean;
  typing: boolean;
  setEnded: (ended: boolean) => void;
  setTyping: () => void;
  /** What a refused write takes back: `drop`, unless the user is typing. */
  takesBack: (drop: () => void) => void;
  /** The runtime refused a write of the open session. */
  refused: () => void;
}

export function useTypingState(): TypingState {
  const [ended, setEndedState] = useState(false);
  const [typing, setTypingState] = useState(false);
  const setEnded = useCallback((next: boolean): void => {
    setEndedState(next);
    setTypingState(false);
  }, []);
  const setTyping = useCallback((): void => setTypingState(true), []);
  // Looked up when a refusal arrives: what it takes back is what is painted then, but never the words
  // being typed.
  const drop = useRef<() => void>(() => undefined);
  const takesBack = (next: () => void): void => {
    drop.current = typing ? () => undefined : next;
  };
  const refused = useCallback((): void => drop.current(), []);
  return { ended, typing, setEnded, setTyping, takesBack, refused };
}

/** The element's typing ended: `textDone` for the element its selector names, and a new pick takes it for typing again. */
export function typingActions(
  state: TypingState,
  target: { current: DesignEditTargetView | null },
  actions: Pick<DesignEdit, "beginEdit" | "adoptInlineText">
): Pick<DesignEdit, "textDone" | "beginEdit" | "adoptInlineText" | "beganTyping"> {
  return {
    beganTyping: (selector) => {
      if (target.current?.anchor.selector === selector) state.setTyping();
    },
    textDone: (selector) => {
      if (target.current?.anchor.selector === selector) state.setEnded(true);
    },
    beginEdit: (picked) => {
      state.setEnded(false);
      actions.beginEdit(picked);
    },
    adoptInlineText: (selector, text, runs) => {
      state.setTyping();
      actions.adoptInlineText(selector, text, runs);
    }
  };
}

/** The preview shows what the page has again: written values stay in it until the listing catches up. */
export function previewWrittenOnly(input: {
  done: WrittenDrafts;
  target: DesignEditTargetView | null;
  tweaks: readonly DesignTweakView[];
  tweakDrafts: Readonly<Record<string, DesignTweakValue>>;
  previews: Pick<EditPreviews, "send" | "clear">;
}): void {
  const { done, target, previews } = input;
  if (target && Object.keys(done.style).length > 0) {
    previews.send("style", { kind: "style", selector: target.anchor.selector, props: done.style });
  } else previews.clear("style");
  if (Object.keys(done.tokens).length > 0) {
    previews.send("tokens", { kind: "tokens", vars: done.tokens });
  } else previews.clear("tokens");
  for (const tweak of input.tweaks) {
    const kept = done.tweaks[tweak.id];
    if (input.tweakDrafts[tweak.id] !== undefined && kept === undefined) {
      previews.clear(`tweak:${tweak.id}`);
    } else if (kept !== undefined) {
      previews.send(`tweak:${tweak.id}`, { kind: "tweak", id: tweak.id, value: kept });
    }
  }
}

/** What ending the overlay writes into the editor's state. */
export interface OverlaySetters {
  setTarget: Dispatch<SetStateAction<DesignEditTargetView | null>>;
  setTokens: Dispatch<SetStateAction<DesignTokenView[]>>;
  setTweaks: Dispatch<SetStateAction<DesignTweakView[]>>;
  setDraftStyle: (value: Record<string, string>) => void;
  setDraftTokens: (value: Record<string, string>) => void;
  setDraftTweaks: (value: Record<string, DesignTweakValue>) => void;
  setDraftText: Dispatch<SetStateAction<string>>;
  setDraftRuns: Dispatch<SetStateAction<string[] | null>>;
  setWritten: (written: WrittenDrafts) => void;
  resetPreviews: () => void;
}

/**
 * End the overlay of written drafts: drafts and previews go. After the listing showed the write
 * (`applyWritten`) the element takes the written values as its own; after another change (an undo)
 * it falls back to what the element was picked with.
 */
export function endOverlay(
  record: { current: WrittenRecord },
  target: { current: DesignEditTargetView | null },
  set: OverlaySetters,
  applyWritten: boolean
): void {
  const done = record.current.written;
  if (applyWritten) {
    set.setTarget((prev) => (prev ? targetAfterWrites(prev, done) : prev));
    set.setTokens((prev) => tokensAfterWrite(prev, done.tokens));
    set.setTweaks((prev) => tweaksAfterWrites(prev, writtenTweaks(done)));
  }
  record.current = newRecord();
  set.setDraftStyle({});
  set.setDraftTokens({});
  set.setDraftTweaks({});
  set.setDraftText((prev) => (applyWritten ? (done.text ?? prev) : (target.current?.text ?? "")));
  set.setDraftRuns((prev) => (applyWritten ? prev : (target.current?.runs ?? null)));
  set.setWritten(NOTHING_WRITTEN);
  set.resetPreviews();
}

/** The listing shows what was written (or another change landed): the overlay has done its work. */
export function useOverlayEnds(input: {
  active: boolean;
  hasDrafts: boolean;
  written: WrittenDrafts;
  listed: number | undefined;
  knownAt: { current: number | undefined };
  end: () => void;
}): void {
  const { active, hasDrafts, written, listed, knownAt } = input;
  useEffect(() => {
    if (!active || hasDrafts) return;
    if (knownAt.current === undefined || listed === undefined || listed < knownAt.current) return;
    knownAt.current = listed;
    if (written !== NOTHING_WRITTEN) input.end();
    // `end` is this render's; the listing and the drafts decide.
  }, [listed, active, hasDrafts, written]);
}
