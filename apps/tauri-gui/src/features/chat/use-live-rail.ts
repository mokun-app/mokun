import { useMemo } from "react";
import { liveRailHasHeader, liveRailPlanItemId } from "./turn-timeline-segments.js";

/** What the live rail's trailing group tells the chat view: its plan item, and whether its header names what happens now. */
export function useLiveRail(
  generating: boolean,
  liveTurn: unknown,
  streamingReasoning: string | null | undefined
): { planItemId: string | null; hasHeader: boolean } {
  const streams = Boolean(streamingReasoning);
  return useMemo(
    () => ({
      planItemId: generating ? liveRailPlanItemId(liveTurn) : null,
      hasHeader: generating && liveRailHasHeader(liveTurn, streams)
    }),
    [generating, liveTurn, streams]
  );
}
