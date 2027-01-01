/**
 * The structured plan-approval answer (`resolvePlanApproval`).
 *
 * This processor is the one owner of plan approval, so no client composes it
 * from a mode switch plus a typed send: it validates the marked plan turn, flips the mode, and admits the
 * proceed/feedback turn through the same idempotent admission every user send
 * uses. Refusals carry a display phrase, so the card shows them in the
 * caller's UI language (`displayPhrases`, resolved by the IPC layer).
 */

import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { PlanStep } from "../../contracts/store-message.js";
import { withoutPlanSteps } from "../../agent/presentation/plan-steps.js";
import { stripPlanApprovalMarkersState } from "../../agent/store/agent-store-assistant-reducers.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import { planProceedMessage } from "../../permissions/approval-mode.js";
import type { IpcActionResult } from "../protocol.js";
import { admitSendOnce, type SendMessageResult } from "./generation-send.js";

export interface ResolvePlanApprovalParams {
  messageId?: string;
  decision?: unknown;
  feedback?: unknown;
  leaveOut?: unknown;
}

function markedPlanMessage(state: AgentState) {
  return [...state.messages]
    .reverse()
    .find((message) => message.role === "assistant" && message.planApproval);
}

const APPROVED_MODE = "accept-edits" as const;

type PlanRefusalKey = Extract<StepProseKey, `plan.refused.${string}`>;

function refuse(key: PlanRefusalKey): IpcActionResult {
  const reason = phrase(key);
  return {
    handled: true,
    result: { success: false, reason: renderBasePhrase(reason), displayPhrases: { reason } }
  };
}

/** A refused or failed admission, in the admission's own words when it has a localized phrase. */
function refusedSend(sent: SendMessageResult): IpcActionResult {
  if (sent.displayPhrases) {
    return {
      handled: true,
      result: {
        success: false,
        reason: sent.reason ?? renderBasePhrase(sent.displayPhrases.reason),
        ...(sent.code ? { code: sent.code } : {}),
        displayPhrases: sent.displayPhrases
      }
    };
  }
  if (sent.reason) return { handled: true, result: { success: false, reason: sent.reason } };
  return refuse("plan.refused.not_sent");
}

interface PlanAnswerLatch {
  signature: string;
  outcome: Promise<IpcActionResult>;
}

const answerLatches = new WeakMap<object, Map<string, PlanAnswerLatch>>();

function latchesOf(store: object): Map<string, PlanAnswerLatch> {
  let latches = answerLatches.get(store);
  if (!latches) {
    latches = new Map();
    answerLatches.set(store, latches);
  }
  return latches;
}

/** The marked plan's steps among the ids a client wants left out. */
function stepsLeftOut(steps: readonly PlanStep[], leaveOut: unknown): PlanStep[] {
  const ids = new Set(Array.isArray(leaveOut) ? leaveOut : []);
  return steps.filter((step) => ids.has(step.id));
}

function answerSignature(
  decision: string,
  feedback: unknown,
  leftOut: readonly PlanStep[]
): string {
  return decision === "approve"
    ? `approve:${leftOut.map((step) => step.id).join("\n")}`
    : `request_changes:${typeof feedback === "string" ? feedback.trim() : ""}`;
}

/**
 * One answer per plan marker at a time, taken synchronously before the first
 * await: a second client's approve or feedback arriving while the first is
 * still being admitted would otherwise flip the mode under it. The same
 * answer joins the first one's outcome (a retry); a different one is refused.
 */
function joinHeldAnswer(
  store: object,
  markerId: string,
  signature: string
): Promise<IpcActionResult> | undefined {
  const held = latchesOf(store).get(markerId);
  if (!held) return undefined;
  return held.signature === signature
    ? held.outcome
    : Promise.resolve(refuse("plan.refused.answered"));
}

function holdAnswer(
  store: object,
  markerId: string,
  signature: string,
  run: () => Promise<IpcActionResult>
): Promise<IpcActionResult> {
  const latches = latchesOf(store);
  const outcome: Promise<IpcActionResult> = run().finally(() => {
    if (latches.get(markerId)?.outcome === outcome) latches.delete(markerId);
  });
  latches.set(markerId, { signature, outcome });
  return outcome;
}

async function sendFeedback(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "store"
    | "workspaceRoot"
  >,
  markerId: string,
  text: string,
  signal: AbortSignal | undefined
): Promise<IpcActionResult> {
  const sent = await admitSendOnce(
    deps,
    { text, clientMessageId: `plan-feedback:${markerId}` },
    signal
  );
  if (!sent.success) return refusedSend(sent);
  // The plan was answered; the card must not offer the same buttons again.
  deps.store.setState((prev) => stripPlanApprovalMarkersState(prev));
  return { handled: true, result: { success: true, queued: sent.queued === true } };
}

/**
 * The proceed turn must already run outside plan mode and without the steps the
 * user left out, so the mode flips and the task list shrinks before the
 * admission. A refused or aborted admission puts both back, but only while they
 * still hold what approve set: a mode the user picked meanwhile stays. The marker only dies once the turn is in.
 */
async function approvePlan(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "store"
    | "workspaceRoot"
  >,
  markerId: string,
  leftOut: readonly PlanStep[],
  signal: AbortSignal | undefined
): Promise<IpcActionResult> {
  const { todos: planned } = deps.store.getState();
  const kept = leftOut.length > 0 ? withoutPlanSteps(planned, leftOut) : planned;
  deps.store.setState((prev) => ({ ...prev, approvalMode: APPROVED_MODE, todos: kept }));
  let admitted = false;
  try {
    const sent = await admitSendOnce(
      deps,
      {
        text: planProceedMessage(leftOut.map((step) => step.title)),
        clientMessageId: `plan-approval:${markerId}`
      },
      signal
    );
    admitted = sent.success;
    if (!sent.success) return refusedSend(sent);
    deps.store.setState((prev) => stripPlanApprovalMarkersState(prev));
    return { handled: true, result: { success: true, queued: sent.queued === true } };
  } finally {
    if (!admitted) {
      deps.store.setState((prev) => ({
        ...prev,
        ...(prev.approvalMode === APPROVED_MODE ? { approvalMode: "plan" as const } : {}),
        todos: prev.todos === kept ? planned : prev.todos
      }));
    }
  }
}

export async function resolvePlanApprovalAction(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "store"
    | "workspaceRoot"
  >,
  rawParams: unknown,
  signal: AbortSignal | undefined
): Promise<IpcActionResult> {
  const { messageId, decision, feedback, leaveOut } = (rawParams ??
    {}) as ResolvePlanApprovalParams;
  if (decision !== "approve" && decision !== "request_changes") {
    return refuse("plan.refused.decision");
  }
  const state = deps.store.getState();
  const marked = markedPlanMessage(state);
  const named = typeof messageId === "string" && messageId ? messageId : undefined;
  const steps = marked?.planSteps ?? [];
  const leftOut = stepsLeftOut(steps, leaveOut);
  const signature = answerSignature(decision, feedback, leftOut);
  // A retry of an answer in flight sees the mode the first one already flipped.
  const held =
    marked && (!named || named === marked.id)
      ? joinHeldAnswer(deps.store, marked.id, signature)
      : undefined;
  if (held) return held;
  if (state.approvalMode !== "plan") return refuse("plan.refused.not_plan_mode");
  if (state.generating) return refuse("plan.refused.generating");
  if (!marked) return refuse("plan.refused.no_plan");
  if (named && marked.id !== named) return refuse("plan.refused.stale");

  if (decision === "request_changes") {
    const text = typeof feedback === "string" ? feedback.trim() : "";
    if (!text) return refuse("plan.refused.feedback_required");
    return holdAnswer(deps.store, marked.id, signature, () =>
      sendFeedback(deps, marked.id, text, signal)
    );
  }
  if (steps.length > 0 && leftOut.length === steps.length) return refuse("plan.refused.no_steps");
  return holdAnswer(deps.store, marked.id, signature, () =>
    approvePlan(deps, marked.id, leftOut, signal)
  );
}
