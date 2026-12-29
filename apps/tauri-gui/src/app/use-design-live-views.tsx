/**
 * Two views the open design's preview shows besides the picked page
 * (`use-design-preview.tsx`): the draft of a page the model is still writing,
 * and a deck's presenter panel or slide strip.
 */

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { selectGenerating, type ChatStore, type ChatStoreView } from "../application/chat-store.js";
import { useChatSelector } from "../application/chat-store-hooks.js";
import { designWorkingLine, readDesignStage } from "../domain/design-progress.js";
import { chooseDraft, readDesignDrafts } from "../domain/design-draft.js";
import { DesignPresenterPanel } from "../features/design/DesignPresenterPanel.js";
import { DesignSlideStrip } from "../features/design/DesignSlideStrip.js";
import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import type { ThemeMode } from "../ui/theme/tokens.js";
import {
  isPendingSlide,
  slidesAsWritten,
  type DesignDeckSlide
} from "../domain/design-presenter.js";
import { useDesignDeckNotes } from "./use-design-deck-notes.js";
import { useDeckNotesPane } from "./use-design-deck-notes-pane.js";
import { useDesignDeckThumbnails } from "./use-design-deck-thumbnails.js";
import type { DesignEdit } from "./use-design-edit.js";
import type { DesignFrame } from "./use-design-frame.js";
import type { DesignPresent } from "./use-design-present.js";
import type { DesignSelect } from "./use-design-select.js";
import { useDesignDraftSource } from "./use-design-draft-source.js";
import type { DesignGeneratingFacts } from "../features/design/DesignPreviewPane.js";
import { uiText } from "../i18n/ui-text.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";
import { useDesignVersions, type DesignVersions } from "./use-design-versions.js";

/** The page a streaming write is drafting, as the frame takes it. */
export interface DesignDraftTarget {
  sessionId: string;
  ref: string;
  revision: number;
  /** Characters of source streamed so far; 0 when the runtime does not say. */
  chars?: number;
}

/**
 * The draft of the page the focused chat is writing now — the model's own
 * write, or a sub-agent's (a direction page) — null when no write is streaming
 * a page. Several can run at once: the one that is the page on screen
 * (`shownRef`) is followed, else the first.
 */
export function useDesignDraft(
  chatStore: ChatStore,
  active: boolean,
  shownRef: string | null = null,
  moments?: DesignMomentClock,
  held = false
): DesignDraftTarget | null {
  const select = useCallback(
    (view: ChatStoreView): DesignDraftTarget | null => {
      const sessionId = view.focusedSessionId;
      if (!active || !sessionId) return null;
      const live = chooseDraft(
        readDesignDrafts(view.stream.liveTurn, view.stream.messages),
        shownRef,
        held
      );
      return live
        ? {
            sessionId,
            ref: live.ref,
            revision: live.revision,
            ...(live.chars > 0 ? { chars: live.chars } : {})
          }
        : null;
    },
    [active, shownRef, held]
  );
  const draft = useChatSelector(chatStore, select, sameDraftTarget);
  useDraftPaint(moments, draft);
  return draft;
}

/**
 * `draft_painted`: from a draft revision reaching this client until the frame shows a page load of
 * it. The first revision of a draft is `first`, later ones `revision`; revisions that arrive while
 * one is waiting share its paint (the frame loads them no more often than the draft minimum gap).
 */
function useDraftPaint(
  moments: DesignMomentClock | undefined,
  draft: DesignDraftTarget | null
): void {
  const timed = useRef<string | null>(null);
  const sessionId = draft?.sessionId ?? null;
  const scope = draft ? `${draft.sessionId}/${draft.ref}` : null;
  const revision = draft?.revision ?? null;
  useEffect(() => {
    if (!sessionId || !scope) {
      timed.current = null;
      return;
    }
    const variant = timed.current === scope ? "revision" : "first";
    timed.current = scope;
    moments?.begin("draft_painted", { sessionId, scope, variant, coalesce: true });
  }, [moments, sessionId, scope, revision]);
}

function sameDraftTarget(a: DesignDraftTarget | null, b: DesignDraftTarget | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.sessionId === b.sessionId &&
      a.ref === b.ref &&
      a.revision === b.revision &&
      a.chars === b.chars)
  );
}

/** The step line a running turn shows over an empty design canvas; null outside a design or an idle chat. */
export function useDesignWorkingLine(chatStore: ChatStore, active: boolean): string | null {
  const select = useCallback(
    (view: ChatStoreView): string | null =>
      active && selectGenerating(view) ? designWorkingLine(view.stream.liveTurn) : null,
    [active]
  );
  return useChatSelector(chatStore, select);
}

/**
 * What the generating stage shows: whether a turn writes, its step line and start (ms since the epoch,
 * null when unknown or outside a design), the step of the design being made, the characters of the draft
 * written so far and the end of its source.
 */
export function useDesignGenerating(
  chatStore: ChatStore,
  active: boolean,
  working: boolean,
  draft: DesignDraftTarget | null,
  frameSrc: string | null,
  outputType?: string
): DesignGeneratingFacts {
  const step = useDesignWorkingLine(chatStore, active);
  // The clock counts from the request: the live turn's own start moves when the runtime splits it.
  const select = useCallback(
    (view: ChatStoreView): number | null => {
      if (!active || !selectGenerating(view)) return null;
      const request = view.stream.messages.findLast(
        (message) => message.role === "user" && message.audience !== "control"
      );
      const startedAt = request?.createdAt ?? view.stream.liveTurn?.startedAt;
      return typeof startedAt === "number" && startedAt > 0 ? startedAt : null;
    },
    [active]
  );
  const startedAt = useChatSelector(chatStore, select);
  const selectStage = useCallback(
    (view: ChatStoreView) =>
      active && selectGenerating(view) ? readDesignStage(view.stream.liveTurn) : null,
    [active]
  );
  const progress = useChatSelector(chatStore, selectStage);
  const source = useDesignDraftSource(frameSrc, draft);
  const chars = draft?.chars ? draft.chars : null;
  return { working, step, startedAt, progress, chars, source, outputType };
}

/** Why the verbs that act on the page wait, if they do: an earlier version on screen, else a page being written. */
export function designBlockedReason(olderVersion: boolean, drafting: boolean): string | null {
  return olderVersion
    ? uiText("app.design.olderVersion")
    : drafting
      ? uiText("design.draft.blocked")
      : null;
}

/**
 * What the verbs on the page wait for: an earlier version on screen (`versions`), or a page the model is
 * still writing (`draft`). `lock` says why in words; null when nothing waits.
 */
export function useDesignWaits(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string; modifiedAt?: number } | null,
  projectOpen: boolean,
  /** The History tab is open: the versions list is read. */
  panel: Pick<DesignPagePanel, "shown" | "tab">,
  moments: DesignMomentClock,
  /** The shown page stays while another one is written. */
  held = false
): {
  versions: DesignVersions;
  draft: DesignDraftTarget | null;
  blocked: boolean;
  lock: string | null;
} {
  const versions = useDesignVersions({
    chatStore,
    page,
    listing: panel.shown && panel.tab === "history"
  });
  const draft = useDesignDraft(chatStore, projectOpen, page?.ref ?? null, moments, held);
  const older = versions.shown !== null;
  return {
    versions,
    draft,
    blocked: draft !== null || older,
    lock: designBlockedReason(older, draft !== null)
  };
}

/**
 * The element editing session follows its pick: a reselect of the same pick
 * (the element has another selector) moves the session's target, nothing else;
 * another pick, or no selection at all (Esc, a click on the empty page, Present, a
 * page switch), flushes and ends an open session, and a new pick starts the next one when
 * `editOnPick` (the Design tab edits what it selects). A new pick can replace the old one
 * without an empty selection in between, so the pick's id decides, not null.
 */
function useEditFollowsPick(
  selection: DesignSelect["selection"],
  edits: Pick<DesignEdit, "endEditing" | "retarget" | "beginEdit">,
  editOnPick: boolean
): void {
  const id = selection?.id;
  const selector = selection?.target.anchor.selector;
  const followed = useRef(id);
  useEffect(() => {
    const samePick = id !== undefined && id === followed.current;
    followed.current = id;
    if (samePick && selector !== undefined) edits.retarget(selector);
    else if (samePick) return;
    else if (selection && editOnPick) edits.beginEdit(selection.target);
    else void edits.endEditing();
    // `edits` changes every render; the pick and its selector decide.
  }, [id, selector]);
}

/**
 * The gate of the verbs that act on the page: a page being written, or an
 * earlier version on screen, cannot be picked or edited. The select mode and
 * the editors end when the gate closes (what the editors still hold is written first), and what the
 * frame still reports from a pick is ignored while it is closed.
 */
export function useDesignActionGate(
  blocked: boolean,
  select: Pick<
    DesignSelect,
    "stop" | "adoptPicked" | "refuse" | "selectionEmptied" | "deselected" | "selection"
  >,
  edits: Pick<DesignEdit, "end" | "endEditing" | "retarget" | "beginEdit">,
  options?: { editOnPick?: boolean }
): Pick<DesignSelect, "adoptPicked" | "refuse" | "selectionEmptied" | "deselected"> {
  const endSelect = select.stop;
  const endEdits = edits.end;
  useEditFollowsPick(select.selection, edits, options?.editOnPick === true);
  useEffect(() => {
    if (!blocked) return;
    endSelect();
    void endEdits();
  }, [blocked, endSelect, endEdits]);
  return {
    adoptPicked: (message) => {
      if (!blocked) select.adoptPicked(message);
    },
    selectionEmptied: select.selectionEmptied,
    deselected: select.deselected,
    refuse: (reason) => {
      if (!blocked) select.refuse(reason);
    }
  };
}

/** What a deck page adds around its frame: the side panel, and the speaker-notes pane with its toggle. */
export interface DesignDeckSide {
  /** The presenter panel or the slide strip beside the frame; null otherwise. */
  side: ReactNode;
  /** The speaker-notes pane under the frame; null when it is hidden or the page is no deck. */
  notes: ReactNode;
  /** The bar's Show / Hide Notes toggle; null for a page that is no deck. */
  notesToggle: { shown: boolean; onToggle: () => void } | null;
  /** The failure of the last notes write. */
  notesError: { text: string | null; dismiss: () => void };
  /** The slides' titles and notes as read; empty for a page that is no deck. */
  slides: readonly DesignDeckSlide[];
}

/**
 * What stands beside the frame for a deck page: the presenter panel while it is
 * presented with it, else the slide strip (not during a plain Present); null
 * for a page that is no deck. `onReorder` is absent while the page cannot be
 * edited (a draft or an earlier version on screen).
 */
export function useDesignDeckSide(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  present: Pick<DesignPresent, "presenter" | "presenting">;
  frame: Pick<DesignFrame, "src" | "deck" | "deckGo">;
  onReorder?: ((edit: DirectEdit | SlideEdit) => void) | undefined;
  /** The notes cannot be edited now (a draft or an earlier version is on screen). */
  notesReadOnly?: boolean | undefined;
}): DesignDeckSide {
  const { chatStore, theme, page, present, frame } = input;
  const slides = useDesignDeckNotes({
    chatStore,
    page,
    active: present.presenter || !present.presenting,
    deck: frame.deck,
    deckGo: frame.deckGo
  });
  const thumbnails = useDesignDeckThumbnails({ chatStore, page, slides });
  const generating = useChatSelector(chatStore, selectGenerating);
  const stripSlides = useMemo(() => slidesAsWritten(slides, generating), [slides, generating]);
  // A starter's slide shows no picture while a run still writes the deck.
  const pictures = useMemo(
    () => ({
      get: (slide: DesignDeckSlide) =>
        isPendingSlide(slide, generating) ? null : thumbnails.get(slide),
      request: (slide: DesignDeckSlide) => {
        if (!isPendingSlide(slide, generating)) thumbnails.request(slide);
      }
    }),
    [generating, thumbnails.get, thumbnails.request]
  );
  const notes = useDeckNotesPane({
    chatStore,
    theme,
    page,
    slides,
    current: frame.deck?.index ?? null,
    visible: !present.presenting && slides.length > 0,
    readOnly: input.notesReadOnly ?? false
  });
  const withNotes = (side: ReactNode): DesignDeckSide => ({
    side,
    slides,
    ...notes
  });
  if (present.presenter) {
    return withNotes(
      <DesignPresenterPanel
        mode={theme}
        src={frame.src}
        deck={frame.deck}
        slides={slides}
        onGo={(direction) => frame.deckGo({ command: direction < 0 ? "prev" : "next" })}
      />
    );
  }
  if (present.presenting || slides.length === 0) return withNotes(null);
  return withNotes(
    <DesignSlideStrip
      mode={theme}
      slides={stripSlides}
      pictures={pictures}
      current={frame.deck?.index ?? null}
      onGo={(index) => frame.deckGo({ command: "goto", index })}
      onReorder={input.onReorder}
    />
  );
}
