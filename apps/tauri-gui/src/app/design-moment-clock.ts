/**
 * The clock of the Design preview's paint moments (`reportDesignTiming`): the
 * wait between a user's action and the preview showing its result, one
 * stopwatch for every moment (edit, undo / redo, quick edit, draft) instead of
 * one per feature. A moment starts when the action does and ends at the next
 * `ready` of a load the frame opened after that — the page agent's own
 * "this document is up" signal (`use-design-frame.ts`). The runtime records the
 * row on the chat's trace split by serving class (`design/design-moments.ts`);
 * this only measures what the runtime cannot see.
 *
 * Fire and forget: nothing the UI does waits on a report, and a lost one is
 * lost. A moment is reported only for the displayed live chat — the one whose
 * id `live()` names when it starts and when it ends. One that never paints
 * within the frame's own ready wait is reported `failed`.
 */

import { useEffect, useMemo, useRef } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { DESIGN_FRAME_READY_TIMEOUT_MS } from "../domain/design-frame-url.js";

export type DesignPaintMoment =
  | "draft_painted"
  | "refine_painted"
  | "edit_painted"
  | "history_painted";

/** The params of `reportDesignTiming`. */
export interface DesignMomentReport {
  moment: DesignPaintMoment;
  durationMs: number;
  variant?: string;
  outcome: "ok" | "failed";
}

/** A moment under way; settling twice is a no-op. */
export interface DesignMomentTicket {
  /** The preview never showed the result (a refusal, an error). */
  failed: () => void;
  /** Nothing is to be reported: the action was handed elsewhere, or no longer applies. */
  drop: () => void;
}

export interface DesignMomentStart {
  /** The chat the action belongs to; reported only while it is the displayed one. */
  sessionId: string;
  /** What the paint is of (`<session>/<page ref>`): only a load of this page ends it. */
  scope: string;
  /** The kind of the moment (an edit kind, `undo` / `redo`, `first`). */
  variant?: string;
  /** Another moment of this kind and scope is already waiting: wait for the same paint, start no second one. */
  coalesce?: boolean;
}

export interface DesignMomentClock {
  /** Start a moment; null when it is not for the displayed chat (or is coalesced). */
  begin: (moment: DesignPaintMoment, start: DesignMomentStart) => DesignMomentTicket | null;
  /** The frame said `ready` for a load it opened at `openedAt` (this clock's time) of the page `scope`. */
  painted: (paint: { openedAt: number; scope: string }) => void;
}

export interface DesignMomentClockDeps {
  /** The displayed live chat. */
  live: () => string | null;
  now: () => number;
  send: (sessionId: string, report: DesignMomentReport) => void;
  /** How long a result may take to show before the moment is `failed`. */
  patience: number;
  schedule?: typeof setTimeout;
  cancel?: typeof clearTimeout;
}

interface Waiting {
  moment: DesignPaintMoment;
  start: DesignMomentStart;
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
}

export function createDesignMomentClock(deps: DesignMomentClockDeps): DesignMomentClock & {
  /** Drop everything waiting (the view is going away). */
  reset: () => void;
} {
  const schedule = deps.schedule ?? setTimeout;
  const cancel = deps.cancel ?? clearTimeout;
  const waiting = new Set<Waiting>();

  const settle = (entry: Waiting, outcome: "ok" | "failed" | "drop"): void => {
    if (!waiting.delete(entry)) return;
    cancel(entry.timer);
    const { sessionId, variant } = entry.start;
    if (outcome === "drop" || deps.live() !== sessionId) return;
    deps.send(sessionId, {
      moment: entry.moment,
      durationMs: Math.max(0, deps.now() - entry.startedAt),
      outcome,
      ...(variant ? { variant } : {})
    });
  };

  return {
    begin: (moment, start) => {
      if (deps.live() !== start.sessionId) return null;
      if (
        start.coalesce &&
        [...waiting].some((it) => it.moment === moment && it.start.scope === start.scope)
      ) {
        return null;
      }
      const entry: Waiting = {
        moment,
        start,
        startedAt: deps.now(),
        timer: schedule(() => settle(entry, "failed"), deps.patience)
      };
      waiting.add(entry);
      return { failed: () => settle(entry, "failed"), drop: () => settle(entry, "drop") };
    },
    painted: ({ openedAt, scope }) => {
      for (const entry of [...waiting]) {
        if (entry.start.scope === scope && entry.startedAt <= openedAt) settle(entry, "ok");
      }
    },
    reset: () => {
      for (const entry of [...waiting]) settle(entry, "drop");
    }
  };
}

const ignore = (): undefined => undefined;

/** `reportDesignTiming` in the chat `sessionId`, never awaited; a failure to send is not the user's concern. */
function sendDesignMoment(
  chatStore: Pick<ChatStore, "executeRaw">,
  sessionId: string,
  report: DesignMomentReport
): void {
  void chatStore
    .executeRaw(
      "reportDesignTiming",
      { ...report, durationMs: Math.round(report.durationMs) },
      { sessionId }
    )
    .then(ignore, ignore);
}

/** The clock of one Design preview, reporting through `chatStore`; `liveSessionId` is the displayed chat. */
export function useDesignMoments(
  chatStore: Pick<ChatStore, "executeRaw">,
  liveSessionId: string | null
): DesignMomentClock {
  const live = useRef(liveSessionId);
  live.current = liveSessionId;
  const clock = useMemo(
    () =>
      createDesignMomentClock({
        live: () => live.current,
        now: () => performance.now(),
        send: (sessionId, report) => sendDesignMoment(chatStore, sessionId, report),
        patience: DESIGN_FRAME_READY_TIMEOUT_MS
      }),
    [chatStore]
  );
  useEffect(() => clock.reset, [clock]);
  return clock;
}
