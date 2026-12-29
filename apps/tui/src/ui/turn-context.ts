/** What drawing a turn needs beside the turn itself. */

import { resolveStepBody } from "../../../tauri-gui/src/features/chat/step-body.js";
import type { ChatMessage, ChatStepView } from "../../../tauri-gui/src/domain/presentation.js";
import type { SubAgentRun } from "../../../tauri-gui/src/domain/sub-agent-runs.js";

import type { Folds } from "./folds.js";
import type { Row } from "./rows.js";
import type { StepDetails } from "./step-details.js";
import type { StepExtras } from "./steps.js";
import type { OpenAgent } from "./sub-agent.js";

export interface TurnContext {
  width: number;
  now: number;
  /** The run rests until the person answers. */
  waiting: boolean;
  folds: Folds;
  messageFor: (toolCallId: string) => ChatMessage | undefined;
  details: StepDetails;
  prose: (key: string, markdown: string) => Row[];
  /** The subagent one of these calls started or addressed. */
  agent: (toolCallIds: readonly string[], agentId?: string) => SubAgentRun | undefined;
  openAgent: OpenAgent;
  /** What a thinking step thought, as far as it is known. */
  thought: (step: ChatStepView, width: number) => readonly string[];
  /** A group is drawn open: its turn's whole text is wanted. */
  opened: () => void;
}

/** The detail behind an opened step; what the wire cut is fetched. */
export function extrasOf(step: ChatStepView, context: TurnContext): StepExtras {
  const message = step.toolCallId ? context.messageFor(step.toolCallId) : undefined;
  if (!message || step.phase === "running" || step.phase === "pending") return {};
  const body = resolveStepBody(step, message);
  if (!body) return {};
  const inline = body.diffMessage?.presentation?.diff;
  const cut =
    (body.diffMessage !== null && !inline) ||
    body.detail?.output?.truncated === true ||
    body.detail?.failureTruncated === true;
  const full = cut ? context.details.of(message) : undefined;
  const output = body.detail?.output;
  const detail = body.detail && {
    ...body.detail,
    ...(output && full?.output ? { output: { ...output, preview: full.output } } : {}),
    ...(full?.failure ? { failure: full.failure } : {})
  };
  return { detail, diff: full?.diff ?? inline };
}
