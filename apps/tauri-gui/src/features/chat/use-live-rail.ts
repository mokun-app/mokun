import { useMemo } from "react";
import type { ChatStreamState } from "../../application/chat-stream-reducer.js";
import { liveFailureNotice, type FailureNotice } from "../../domain/failure-notice.js";
import type { ChatStepView } from "../../domain/presentation.js";
import {
  liveRailHasHeader,
  liveRailPlanItemId,
  runningToolStep
} from "./turn-timeline-segments.js";

export interface LiveRail {
  /** The plan item the trailing group shows as its header. */
  planItemId: string | null;
  /** The rail ends in a group whose header names what happens now. */
  hasHeader: boolean;
  runningStep: ChatStepView | null;
  /** The failure row of the last turn. */
  failure: FailureNotice | null;
}

/** What the live turn tells the chat view: its rail header, its running call, its failure. */
export function useLiveRail(
  generating: boolean,
  stream: Pick<ChatStreamState, "liveTurn" | "streamingReasoning" | "scalars" | "messages">
): LiveRail {
  const { liveTurn, messages } = stream;
  const streams = Boolean(stream.streamingReasoning);
  const callId = stream.scalars.activeToolCallId;
  const rail = useMemo(
    () => ({
      planItemId: generating ? liveRailPlanItemId(liveTurn) : null,
      hasHeader: generating && liveRailHasHeader(liveTurn, streams),
      runningStep: generating ? runningToolStep(liveTurn, callId) : null
    }),
    [generating, liveTurn, streams, callId]
  );
  const failure = useMemo(() => liveFailureNotice(messages), [messages]);
  return { ...rail, failure };
}
