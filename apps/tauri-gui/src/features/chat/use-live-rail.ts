import { useMemo } from "react";
import type { ChatStreamState } from "../../application/chat-stream-reducer.js";
import {
  liveFailureNotice,
  lastFailureOffersContinue,
  type FailureNotice
} from "../../domain/failure-notice.js";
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
  /** The transcript on screen carries that row, so nothing else says the failure again. */
  failureShown: boolean;
  /** That row holds the Continue button. */
  failureContinues: boolean;
}

/** What the live turn tells the chat view: its rail header, its running call, its failure. */
export function useLiveRail(
  generating: boolean,
  stream: Pick<ChatStreamState, "liveTurn" | "streamingReasoning" | "scalars" | "messages">,
  /** Talk mode shows its own stage instead of the rows. */
  talking: boolean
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
  const continues = useMemo(() => lastFailureOffersContinue(messages), [messages]);
  return {
    ...rail,
    failure,
    failureShown: !talking && failure !== null,
    failureContinues: !talking && continues
  };
}
