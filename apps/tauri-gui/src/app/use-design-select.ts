/**
 * The Design preview's one select mode (reference, comment and edit
 * share it). In the Design tab it is sticky: while a page is shown and nothing locks it (`armed`), a
 * plain click picks an element and the mode stays on; a click on the empty page ends the selection
 * (`deselected`), Escape too. The chat Canvas picks once, on request (`start`).
 *
 * The pick happens in the native frame: the page agent outlines the element
 * under the pointer and answers a click with `picked` (its facts, selector,
 * label and — Edit's purpose — its own text and computed style). "Ask in
 * chat" hands those facts to the runtime (`admitDesignElementReference`),
 * which validates them and admits the reference through the one attachment
 * registry, the composer adopts the chip — in the page's own chat, shown
 * first like every other action. The facts come from the page and are
 * untrusted until the runtime has read them.
 *
 * A Shift-, Cmd- or Ctrl-click collects several elements instead: the agent
 * keeps its mode on and owns the selection, the host shows how many are
 * collected, and "Ask in chat" hands them over as one reference. Escape or
 * Cancel clears the collection.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { DesignPreviewMode } from "@mokun/runtime/design-preview-agent";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignPinAnchor } from "../domain/design-catalog.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import { isRecord } from "../domain/is-record.js";
import { runsOf } from "../domain/design-text-runs.js";
import { designTargetKey, useActionTarget } from "./design-action-target.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import type { ElementJob } from "./design-element-jobs.js";
import { usePickState } from "./use-design-pick-state.js";
import { useSelectJobs } from "./use-design-select-jobs.js";
import { useDesignElementReach } from "./use-design-element-reach.js";
import type { ProvisionalReference } from "../application/attachment-controller.js";
import { useDesignPickReference } from "./use-design-pick-reference.js";
import { askAboutSelection, withSelector } from "./design-select-requests.js";
import type { DesignPickedMessage } from "./use-design-frame.js";
import type { DesignViewReader } from "./use-design-view.js";

/** Where a refused element sits: a shadow root or an embedded frame. */
export type DesignPickRefusal = "shadow" | "frame";

/** A pick mode that stays on until left: the chat Canvas's comment mode (its sidebar belongs to it). */
export type DesignSelectIntent = "comment";

/**
 * What a click on the open design's page does: Edit picks the element for the selection bar, Comment
 * for the comment card, Operate hands the page the pointer and its keys. One per open design.
 */
export type DesignMode = "edit" | "comment" | "operate";

/** What the page agent reported for a pick: "Ask in chat" sends the facts for the runtime to read. */
export interface DesignPicked {
  /** The primary element, as Edit and comment pins read it. */
  target: DesignEditTargetView;
  /** The primary element's facts. */
  element: unknown;
  /** The whole selection, primary first, as received. */
  elements: unknown[];
}

/**
 * A pick. `id` names the picked element for as long as the selection lives: a reselect gives it another
 * selector but keeps the id, so what follows the element (the card, an edit session) is keyed by it.
 * `intent` is the tool that picked it: the card opens on that tool's tab.
 */
export type DesignSelection = DesignPicked & { id: number; intent?: DesignSelectIntent };

/** What the page agent's pick gives the host: the primary element and the whole selection; null when the primary cannot be used. */
function readPick(message: DesignPickedMessage): DesignPicked | null {
  const target = designSelectTarget(message);
  const elements = message.elements ?? [message.element];
  return target ? { target, element: message.element, elements } : null;
}

/** The pick, marked with the tool that made it (none for the plain one-shot pick). */
function pickedBy(intent: DesignSelectIntent | null, selection: DesignSelection): DesignSelection {
  return intent ? { ...selection, intent } : selection;
}

export interface DesignSelect {
  /** Picking: the next click in the preview selects an element. */
  picking: boolean;
  /** The mode of the open design; it returns to Edit when another page is shown. */
  mode: DesignMode;
  /**
   * Changes the mode: the selection, a collection and a quick-edit notice end, nothing is sent. A
   * comment card stays until it is closed, so a note being written is never lost to the switch.
   */
  setMode: (mode: DesignMode) => void;
  /** The sticky pick mode, also while its card is open (Comment mode is one); null: the plain one-shot pick. */
  intent: DesignSelectIntent | null;
  selection: DesignSelection | null;
  /** The runtime cannot write to the picked element (a script builds it): only a sentence changes it. */
  unreachable?: boolean;
  /** Several elements collected so far (Shift / Cmd / Ctrl-click): the bar counts them; `selector` is the primary element's; null: none. */
  collection: { count: number; selector: string } | null;
  /** Changes when the page agent's mode and selection are to be set again (`DesignFrameInput.syncEpoch`). */
  syncEpoch: number;
  /** Why the last pick was refused (the element is not editable here); null: none to show. */
  refusal: DesignPickRefusal | null;
  /** The page agent's mode (the card needs text and style, so every pick is an edit pick). */
  agentMode: DesignPreviewMode;
  /** The agent's Edit mode stays on across picks. */
  agentSticky: boolean;
  /**
   * The Design tab's sticky mode on or off: on while a page is shown and nothing locks it (an earlier
   * version, a draft being written, Present, a board not zoomed into). Off ends the selection.
   */
  arm: (on: boolean) => void;
  /** Start the mode; `null` is the plain tool (one pick, then the card). */
  start: (intent: DesignSelectIntent | null) => void;
  /** Leave the mode: no picking, no card. */
  stop: () => void;
  /** Close the card or drop the collection; a sticky mode picks again, until stop() or Escape. */
  done: () => void;
  /** Ask in chat: the element becomes a reference chip in the composer. */
  askInChat: () => Promise<string | null>;
  /**
   * Quick edit: the selection and the user's sentence go to the runtime's fast lane (or, when it does not
   * apply, as an ordinary turn). The request is a job of the element (`jobs`) until it answers; the pick
   * stays meanwhile. Resolves to a failure reason, null once it is done or cancelled.
   */
  quickEdit: (sentence: string) => Promise<string | null>;
  /** Mokun at work on elements of the shown page, oldest first (`design-element-jobs.ts`). */
  jobs: readonly ElementJob[];
  /** Cancel a job: aborts its request, or stops the chat turn it became. */
  cancelJob: (id: number) => void;
  /**
   * The element the page keeps outlined while nothing is picked, so a job's tag has a box to stand on;
   * null: none. A pick or a collection outlines itself.
   */
  outlined: string | null;
  /** What the last quick edit did that the user should read, until the next pick or Escape; null: nothing to say. */
  notice: string | null;
  dismissNotice: () => void;
  /**
   * The selected element has another selector now (a reorder moved it): the page agent outlines the new one.
   * The card keeps its place until the agent reports the new box.
   */
  reselect: (selector: string) => void;
  /** The agent's pick; `message.collecting` when the click collected into a selection. */
  adoptPicked: (message: DesignPickedMessage) => void;
  /** The page lost the last collected element. */
  selectionEmptied: () => void;
  /** The agent refused a pick; the mode stays on and says why. */
  refuse: (reason: DesignPickRefusal) => void;
  dismissRefusal: () => void;
  /** The agent reports a click on the empty page: the selection and the collection end, the mode stays. */
  deselected: () => void;
  /**
   * Escape, one layer at a time: a selection or a collection closes (a sticky mode keeps
   * picking), then picking ends. False when nothing was selected in a sticky mode, or the mode was
   * off — the key is someone else's.
   */
  escape: () => boolean;
}

/** What the page frame is told of the select mode: the agent's mode, whether it stays on, and whether a collection is being made. */
export function selectFrameProps(
  select: Pick<DesignSelect, "agentMode" | "agentSticky" | "collection">
): { mode: DesignPreviewMode; sticky: boolean; collecting: boolean } {
  return {
    mode: select.agentMode,
    sticky: select.agentSticky,
    collecting: select.collection !== null
  };
}

/** A pick as Edit and comment pins read it (runtime `DomCommentAnchor` + style). */
export function designSelectTarget(message: DesignPickedMessage): DesignEditTargetView | null {
  // Page data: the box is read tolerantly (a forged pick gets zeros, never a throw).
  const element: unknown = message.element;
  const facts = isRecord(element) ? element : {};
  const anchor = readDesignPinAnchor({
    selector: message.selector,
    label: message.label,
    rect: facts.rect,
    viewport: facts.viewport
  });
  if (!anchor) return null;
  const runs = runsOf(message.style);
  const { image } = message;
  return {
    // A picked picture is its image: every edit (fit, spacing, alt text) addresses the `<img>`.
    anchor: image ? { ...anchor, selector: image.selector } : anchor,
    ...(message.style?.text ? { text: message.style.text } : {}),
    ...(runs ? { runs } : {}),
    style: message.style?.style ?? {},
    ...(image
      ? {
          image: {
            selector: image.selector,
            src: image.src,
            ...(image.alt !== undefined ? { alt: image.alt } : {}),
            objectFit: image.objectFit
          }
        }
      : {})
  };
}

interface SelectRequest {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string } | null;
  chosen: DesignPicked | null;
  view: ReturnType<DesignViewReader> | undefined;
  focusChat: ((sessionId: string) => Promise<void>) | undefined;
}

/** "Ask in chat": the selection becomes a composer reference and the mode ends once it is adopted. */
async function askAndEnd(
  request: SelectRequest,
  how: Pick<Parameters<typeof askAboutSelection>[0], "guard" | "adopt">,
  stop: () => void
): Promise<string | null> {
  const { chosen, page } = request;
  if (!chosen || !page) return null;
  const done = await askAboutSelection({ ...request, chosen, page, ...how });
  if (done.adopted) stop();
  return done.reason;
}

/** What the bar shows of a collected pick. */
function collectionChip(
  collected: ReturnType<typeof usePickState>["collected"]
): DesignSelect["collection"] {
  return collected
    ? { count: collected.elements.length, selector: collected.target.anchor.selector }
    : null;
}

export function useDesignSelect(input: {
  chatStore: ChatStore;
  /** The shown page: a page switch ends the mode; Ask in chat names it. */
  page: { sessionId: string; ref: string } | null;
  /** The composer's adopter for an admitted reference (the chat's own pick handler). */
  adoptReference: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /**
   * The composer's provisional chip: while an element (or a collection) is picked in Edit mode the chat
   * shows it as context, and it is admitted when a message is sent. Absent: the surface has none (the Canvas).
   */
  setProvisional?: ((entry: ProvisionalReference | null) => void) | undefined;
  /** Shows the chat that owns the page before its reference chip is adopted. */
  focusChat?: ((sessionId: string) => Promise<void>) | undefined;
  /** What the viewer shows, sent with the reference. */
  readView?: DesignViewReader | undefined;
  /** A modifier-click collects several elements (default). Off: a pick is always one element. */
  collect?: boolean;
  /** Times a quick edit until the preview shows it; absent: not timed. */
  moments?: DesignMomentClock | undefined;
  /** The chat is generating, and its own stop: a sentence that became a chat turn is a job until the turn ends. */
  turn?: { working: boolean; stop: () => void } | undefined;
}): DesignSelect {
  const { chatStore, page, adoptReference, focusChat, readView, collect = true } = input;
  const [armed, arm] = useState(false);
  const [mode, setModeState] = useState<DesignMode>("edit");
  const pick = usePickState();
  const { picking, setPicking, intent, setIntent, selection, setSelection, collected } = pick;
  const { setCollected, setRefusal, setNotice, picks, clearPick, resync } = pick;
  const pageKey = page ? `${page.sessionId}/${page.ref}` : null;
  const beginAction = useActionTarget(
    designTargetKey({ sessionId: page?.sessionId, ref: page?.ref })
  );
  const jobs = useSelectJobs({ ...input, readView, focusChat, beginAction, setNotice });
  const { clearChanged } = jobs;
  const armedNow = useRef(armed);
  armedNow.current = armed;
  useDesignPickReference({ ...input, mode, selection, collected });

  /** Leaving ends the pick and the tag of a change; `keepCard`: a comment card stays until it is closed. */
  const leave = useCallback(
    (keepCard: boolean): void => {
      pick.leave(keepCard);
      clearChanged();
    },
    [pick.leave, clearChanged]
  );
  const stop = useCallback((): void => leave(false), [leave]);
  useEffect(() => {
    stop();
    setModeState("edit");
  }, [pageKey, stop]);
  const commenting = intent ?? (armed && mode === "comment" ? "comment" : null);
  const done = (): void => {
    clearPick();
    clearChanged();
    // A sticky mode stays on until left: the next click picks the next element.
    if (commenting !== null) setPicking(true);
    resync();
  };

  return {
    picking,
    mode,
    setMode: (next) => {
      if (next === mode) return;
      setModeState(next);
      leave(true);
    },
    intent: commenting,
    selection,
    unreachable: useDesignElementReach(chatStore, page, selection),
    collection: collectionChip(collected),
    syncEpoch: pick.syncEpoch,
    refusal: pick.refusal,
    agentMode: mode !== "operate" && (picking || armed) ? "edit" : "none",
    agentSticky: armed && mode !== "operate",
    arm,
    start: (next) => {
      clearPick();
      setNotice(null);
      setIntent(next);
      setPicking(true);
      resync();
    },
    stop,
    done,
    askInChat: () =>
      askAndEnd(
        { chatStore, page, chosen: selection ?? collected, view: readView?.(), focusChat },
        { guard: beginAction(), adopt: adoptReference },
        stop
      ),
    quickEdit: (sentence) =>
      jobs.quickEdit(sentence, selection ?? collected, (id) => {
        if (!armedNow.current) stop();
        else {
          pick.clearChosen(id);
          clearChanged();
        }
      }),
    jobs: jobs.jobs,
    cancelJob: jobs.cancelJob,
    outlined: collected ? null : jobs.outlined,
    notice: pick.notice,
    dismissNotice: () => setNotice(null),
    reselect: (selector) => setSelection((prev) => prev && withSelector(prev, selector)),
    refuse: (reason) => {
      if (!(picking || armed)) return;
      clearChanged();
      setRefusal(reason);
    },
    dismissRefusal: () => setRefusal(null),
    adoptPicked: (message) => {
      if (mode === "operate" || (!picking && intent === null && !armed)) return;
      setRefusal(null);
      clearChanged();
      const adopted = readPick(message);
      // Collecting: the agent keeps its mode on and owns the selection until a plain click replaces it.
      if (collect && message.collecting === true) {
        if (adopted) setCollected({ id: ++picks.current, ...adopted });
        return;
      }
      setCollected(null);
      setPicking(false);
      if (adopted) setSelection(pickedBy(commenting, { id: ++picks.current, ...adopted }));
      else setIntent(null);
    },
    selectionEmptied: () => setCollected(null),
    deselected: () => {
      clearPick();
      clearChanged();
    },
    escape: () => {
      clearChanged();
      if (selection || collected) {
        done();
        return true;
      }
      if (armed || (!picking && intent === null)) return false;
      stop();
      return true;
    }
  };
}
