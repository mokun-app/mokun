/**
 * The native Design preview frame's host state (round "native preview"):
 * what the page agent is told and what it reports. Which URL the frame shows
 * and when it loads again (a page, an earlier version, the draft of a page
 * still being written) is `use-design-frame-loader.ts`.
 *
 * The host follows what the frame actually shows: a link inside the page
 * moves the frame to another file of its folder, and the agent's `ready`
 * names it. That file becomes the shown page (`onFollow` — the host adopts
 * it) WITHOUT navigating again, so following a link can never loop. A link
 * always shows the current file, so it also ends an earlier version on
 * screen; none is followed while a draft shows.
 *
 * The host keeps what the agent should show — select mode, comment pins,
 * the selection outline, Edit's live styles and attribute tweaks, whether its
 * gestures on the selection are on — and sends
 * it whenever it changes and again after every load (a loaded page knows
 * nothing). A deck page reports its shown slide (`deck`); `deckGo` moves it. A
 * motion page reports its film (`motion`: time, duration, scenes); `motionGo`
 * seeks, plays and pauses it, seeks at most once per frame.
 * Agent messages are untrusted page data: they only move this view's state;
 * the runtime re-validates whatever is admitted or stored.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DesignPreviewAgentMessage,
  DesignPreviewDeckCommand,
  DesignPreviewMarker,
  DesignPreviewMotionCommand,
  DesignPreviewMode,
  DesignPreviewRect,
  DesignPreviewSize
} from "@mokun/runtime/design-preview-agent";
import type { DesignMotionState } from "../domain/design-motion.js";
import { pickedElementName } from "../domain/picked-element-name.js";
import type { DesignDeckPosition } from "../domain/design-presenter.js";
import {
  designFrameBase,
  designFrameLoad,
  designFrameRef,
  designFrameVersion
} from "../domain/design-frame-url.js";
import type { DesignFramePoster } from "../features/design/DesignPreviewFrame.js";
import type { DirectEditMessage } from "./use-design-direct-edit.js";
import type { DesignTextEditing } from "./use-design-edit.js";
import {
  useFrameLoader,
  type OnFrameOpen,
  type FrameLoaderInput,
  type FrameShowing,
  type StagedFrame
} from "./use-design-frame-loader.js";
import { useDesignFrameMotion } from "./use-design-frame-motion.js";
import { goDeck, restorePlace, useFrameTyping } from "./use-design-frame-place.js";

export type { DesignFramePort } from "./use-design-frame-loader.js";

export type DesignPickedMessage = Extract<DesignPreviewAgentMessage, { type: "picked" }>;

export interface DesignFrameInput extends FrameLoaderInput {
  mode: DesignPreviewMode;
  /** Edit mode stays on across picks (the Design tab's selection); the page keeps its own keys while nothing is selected. */
  sticky?: boolean | undefined;
  /** A collection is being made (Shift-, Cmd- or Ctrl-click): the agent's box for it is kept without a host selection. */
  collecting?: boolean | undefined;
  markers: DesignPreviewMarker[];
  selection: string | null;
  previewCss: string | null;
  /** The unsaved `<html>` attribute tweaks to show (name → value, null removes); null: none. */
  previewAttributes?: Record<string, string | null> | null | undefined;
  /** The element the user types into in the page, with the draft it shows (one string, or the runs of inline markup); null: none. */
  textEditing?: DesignTextEditing | null | undefined;
  /** The user typed in the element `textEditing` names: its text (and runs) now. */
  onTextEdited?: ((selector: string, text: string, runs?: string[]) => void) | undefined;
  /** The element `selector` names became editable: the user types into it until the host ends it. */
  onTextTyping?: ((selector: string) => void) | undefined;
  /** The user pressed Enter or Tab while typing in the element `selector` names: the host ends the typing. */
  onTextDone?: ((selector: string) => void) | undefined;
  /** The gestures on the selected element are on (a selection, no typing); sent again after every load. */
  directEdit?: boolean | undefined;
  /** Elements a change to the selection also reaches, outlined beside it. */
  alsoChanged?: readonly string[] | undefined;
  /** A gesture ended: the edit `editDesignPage` takes, and the new selectors after a reorder. */
  onDirectEdit?: ((message: DirectEditMessage) => void) | undefined;
  onPicked: (message: DesignPickedMessage) => void;
  /** A plain click on the empty page in sticky Edit mode: the selection ends, the mode stays. */
  onDeselected?: (() => void) | undefined;
  /** A collected selection lost its last element in the page. */
  onSelectionEmptied?: (() => void) | undefined;
  /**
   * Changes whenever the host wants the agent's mode and selection set again, as it holds them
   * (the agent ended its mode itself, or a collected selection is to go).
   */
  syncEpoch?: number | undefined;
  /** An Edit pick the page cannot take (the element sits in a shadow root or an embedded frame). */
  onPickRefused: (
    reason: Extract<DesignPreviewAgentMessage, { type: "pickRefused" }>["reason"]
  ) => void;
  onEscape: () => void;
  onZoomKey: (key: Extract<DesignPreviewAgentMessage, { type: "zoomKey" }>["key"]) => void;
  /** ⌘Z / ⇧⌘Z typed in the page, whose keys never reach this window: the owner steps the page's history. */
  onHistoryKey: (
    direction: Extract<DesignPreviewAgentMessage, { type: "historyKey" }>["direction"]
  ) => void;
  /** A bare letter typed into the page while a pick mode is on (the host owns what it means). */
  onPageKey?: ((letter: string) => void) | undefined;
  /**
   * A link inside the page showed `ref` (a file of the shown page's folder,
   * relative to its chat) — or the current file where an earlier version was
   * shown. The host adopts it as the shown page with no version; the frame is
   * already there and does not navigate again.
   */
  onFollow: (ref: string) => void;
  /**
   * The page of the frame's load is up: `scope` is `<session>/<ref>` of what it shows and `openedAt`
   * when that load was handed to the frame. Not called for a link's target (another page than the one opened).
   */
  onPainted?: ((paint: { openedAt: number; scope: string }) => void) | undefined;
}

export interface DesignFrame {
  /** The frame's URL; null while staging or without a desktop bridge. */
  src: string | null;
  error: string | null;
  onAgentMessage: (message: DesignPreviewAgentMessage) => void;
  onPoster: (post: DesignFramePoster | null) => void;
  /** A deck page's shown slide (zero-based); null for other pages and while loading. */
  deck: DesignDeckPosition | null;
  /** Move a deck page's stage. */
  deckGo: (command: DesignPreviewDeckCommand) => void;
  /** A motion page's film as the page reports it; null for other pages and while loading. */
  motion: DesignMotionState | null;
  /** Seek (at most once per frame), play or pause a motion page's film. */
  motionGo: (command: DesignPreviewMotionCommand) => void;
  /** The selection's box in the page viewport (follows scroll / resize). */
  selectionRect: { rect: DesignPreviewRect; viewport: DesignPreviewSize } | null;
  /** Load the page again, keeping the scroll (stages it anew: its token may be gone). */
  reload: () => void;
}

type AgentState =
  "mode" | "markers" | "selection" | "also" | "css" | "attributes" | "text" | "direct" | "all";

/** Tell the page agent what the host wants shown (all of it after a load). */
function postAgentState(to: DesignFramePoster, current: DesignFrameInput, which: AgentState): void {
  if (which === "mode" || which === "all") {
    to({
      type: "setMode",
      mode: current.mode,
      ...(current.mode === "edit" && current.sticky ? { sticky: true } : {})
    });
  }
  if (which === "markers" || which === "all") to({ type: "setMarkers", markers: current.markers });
  if (which === "selection" || which === "all") {
    to({ type: "setSelection", selector: current.selection });
  }
  // After the selection: the outlines belong to it.
  if ((which === "also" || which === "all") && current.alsoChanged) {
    to({ type: "setAlsoChanged", selectors: [...current.alsoChanged] });
  }
  if (which === "css" || which === "all") {
    to({ type: "setPreviewStyles", css: current.previewCss ?? current.writes?.savedCss() ?? null });
  }
  if (which === "attributes" || which === "all") {
    to({ type: "setPreviewAttributes", attributes: current.previewAttributes ?? null });
  }
  if (which === "text" || which === "all") {
    const editing = current.textEditing;
    to(
      editing ? { type: "setTextEditing", ...editing } : { type: "setTextEditing", selector: null }
    );
  }
  if (which === "direct" || which === "all") {
    to({ type: "setDirectEdit", enabled: current.directEdit === true });
  }
}

/**
 * The file a `ready` names, when it is not what the frame was told to show
 * (a link led there); null when it is the shown page or not a page of the
 * staged folder.
 */
function reachedFrame(
  frame: StagedFrame | null,
  showing: FrameShowing | null,
  url: string
): { reached: FrameShowing; ref: string } | null {
  const base = frame ? designFrameBase(frame.url) : null;
  const ref = frame && base ? designFrameRef(base, url, frame.ref) : null;
  if (!frame || ref === null) return null;
  const reached: FrameShowing = {
    connectionId: frame.connectionId,
    key: `${frame.sessionId}/${ref}`,
    // Only the opened page ever carries a version; a link target is the current file.
    version: ref === frame.ref ? designFrameVersion(url) : null,
    revision: null
  };
  return showing && showing.key === reached.key && showing.version === reached.version
    ? null
    : { reached, ref };
}

/** Sends the agent each part of the host's state when it changes (all of it after a load, see `ready`). */
function useAgentStateSync(
  send: (which: AgentState) => void,
  input: DesignFrameInput,
  setSelectionRect: (rect: DesignFrame["selectionRect"]) => void
): void {
  const markersKey = JSON.stringify(input.markers);
  useEffect(() => send("mode"), [send, input.mode, input.sticky, input.syncEpoch]);
  useEffect(() => send("markers"), [send, markersKey]);
  useEffect(() => send("selection"), [send, input.selection, input.syncEpoch]);
  const alsoKey = JSON.stringify(input.alsoChanged ?? []);
  useEffect(() => send("also"), [send, alsoKey, input.selection, input.syncEpoch]);
  useEffect(() => send("css"), [send, input.previewCss]);
  const attributesKey = JSON.stringify(input.previewAttributes ?? null);
  useEffect(() => send("attributes"), [send, attributesKey]);
  const typed = JSON.stringify(input.textEditing ?? null);
  useEffect(() => send("text"), [send, typed]);
  useEffect(() => send("direct"), [send, input.directEdit]);
  useEffect(() => {
    if (input.selection === null && !input.collecting) setSelectionRect(null);
  }, [input.selection, input.collecting, setSelectionRect]);
}

/** The agent's reports that only reach one of the host's handlers; false: another kind of message. */
function reportToHost(current: DesignFrameInput, message: DesignPreviewAgentMessage): boolean {
  switch (message.type) {
    case "pickRefused":
      current.onPickRefused(message.reason);
      return true;
    case "escape":
      current.onEscape();
      return true;
    case "zoomKey":
      current.onZoomKey(message.key);
      return true;
    case "historyKey":
      current.onHistoryKey(message.direction);
      return true;
    case "pageKey":
      current.onPageKey?.(message.key);
      return true;
    case "textEdited":
      current.onTextEdited?.(message.selector, message.text, message.runs);
      return true;
    case "textTyping":
      current.onTextTyping?.(message.selector);
      return true;
    case "textDone":
      current.onTextDone?.(message.selector);
      return true;
    case "deselected":
      current.onDeselected?.();
      return true;
    case "directEdit":
      current.onDirectEdit?.({ edit: message.edit, selection: message.selection });
      return true;
    default:
      return false;
  }
}

export function useDesignFrame(input: DesignFrameInput): DesignFrame {
  const [selectionRect, setSelectionRect] = useState<DesignFrame["selectionRect"]>(null);
  const [deck, setDeck] = useState<DesignDeckPosition | null>(null);
  const post = useRef<DesignFramePoster | null>(null);
  const film = useDesignFrameMotion(post);
  const { clear: clearMotion } = film;
  /** The deck slide the page last reported: a reload shows it again. */
  const deckAt = useRef<number | null>(null);
  const desired = useRef(input);
  desired.current = input;

  const typing = useFrameTyping(input.textEditing);
  // A new load knows no selection, no slide and no film yet.
  const onOpen = useCallback<OnFrameOpen>(
    (target): void => {
      setSelectionRect(null);
      setDeck(null);
      clearMotion();
      typing.reset();
      const { writes, page } = desired.current;
      writes?.opened(`${target.sessionId}/${target.ref}`, page?.modifiedAt);
    },
    [clearMotion, typing.reset]
  );
  const loader = useFrameLoader({ ...input, typing: typing.active }, onOpen);
  const { setError, clearReadyTimer } = loader;
  const { lastScroll, restore, staged, showing, expected, openedAt } = loader.state;

  // What the agent shows: sent on change, and again after every load.
  const send = useCallback((which: AgentState): void => {
    const to = post.current;
    if (to) postAgentState(to, desired.current, which);
  }, []);
  useAgentStateSync(send, input, setSelectionRect);

  const followed = useCallback(
    (url: string) => reachedFrame(staged.current, showing.current, url),
    []
  );

  const onAgentMessage = useCallback(
    (message: DesignPreviewAgentMessage): void => {
      const current = desired.current;
      typing.hear(message);
      if (reportToHost(current, message)) return;
      switch (message.type) {
        case "ready": {
          const load = designFrameLoad(message.url);
          if (expected.current === null || (load !== null && load !== expected.current)) return;
          clearReadyTimer();
          setError(null);
          // The document reports its film (if any) after its `ready`: a link led to another one.
          clearMotion();
          lastScroll.current = message.scroll;
          // No load number: a link inside the page brought the frame here (never while a draft shows).
          const link = load === null && !current.draft ? followed(message.url) : null;
          if (link) {
            showing.current = link.reached;
            restore.current = null;
            setSelectionRect(null);
            send("all");
            current.onFollow(link.ref);
            return;
          }
          current.writes?.ready();
          send("all");
          const shownNow = showing.current;
          if (shownNow) current.onPainted?.({ openedAt: openedAt.current, scope: shownNow.key });
          restorePlace(restore, { post: post.current, lastScroll, deckAt });
          return;
        }
        case "scroll":
          lastScroll.current = { x: message.x, y: message.y };
          return;
        case "selectionRect":
          if (!message.rect) current.onSelectionEmptied?.();
          setSelectionRect(
            message.rect && (current.selection !== null || current.collecting)
              ? { rect: message.rect, viewport: message.viewport }
              : null
          );
          return;
        case "picked":
          current.onPicked({ ...message, label: pickedElementName(message.element) });
          return;
        case "deck":
          deckAt.current = message.index;
          setDeck({ index: message.index, total: message.total });
          return;
        case "motion":
          film.report(message);
          return;
      }
    },
    [
      send,
      followed,
      clearReadyTimer,
      setError,
      lastScroll,
      restore,
      expected,
      openedAt,
      film.report,
      clearMotion,
      typing.hear
    ]
  );

  const onPoster = useCallback((next: DesignFramePoster | null): void => {
    post.current = next;
  }, []);

  return {
    src: loader.src,
    error: loader.error,
    onAgentMessage,
    onPoster,
    deck,
    deckGo: (command) => goDeck(command, post.current, deckAt),
    motion: film.motion,
    motionGo: film.go,
    selectionRect,
    reload: loader.reload
  };
}
