/**
 * Edit mode and Tweaks of the Design tab (Swift `DesignEditStore`): change a selected element's text or
 * style, or tune the page's design tokens — previewed live in the native
 * frame (the runtime renders the preview stylesheet, `editDesignPage`
 * `preview` → `css`; the page agent applies it), written into the page by
 * the runtime (`editDesignPage`, checkpointed).
 * The element comes from the preview's one select mode; every rule lives in
 * the runtime (`design/design-edits.ts`).
 *
 * There is no Save: a change is a draft with its live preview, and a flush writes every pending
 * draft as one batch (`design-edit-flush.ts`). It runs when the selection ends or changes, when the
 * page or the design changes (also on unmount and when the window hides), and after a quiet moment
 * since the last change. Controls stay usable while a write is on its way; what changes meanwhile goes
 * into the next flush. What a flush wrote stays in the drafts (`written`) as the overlay of the live
 * preview until the page's listing shows the write, so the element never flickers back.
 *
 * A page can declare controls for itself (Tweaks, `getDesignPageTokens`
 * `tweaks`): they come first in Fine-tune, each previewed on its own — the
 * stylesheets and `<html>` attributes of every unsaved one are merged for the
 * frame — and written through the same path.
 *
 * Live previews run latest-wins under a session counter: ending a session
 * (or leaving the page) starts a new one, so a preview still on its way never
 * lands on a closed editor or another page, and an answer of an older session is dropped.
 *
 * A write names the page state it was made against (`expectedModifiedAtMs`:
 * the page's listing, then each answer's `modifiedAtMs`) and a text change the
 * element that shows the text (`selector`); a page that changed meanwhile is
 * refused as stale and nothing is written. The session's baseline is moved
 * only by its own answers, so a run that rewrites the page meanwhile is
 * refused too. The page agent's gestures are writes of the same kind
 * (`directEdit`) and queue behind the flushes.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import type { ChatStore } from "../application/chat-store.js";
import type {
  DesignEditImageView,
  DesignEditTargetView,
  DesignTokenView
} from "../domain/design-edit.js";
import type { ImageWrite } from "./design-image-edit.js";
import type { DesignTweakValue, DesignTweakView } from "../domain/design-tweaks.js";
import {
  NOTHING_WRITTEN,
  type DesignEditRequest,
  type DesignEditAnswer,
  type WrittenDrafts
} from "./design-edit-requests.js";
import { draftEditors } from "./design-edit-drafts.js";
import {
  createWriteQueue,
  pendingOf,
  type DesignEditMode,
  type DraftSnapshot,
  type WrittenRecord
} from "./design-edit-flush.js";
import { editActions } from "./design-edit-actions.js";
import { useEditPreviews } from "./use-design-edit-previews.js";
import {
  endOverlay,
  newRecord,
  useFlushHandles,
  typingActions,
  useTypingState,
  useSessionClose,
  useFlushTriggers,
  useOverlayEnds,
  type OverlaySetters
} from "./use-design-edit-session.js";
import { usePageControlFacts, usePageWrite } from "./use-design-edit-page.js";
import type { LeaveGuard } from "../application/leave-guard.js";
import type { DesignFrameWrites } from "../domain/design-frame-writes.js";
import type { DesignMomentClock } from "./design-moment-clock.js";

export type { DesignEditRequest } from "./design-edit-requests.js";
export type { DesignEditMode } from "./design-edit-flush.js";

/** What the page types into: one string, or the runs of an element with inline children. */
export type DesignTextEditing =
  { selector: string; text: string } | { selector: string; runs: string[] };

/** The picked text the page lets the user type into, with the draft it shows; null when Edit has none. */
export function designTextEditing(
  edit: Pick<DesignEdit, "mode" | "target" | "draftText" | "draftRuns" | "typingEnded">
): DesignTextEditing | null {
  const target = edit.target;
  if (edit.mode !== "editing" || !target || edit.typingEnded) return null;
  if (target.runs !== undefined) {
    return { selector: target.anchor.selector, runs: edit.draftRuns ?? target.runs };
  }
  return target.text !== undefined
    ? { selector: target.anchor.selector, text: edit.draftText }
    : null;
}

/** What the page frame takes from the editor: the live preview and the text the user may type into. */
export function frameEditingProps(edit: DesignEdit) {
  return {
    previewCss: edit.previewCss,
    previewAttributes: edit.previewAttributes,
    textEditing: designTextEditing(edit),
    onTextEdited: edit.adoptInlineText,
    onTextTyping: edit.beganTyping,
    onTextDone: edit.textDone,
    writes: edit.writes
  };
}

export interface DesignEdit {
  mode: DesignEditMode;
  /** Changes no flush has written yet (a change that a write is on its way with counts). */
  hasDrafts: boolean;
  target: DesignEditTargetView | null;
  /** The page's raw tokens that no tweak drives. */
  tokens: DesignTokenView[];
  /** The controls the page declares for itself, in declared order. */
  tweaks: DesignTweakView[];
  /** The shown page declares tokens or tweaks (Fine-tune has something to tune); null while unknown. */
  hasTokens: boolean | null;
  /** Fine-tune is reading the tokens of the page. */
  tokensLoading: boolean;
  /** The last refusal of a flush or preview, in the runtime's words; stays until dismissed or the next edit starts. */
  error: string | null;
  dismissError: () => void;
  /** The live preview stylesheet the frame shows; null: none. */
  previewCss: string | null;
  /** The unsaved `<html>` attribute tweaks the frame shows (name → value, null removes); null: none. */
  previewAttributes: Record<string, string | null> | null;
  /** The text the page shows in the element being typed into. */
  draftText: string;
  /** The runs the page shows when the element has inline children; null for a one-string element. */
  draftRuns: string[] | null;
  /** The user ended typing in the page (Enter, Tab) in the element `selector` names: the page stops typing into it and the draft is written at once. */
  textDone: (selector: string) => void;
  /** The typing in the picked element ended and is being written; the element is armed again once it is. */
  typingEnded: boolean;
  /** The user is typing into the picked element in the page (a change arrived since Enter, Tab or the pick). */
  typing: boolean;
  /** The writes of this editor, for the frame that shows their page. */
  writes: DesignFrameWrites;
  /** The element `selector` names became editable in the page, though nothing changed yet. */
  beganTyping: (selector: string) => void;
  /** The user typed in the page: the text (and runs) of the element `selector` names now. */
  adoptInlineText: (selector: string, text: string, runs?: string[]) => void;
  styleValue: (name: string) => string;
  setStyle: (name: string, value: string) => void;
  tokenValue: (token: DesignTokenView) => string;
  setToken: (name: string, value: string) => void;
  /** The unsaved value of a tweak, if the user moved it. */
  tweakDraft: (id: string) => DesignTweakValue | undefined;
  setTweak: (id: string, value: DesignTweakValue) => void;
  /** Edit a selected element (a pick starts it): earlier drafts are flushed first; the page's tokens load for its colours. */
  beginEdit: (target: DesignEditTargetView) => void;
  /** The edited element has another selector now: the session and its drafts stay, they address the new one. */
  retarget: (selector: string) => void;
  startTweaks: () => void;
  /** Write every pending draft as one batch; resolves true once nothing is left to write, false when refused. */
  flush: () => Promise<boolean>;
  /** Flush, then close the session at once (selection end, leaving); the write finishes on its own. */
  end: () => Promise<boolean>;
  /** `end`, but only an element session: a Fine-tune session that started meanwhile stays. */
  endEditing: () => Promise<boolean>;
  /** Take the unflushed drafts back: the preview shows what the page has. */
  dropDrafts: () => void;
  /**
   * Write a gesture of the page agent (a drag to reorder, a spacing or resize handle, align) as it is,
   * behind the flushes that are on their way.
   */
  directEdit: (
    change: DirectEdit | SlideEdit | ImageWrite,
    seen?: boolean
  ) => Promise<DesignEditAnswer>;
  /** The picked image has other facts now (its alt text was written): the bar and the panel show them. */
  patchImage: (patch: Partial<DesignEditImageView>) => void;
  /** The page changed by another of the user's steps (undo / redo): its time is the next write's baseline; the overlay of written drafts ends. */
  rebase: (modifiedAtMs: number) => void;
}

/** The value of this render, for callbacks that run later. */
function useLatest<T>(value: T): { current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export function useDesignEdit(input: {
  chatStore: ChatStore;
  /** The previewed page and its chat; drafts belong to one page. */
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  moments?: DesignMomentClock | undefined;
  /** A flush wrote into the page (a linked file shows no listed time, so its owner loads it again). */
  onWritten?: (() => void) | undefined;
  leaveGuard?: LeaveGuard | undefined;
}): DesignEdit {
  const { chatStore, page } = input;
  const [mode, setMode] = useState<DesignEditMode>("off");
  const [target, setTarget] = useState<DesignEditTargetView | null>(null);
  const [tokens, setTokens] = useState<DesignTokenView[]>([]);
  const [tweaks, setTweaks] = useState<DesignTweakView[]>([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftRuns, setDraftRuns] = useState<string[] | null>(null);
  const typingState = useTypingState();
  const [draftStyle, setDraftStyle] = useState<Record<string, string>>({});
  const [draftTokens, setDraftTokens] = useState<Record<string, string>>({});
  const [draftTweaks, setDraftTweaks] = useState<Record<string, DesignTweakValue>>({});
  const [written, setWritten] = useState<WrittenDrafts>(NOTHING_WRITTEN);
  const session = useRef(0);
  const record = useRef<WrittenRecord>(newRecord());
  const queue = useMemo(createWriteQueue, []);
  const { edit, knownAt, writes } = usePageWrite(chatStore, page, mode !== "off");
  const ask = useCallback((change: DesignEditRequest) => edit(change, true), [edit]);
  const previews = useEditPreviews({ ask, session, onError: setError });

  // What the next flush reads: the newest drafts, whichever render the flush was started in.
  const snapshot: DraftSnapshot = {
    mode,
    target,
    tweaks,
    style: draftStyle,
    text: draftText,
    runs: draftRuns,
    tokens: draftTokens,
    tweakDrafts: draftTweaks
  };
  const latest = useLatest(snapshot);
  const targetRef = useLatest(target);
  const hasDrafts = pendingOf(snapshot, written).length > 0;

  const modeNow = useRef<DesignEditMode>("off");
  const overlay: OverlaySetters = {
    setTarget,
    setTokens,
    setTweaks,
    setDraftStyle,
    setDraftTokens,
    setDraftTweaks,
    setDraftText,
    setDraftRuns,
    setWritten,
    resetPreviews: previews.reset
  };
  const close = useSessionClose({
    session,
    modeNow,
    record,
    overlay,
    setMode,
    setTokensLoading,
    setTypingEnded: typingState.setEnded
  });
  const handles = useFlushHandles({
    latest,
    record,
    modeNow,
    queue,
    write: (change) => edit(change, false),
    page,
    moments: input.moments,
    close,
    setWritten,
    setError,
    onRefused: typingState.refused,
    onWritten: input.onWritten
  });
  useFlushTriggers({
    pageKey: page ? `${page.sessionId}/${page.ref}` : null,
    handles,
    hasDrafts,
    drafts: [draftStyle, draftTokens, draftTweaks, draftText, draftRuns],
    typing: typingState,
    leaveGuard: input.leaveGuard,
    onPage: () => setError(null)
  });
  const resetOverlay = (applyWritten: boolean): void =>
    endOverlay(record, targetRef, overlay, applyWritten);
  useOverlayEnds({
    active: mode !== "off",
    hasDrafts,
    written,
    listed: page?.modifiedAt,
    knownAt,
    end: () => resetOverlay(true)
  });

  const { hasTokens } = usePageControlFacts(chatStore, page);
  const editors = draftEditors({
    target,
    style: [draftStyle, setDraftStyle],
    tokens: [draftTokens, setDraftTokens],
    tweaks: { list: tweaks, drafts: draftTweaks, set: setDraftTweaks },
    previews
  });

  const actions = editActions({
    chatStore,
    page,
    mode,
    target,
    tweaks,
    draftStyle,
    draftTweaks,
    session,
    modeNow,
    knownAt,
    record,
    previews,
    set: { ...overlay, setMode, setTokensLoading, setError },
    endSession: handles.end,
    resetOverlay
  });

  typingState.takesBack(actions.dropDrafts);

  return {
    mode,
    hasDrafts,
    target,
    tokens,
    tweaks,
    hasTokens,
    writes,
    tokensLoading,
    error,
    dismissError: () => setError(null),
    previewCss: previews.css,
    previewAttributes: previews.attributes,
    draftText,
    draftRuns,
    typingEnded: typingState.ended,
    typing: typingState.typing,
    ...editors,
    ...actions,
    ...typingActions(typingState, targetRef, actions),
    flush: handles.flush,
    end: handles.end,
    endEditing: handles.endEditing,
    directEdit: (change, seen) => queue(() => edit(change, false, seen))
  };
}
