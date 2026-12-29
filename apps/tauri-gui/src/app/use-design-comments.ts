/**
 * Comment pins of the page the Design tab previews. The element comes from the preview's one select
 * mode (`use-design-select.ts`); pins live in the runtime
 * (`updateArtifactComments`, a revisioned store) and a Send is the runtime's
 * own request (`sendArtifactComments`): it words the chat message, marks the
 * pins sent and answers with the pins left — for every open pin ("Send all")
 * or named ones (`pinIds`: the card's Send and a pin's own send). Nothing is
 * stored or decided client-side.
 *
 * The page shows the open pins as numbered markers (the native frame's agent,
 * `setMarkers` from `markers`); a pin change anywhere — another client, the
 * agent marking one done — bumps `workspaceFilesRevision`, which re-reads them.
 * A pin whose element is gone (`detached`) is listed without a marker.
 *
 * Every answer applies only while the page it was asked for is on screen, and
 * only the newest read or write wins (`design-action-target.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { DesignPreviewMarker } from "@mokun/runtime/design-preview-agent";
import type { ChatStore } from "../application/chat-store.js";
import {
  EMPTY_DESIGN_PINS,
  readDesignPins,
  type DesignPinAnchor,
  type DesignPins
} from "../domain/design-catalog.js";
import type { DesignMotionMoment } from "../domain/design-motion.js";
import type { DesignMotionMoments } from "./use-design-motion.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { designTargetKey, useActionTarget, useTargetLine } from "./design-action-target.js";
import {
  addPinOp,
  applyPinOps,
  readDetachedPinIds,
  sendPinsRequest,
  type PinOp
} from "./design-comment-requests.js";
import { ipcFailure } from "./use-design-preview-actions.js";
import { isRecord } from "../domain/is-record.js";
import type { DesignCommentActions } from "../features/design/DesignCommentComposer.js";

export interface DesignComments {
  pins: DesignPins;
  /** Pins whose element is no longer on the page: listed, never marked. */
  detached: ReadonlySet<string>;
  /** The page's markers: open attached pins in stored order, numbered from 1 (the panel's numbers). */
  markers: DesignPreviewMarker[];
  /**
   * Resolves true once saved; `error` says why otherwise. On a motion page
   * `moment` is where in the film the pin was placed.
   */
  add: (
    anchor: DesignPinAnchor,
    text: string,
    moment?: DesignMotionMoment | null
  ) => Promise<boolean>;
  resolve: (id: string) => void;
  reopen: (id: string) => void;
  remove: (id: string) => void;
  /** Send all open pins ("Send all"); single-flight; true when sent. */
  send: () => Promise<boolean>;
  /** Send one pin on its own (its row's send); true when sent. */
  sendPin: (id: string) => Promise<boolean>;
  /** Sends the pin the last `add` saved; true once it went out. */
  sendAdded: () => Promise<boolean>;
  /** Pins whose message waits behind the running turn. */
  queued: ReadonlySet<string>;
  /** A send is on its way: the button waits instead of sending twice. */
  sending: boolean;
  /** Last refused or failed pin read, change or send of this page. */
  error: string | null;
  dismissError: () => void;
}

/** The pins of one page as last read, with the page they belong to. */
interface PinsOf {
  key: string;
  pins: DesignPins;
  detached: Set<string>;
}

const NO_DETACHED: ReadonlySet<string> = new Set();

export function useDesignComments(input: {
  chatStore: ChatStore;
  sessionId: string | null;
  pageRef: string | null;
  /** Shows the chat that owns the page before a send goes to it. */
  focusChat?: ((sessionId: string) => Promise<void>) | undefined;
  /** `workspaceFilesRevision`: pins changed elsewhere are read again. */
  revision?: number | undefined;
  /** The chat is generating: queued pins wait for their turn, and its end reads the pins again. */
  working?: boolean | undefined;
}): DesignComments {
  const { chatStore, sessionId, pageRef, focusChat, working = false } = input;
  const key = designTargetKey({ sessionId, ref: pageRef });
  const beginAction = useActionTarget(key);
  const line = useTargetLine(key);
  const [stored, setStored] = useState<PinsOf | null>(null);
  // Newest read or write wins: an older answer never overwrites a newer state.
  const sequence = useRef(0);
  const added = useRef<string | null>(null);
  const pins = stored && stored.key === key ? stored.pins : EMPTY_DESIGN_PINS;
  const detached = stored && stored.key === key ? stored.detached : NO_DETACHED;

  const setLine = line.set;
  const commit = useCallback((at: string, result: unknown): void => {
    setStored({ key: at, pins: readDesignPins(result), detached: readDetachedPinIds(result) });
  }, []);

  useEffect(() => {
    if (!sessionId || !pageRef) return;
    const guard = beginAction();
    const mine = ++sequence.current;
    void chatStore
      .executeRaw("listArtifactComments", { sessionId, path: pageRef })
      .then((outcome) => {
        if (!guard.current() || mine !== sequence.current) return;
        const failure = ipcFailure(outcome);
        if (failure) {
          setLine(failure, guard);
          return;
        }
        if (outcome.kind === "ok") commit(guard.key, outcome.result);
        setLine(null, guard);
      });
  }, [chatStore, sessionId, pageRef, input.revision, working, beginAction, setLine, commit]);

  const apply = useCallback(
    async (
      ops: PinOp[],
      baseRevision: number,
      guard: ReturnType<typeof beginAction>
    ): Promise<DesignPins | null> => {
      if (!sessionId || !pageRef) return null;
      sequence.current += 1;
      const mine = sequence.current;
      const done = await applyPinOps(chatStore, { sessionId, pageRef }, ops, baseRevision);
      if (guard.current() && mine === sequence.current) {
        if (done.result !== null) commit(guard.key, done.result);
        setLine(done.error, guard);
      }
      return done.pins;
    },
    [chatStore, sessionId, pageRef, setLine, commit]
  );

  const add = async (
    anchor: DesignPinAnchor,
    text: string,
    moment: DesignMotionMoment | null | undefined,
    guard: ReturnType<typeof beginAction>
  ): Promise<DesignPins | null> =>
    text.trim() ? apply([addPinOp(anchor, text.trim(), moment)], pins.revision, guard) : null;

  const { sendPins, sending, queued } = usePinSend({
    chatStore,
    sessionId,
    pageRef,
    focusChat,
    working,
    setLine,
    commit,
    sequence
  });

  const markers = useMemo(() => designPinMarkers(pins, detached), [pins, detached]);

  return {
    pins,
    detached,
    markers,
    add: async (anchor, text, moment) => {
      const known = new Set(pins.pins.map((pin) => pin.id));
      const saved = await add(anchor, text, moment, beginAction());
      added.current = saved?.pins.findLast((pin) => !known.has(pin.id))?.id ?? null;
      return saved !== null;
    },
    sendAdded: async () => added.current !== null && sendPins(pins, beginAction(), [added.current]),
    queued,
    resolve: (id) =>
      void apply([{ op: "update", id, resolved: true }], pins.revision, beginAction()),
    reopen: (id) =>
      void apply([{ op: "update", id, resolved: false }], pins.revision, beginAction()),
    remove: (id) => void apply([{ op: "remove", id }], pins.revision, beginAction()),
    send: () => sendPins(pins, beginAction()),
    sendPin: (id) => sendPins(pins, beginAction(), [id]),
    sending,
    error: line.text,
    dismissError: () => setLine(null)
  };
}

/** Sends pins to the chat, one send at a time, and remembers the ones that wait behind a running turn. */
function usePinSend(input: {
  chatStore: ChatStore;
  sessionId: string | null;
  pageRef: string | null;
  focusChat: ((sessionId: string) => Promise<void>) | undefined;
  working: boolean;
  setLine: ReturnType<typeof useTargetLine>["set"];
  commit: (at: string, result: unknown) => void;
  /** The page's read counter: a send's answer outdates older reads. */
  sequence: MutableRefObject<number>;
}) {
  const { chatStore, sessionId, pageRef, focusChat, setLine, commit, sequence } = input;
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const queue = useQueuedPins(input.working);
  type Guard = ReturnType<ReturnType<typeof useActionTarget>>;

  const sendPins = useCallback(
    async (current: DesignPins, guard: Guard, pinIds?: string[]): Promise<boolean> => {
      if (sendingRef.current || !sessionId || !pageRef) return false;
      if (!pinIds && !current.send) return false;
      sendingRef.current = true;
      setSending(true);
      let sent = false;
      try {
        await focusChat?.(sessionId);
        const answer = await sendPinsRequest(chatStore, { sessionId, pageRef }, pinIds);
        sent = true;
        if (isRecord(answer) && answer.queued === true) {
          queue.hold(pinIds ?? current.send?.ids ?? []);
        }
        if (guard.current()) {
          sequence.current += 1;
          commit(guard.key, answer);
        }
      } catch (cause) {
        if (guard.current()) setLine(unknownErrorMessage(cause), guard);
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
      return sent;
    },
    [focusChat, chatStore, sessionId, pageRef, setLine, commit, sequence, queue.hold]
  );

  return { sendPins, sending, queued: queue.ids };
}

/**
 * The pins whose message the runtime queued: they wait while the turn that was running goes on, and
 * leave the queue when the next one starts.
 */
function useQueuedPins(working: boolean): {
  ids: ReadonlySet<string>;
  hold: (ids: readonly string[]) => void;
} {
  const [ids, setIds] = useState<ReadonlySet<string>>(NO_DETACHED);
  const behind = useRef(false);
  const running = useRef(working);
  running.current = working;
  const hold = useCallback((next: readonly string[]): void => {
    behind.current = running.current;
    setIds(new Set(next));
  }, []);
  useEffect(() => {
    if (!working) behind.current = false;
    else if (!behind.current) setIds((held) => (held.size === 0 ? held : NO_DETACHED));
  }, [working]);
  return { ids, hold };
}

/**
 * Open attached pins in stored order, numbered from 1 — what the page's markers
 * and the panel show. A detached pin has no element to mark and no number.
 */
export function designPinMarkers(
  pins: DesignPins,
  detached: ReadonlySet<string> = NO_DETACHED
): DesignPreviewMarker[] {
  return pins.pins
    .filter((pin) => !pin.resolved && !detached.has(pin.id))
    .map((pin, index) => ({
      n: index + 1,
      selector: pin.anchor.selector,
      ...(pin.anchor.label ? { label: pin.anchor.label } : {})
    }));
}

/** The select card's comment form for the picked element: it saves a pin at the moment of the film the pick was made at. */
export function pinFormFor(
  comments: DesignComments,
  anchor: DesignPinAnchor,
  moments: DesignMotionMoments
): DesignCommentActions {
  return {
    add: (text) => comments.add(anchor, text, moments.picked()),
    askFiled: comments.sendAdded,
    error: comments.error
  };
}
