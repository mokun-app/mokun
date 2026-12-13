/**
 * The first send of a conversation: the greeting and starters of the empty stage leave while the
 * composer glides from the stage's middle to its bottom slot (a FLIP of its position, never its
 * width) and the transcript rises in behind it. It plays only when this conversation, empty a
 * moment ago, got its first turn from a send made on the empty stage — switching chats, opening a
 * new one or a snapshot arriving cut plainly. The stage's leaving parts are gone from React by then,
 * so each is cloned when the send is made and the clone fades out on its own.
 *
 * Reads the DOM by `data-composer-stage`, `data-empty-stage` and `data-timeline-stage`.
 */

import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { firstSend, motionDuration } from "../../ui/theme/tokens.js";

export interface GlideFacts {
  /** The render before: which conversation it showed and whether that was the empty stage. */
  before: { sessionId: string | null; empty: boolean };
  now: { sessionId: string | null; timeline: boolean };
  /** A send was made on the empty stage and has not played yet. */
  sentFromEmpty: boolean;
}

/**
 * True for the one transition that glides. A conversation without an id yet (a new chat) may
 * receive its id with the send; any other change of id is another conversation.
 */
export function playsFirstSendGlide(facts: GlideFacts): boolean {
  const { before, now } = facts;
  const sameConversation = before.sessionId === now.sessionId || before.sessionId === null;
  return facts.sentFromEmpty && before.empty && now.timeline && sameConversation;
}

interface Ghost {
  node: HTMLElement;
  box: { left: number; top: number; width: number; height: number };
}

interface PendingSend {
  sessionId: string | null;
  composerBottom: number;
  ghosts: Ghost[];
}

function captureGhosts(section: HTMLElement): Ghost[] {
  const origin = section.getBoundingClientRect();
  return Array.from(section.querySelectorAll<HTMLElement>("[data-empty-stage]")).map((source) => {
    const rect = source.getBoundingClientRect();
    const node = source.cloneNode(true) as HTMLElement;
    node.removeAttribute("data-empty-stage");
    node.setAttribute("aria-hidden", "true");
    return {
      node,
      box: {
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        width: rect.width,
        height: rect.height
      }
    };
  });
}

function leave(section: HTMLElement, ghosts: Ghost[], reduced: boolean): void {
  for (const { node, box } of ghosts) {
    Object.assign(node.style, {
      position: "absolute",
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      boxSizing: "border-box",
      pointerEvents: "none"
    });
    section.appendChild(node);
    const gone = node.animate(
      reduced
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: "translateY(0)", filter: "blur(0px)" },
            {
              opacity: 0,
              transform: `translateY(${-firstSend.leaveRise}px)`,
              filter: `blur(${firstSend.leaveBlur}px)`
            }
          ],
      {
        duration: reduced ? motionDuration.quick : motionDuration.standard,
        easing: "ease-in",
        fill: "forwards"
      }
    );
    gone.onfinish = () => node.remove();
  }
}

function glide(section: HTMLElement, fromBottom: number): void {
  const composer = section.querySelector<HTMLElement>("[data-composer-stage]");
  if (!composer) return;
  const offset = fromBottom - composer.getBoundingClientRect().bottom;
  if (Math.abs(offset) < 1) return;
  composer.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
    duration: firstSend.glideMs,
    easing: firstSend.curve
  });
}

function rise(section: HTMLElement, reduced: boolean): void {
  const transcript = section.querySelector<HTMLElement>("[data-timeline-stage]");
  if (!transcript) return;
  transcript.animate(
    [
      { opacity: 0, transform: reduced ? "none" : `translateY(${firstSend.enterRise}px)` },
      { opacity: 1, transform: "none" }
    ],
    {
      duration: reduced ? motionDuration.quick : firstSend.enterMs,
      delay: reduced ? 0 : firstSend.enterDelayMs,
      easing: "ease-out",
      fill: "backwards"
    }
  );
}

export interface FirstSendGlide {
  /** `send` that notes the moment it leaves the composer and forgets it when the send does not go out. */
  around: <Args extends unknown[], Result extends { ok: boolean }>(
    send: (...args: Args) => Promise<Result>
  ) => (...args: Args) => Promise<Result>;
}

export function useFirstSendGlide(
  section: RefObject<HTMLElement | null>,
  state: { sessionId: string | null; empty: boolean; timeline: boolean }
): FirstSendGlide {
  const pending = useRef<PendingSend | null>(null);
  const before = useRef({ sessionId: state.sessionId, empty: state.empty });
  const emptyNow = useRef(state.empty);
  emptyNow.current = state.empty;
  const sessionNow = useRef(state.sessionId);
  sessionNow.current = state.sessionId;

  const noteSend = useCallback(() => {
    const el = section.current;
    const composer = el?.querySelector<HTMLElement>("[data-composer-stage]");
    if (!el || !composer || !emptyNow.current || typeof el.animate !== "function") return;
    pending.current = {
      sessionId: sessionNow.current,
      composerBottom: composer.getBoundingClientRect().bottom,
      ghosts: captureGhosts(el)
    };
  }, [section]);
  const cancel = useCallback(() => {
    pending.current = null;
  }, []);

  useLayoutEffect(() => {
    const el = section.current;
    const send = pending.current;
    if (send) {
      const plays = playsFirstSendGlide({
        before: before.current,
        now: { sessionId: state.sessionId, timeline: state.timeline },
        sentFromEmpty: true
      });
      if (plays && el) {
        pending.current = null;
        const reduced = prefersReducedMotion();
        leave(el, send.ghosts, reduced);
        if (!reduced) glide(el, send.composerBottom);
        rise(el, reduced);
      } else if (state.sessionId !== send.sessionId && send.sessionId !== null) {
        pending.current = null;
      }
    }
    before.current = { sessionId: state.sessionId, empty: state.empty };
  }, [section, state.sessionId, state.empty, state.timeline]);

  const around = useCallback<FirstSendGlide["around"]>(
    (send) =>
      async (...args) => {
        noteSend();
        try {
          const result = await send(...args);
          if (!result.ok) cancel();
          return result;
        } catch (error) {
          cancel();
          throw error;
        }
      },
    [noteSend, cancel]
  );
  return { around };
}
