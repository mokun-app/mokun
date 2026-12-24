/**
 * One question for the calls of an assistant message that ask for the same
 * reason: the approval mode "ask before edits" alone. The mode asks per call,
 * so a model that sorts fifteen files into folders raised fifteen dialogs for
 * what the user decided once. The tool executor runs a message's calls one by
 * one, so the batch travels as ambient scope (`runWithToolBatch`) and the
 * first such ask collects the calls still to come.
 *
 * Only an ask accept-edits would not have raised joins: a rule, a data-flow or
 * owed ask, a boundary ask, a safety-flagged call and every shell or MCP call
 * keep their own dialog.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { SHELL_WRITE_TOOLS } from "../../tools/tool-effects.js";
import {
  assessCall,
  prepareAsk,
  type AssessedCall,
  type AssessmentDeps,
  type PreparedAsk
} from "./permission-call-assessment.js";
import type { PermissionAskPrompt } from "./permission-ask-policy.js";
import { listedPhrases } from "./permission-ask-subject.js";
import { renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import type { PermissionResolution } from "../../permissions/permission-resolution.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/** The calls of one assistant message and the answers the group question already gave. */
export interface ToolBatch {
  readonly calls: readonly ProviderToolCall[];
  readonly answers: Map<string, Promise<PermissionResolution>>;
}

const batchScope = new AsyncLocalStorage<ToolBatch>();

/** Run the calls of one assistant message under one batch scope. */
export function runWithToolBatch<T>(calls: readonly ProviderToolCall[], fn: () => T): T {
  return batchScope.run({ calls, answers: new Map() }, fn);
}

export function currentToolBatch(): ToolBatch | undefined {
  return batchScope.getStore();
}

/** One call of a group question and the line the dialog shows for it. */
export interface ModeAskMember {
  call: ProviderToolCall;
  subject: DisplayPhrase;
}

/**
 * The line the dialog shows for a call whose ask is the approval mode's alone;
 * undefined for any ask something else raised.
 */
export function modeOnlySubject(a: AssessedCall, prepared: PreparedAsk): DisplayPhrase | undefined {
  const { preflight } = prepared;
  if (preflight.kind !== "ask" || preflight.denyCode) return undefined;
  const { prompt } = preflight;
  const modeOnly =
    a.evaluation.decision === "ask" &&
    a.evaluation.byApprovalMode === true &&
    a.untrustedFlowPhrase === undefined &&
    a.boundary?.decision !== "ask" &&
    !prepared.forcedDialog &&
    !SHELL_WRITE_TOOLS.has(prompt.toolName) &&
    !prompt.toolName.startsWith("mcp_") &&
    !prompt.command &&
    !prompt.safetyLevel &&
    !prompt.flagged &&
    !prompt.rememberRule &&
    !prompt.rememberPathPrefix &&
    prompt.suggestedPrefixes.length === 0;
  return modeOnly ? prompt.displayReasonPhrase : undefined;
}

/** How a mode-only ask finds the calls it may be answered for. */
export interface BatchAskPlan {
  batch: ToolBatch;
  /** The call judged as it will be when its turn comes; a member when its ask is the mode's alone. */
  assessLater: (call: ProviderToolCall) => Promise<ModeAskMember | undefined>;
}

/**
 * Put a mode-only ask: the first one of a batch collects the later calls whose
 * ask is the mode's alone and parks one question for all; each of those calls
 * then takes that answer instead of asking. A call that asks for another
 * reason by the time its turn comes never reaches this.
 */
export function askModeBatch(input: {
  plan: BatchAskPlan | undefined;
  leader: ModeAskMember;
  park: (members: readonly ModeAskMember[]) => Promise<PermissionResolution>;
}): Promise<PermissionResolution> {
  const { plan, leader, park } = input;
  const position = plan?.batch.calls.findIndex((call) => call.id === leader.call.id) ?? -1;
  if (!plan || position < 0) return park([leader]);
  const { batch } = plan;
  const answered = batch.answers.get(leader.call.id);
  if (answered) return answered;
  const group = (async () => {
    const members = [leader];
    for (const call of batch.calls.slice(position + 1)) {
      if (batch.answers.has(call.id)) continue;
      const member = await plan.assessLater(call);
      if (member) members.push(member);
    }
    const answer = park(members);
    for (const member of members.slice(1)) batch.answers.set(member.call.id, answer);
    return answer;
  })();
  batch.answers.set(leader.call.id, group);
  return group;
}

/** A later call of the batch, judged as it will be on its turn, as a member when its ask is the mode's alone. */
export async function modeAskMemberOf(
  deps: AssessmentDeps,
  call: ProviderToolCall
): Promise<ModeAskMember | undefined> {
  const assessment = await assessCall(deps, call);
  if ("refusal" in assessment) return undefined;
  const subject = modeOnlySubject(assessment.assessed, prepareAsk(deps, assessment.assessed));
  return subject ? { call, subject } : undefined;
}

/**
 * The question for a group: the leader's prompt with the members' lines as its
 * text, and the ids the one answer covers. A lone member is asked as it is.
 */
export function groupedAsk(
  prompt: PermissionAskPrompt,
  members: readonly ModeAskMember[]
): { prompt: PermissionAskPrompt; batch?: { toolCallIds: string[] } } {
  if (members.length < 2) return { prompt };
  const lines = listedPhrases(members.map((member) => member.subject));
  return {
    prompt: { ...prompt, displayReason: renderBasePhrase(lines), displayReasonPhrase: lines },
    batch: { toolCallIds: members.map((member) => member.call.id) }
  };
}
