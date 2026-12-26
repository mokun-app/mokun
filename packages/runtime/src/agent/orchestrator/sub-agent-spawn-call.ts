/**
 * One call of a sub-agent batch: its parent brief and parent facts, and the
 * settled result every call ends with.
 */

import type { ModelRole } from "../../models/types.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { parseSpawnSubAgentArgs, parseSubAgentTaskArgs } from "../../skills/sub-agent-tool-args.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isSessionSourced } from "../provenance/session-sourced.js";
import { buildUnavailableParentBrief } from "../sub-agent/sub-agent-per-call-guards.js";
import type { SubAgentParentBrief } from "../sub-agent/types.js";
import type { HistoryManager } from "./history/history-manager.js";
import type { SubAgentHandler } from "./sub-agent-handler.js";
import type { SubAgentCallResult } from "./sub-agent-run-report.js";

export type ParentBriefBuilder = (
  goal: string,
  ctxFiles: readonly string[]
) => Promise<SubAgentParentBrief | undefined> | SubAgentParentBrief | undefined;

/**
 * One call's failure is that call's result: the siblings of the batch still
 * run and every call is answered, or one bad spawn would fail the whole run.
 */
export function settledCallResult(
  settled: PromiseSettledResult<SubAgentCallResult>
): SubAgentCallResult {
  if (settled.status === "fulfilled") return settled.value;
  return {
    output: `[error] Sub-agent call failed: ${unknownErrorMessage(settled.reason)}`,
    isReport: false,
    filesWritten: []
  };
}

/** The summary only enriches the brief; a failing summary model never blocks a spawn. */
export async function readParentSummary(
  history: HistoryManager,
  role: ModelRole
): Promise<string | undefined> {
  try {
    return await history.getSummary(role);
  } catch (error) {
    noteSuppressedError("sub-agent-spawn-call.parent-summary", error, "best-effort");
    return undefined;
  }
}

export interface SpawnCallContext {
  abortSignal: AbortSignal;
  subAgentHandler: SubAgentHandler;
  parentFacts: {
    abortSignal: AbortSignal;
    parentFilesModifiedThisSession: Map<string, string>;
    parentFileWriteGenerations: Map<string, number>;
  };
  buildParentBrief: ParentBriefBuilder | undefined;
  summary: string | undefined;
  userTexts: readonly string[];
}

/** What the user wrote in this conversation: another session's message is not theirs. */
export function userWrittenTexts(history: readonly ProviderMessage[]): string[] {
  return history
    .filter((message) => message.role === "user" && !isSessionSourced(message))
    .map((message) => messageContentText(message.content));
}

/**
 * The brief carries the parent's guard facts (harness snapshot, skill scopes,
 * provenance) — they do not depend on the call args, so the brief is built even
 * when the args do not parse. A builder that still throws is logged and the
 * sub-agent runs on an explicit unavailable brief: universal guards on safe
 * defaults, and file writes refused because their scope guards lack parent facts.
 */
async function buildBriefFor(
  buildParentBrief: ParentBriefBuilder | undefined,
  callId: string,
  goal: string,
  ctxFiles: string[]
): Promise<SubAgentParentBrief | undefined> {
  if (!buildParentBrief) return undefined;
  try {
    return await buildParentBrief(goal, ctxFiles);
  } catch (error) {
    console.warn(
      `[sub-agent] parent brief failed for ${callId}; sub-agent writes fail closed:`,
      error
    );
    return buildUnavailableParentBrief();
  }
}

/** One spawn / task call of the batch, answered even when it fails. */
export async function runSpawnCall(
  spawnCall: ProviderToolCall,
  ctx: SpawnCallContext
): Promise<SubAgentCallResult> {
  const briefFor = (goal: string, ctxFiles: string[]) =>
    buildBriefFor(ctx.buildParentBrief, spawnCall.id, goal, ctxFiles);
  if (spawnCall.function.name !== "spawn_subagent") {
    const task = parseSubAgentTaskArgs(spawnCall.function.arguments);
    // A resume (`subagent_task` message) gets a fresh brief: the session must
    // not run on the facts of the submit that spawned it.
    const resumes = !("error" in task) && task.action === "message";
    const parentBrief = resumes ? await briefFor(task.message ?? "", []) : undefined;
    return ctx.subAgentHandler.handleSubAgentTask(spawnCall, {
      ...ctx.parentFacts,
      ...(parentBrief ? { parentBrief } : {})
    });
  }
  const args = parseSpawnSubAgentArgs(spawnCall.function.arguments);
  const parentBrief = await briefFor(args?.prompt ?? "", args?.ctxFiles ?? []);
  return ctx.subAgentHandler.handleSpawnSubAgent(spawnCall, {
    ...ctx.parentFacts,
    parentHistorySummary: ctx.summary,
    userTexts: ctx.userTexts,
    parentBrief
  });
}
