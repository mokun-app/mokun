import { createDesignMomentClock, type DesignMomentReport } from "../app/design-moment-clock.js";

/** A real clock whose reports are collected; `paint` is the frame's `ready` for a load opened later. */
export function recordingClock(live: string | null = "s1") {
  let now = 0;
  const sent: Array<{ sessionId: string; report: DesignMomentReport }> = [];
  const clock = createDesignMomentClock({
    live: () => live,
    now: () => now,
    send: (sessionId, report) => sent.push({ sessionId, report }),
    patience: 60_000
  });
  return {
    clock,
    sent,
    paint: (scope: string, after = 25) => {
      now += after;
      clock.painted({ openedAt: now, scope });
    }
  };
}
