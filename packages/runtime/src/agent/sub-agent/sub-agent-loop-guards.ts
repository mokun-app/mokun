/**
 * Turn-level loop guards for coder sub-agents: the consecutive-tool-failure
 * hard stop and the read-only "exploration" nudge that forces a sub-agent
 * to start writing after too many read-only turns.
 *
 * Injection stays as a system message (sub-agent asymmetry — Intentional
 * Exceptions), but the **voice** is RecoveryMode so these reusable families
 * do not ship a parallel free-form `[SYSTEM:…]` contract beside the main loop.
 */

import { messageContentText } from "../../provider/openai-provider-types.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import type {
  ProviderMessage,
  ProviderToolCall,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { isWorkAffectingTool } from "../../tools/tool-effects.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import { buildRecoveryModeMessageForServing } from "../policy/recovery/recovery-mode.js";
import { isWriteCompletionCall } from "../turn/write/write-completion-policy.js";
import { buildCutToolCallRecovery } from "../turn/tool-call/cut-tool-call-recovery.js";
import { extractWritePathLenient } from "../turn/write/truncated-write-gate.js";
import type { ProviderUsageReport } from "../turn/provider-limits/usage-ledger.js";
import type { StreamAccumulator } from "../dialect/stream-accumulator.js";
import {
  renderRecoveryModeMessageWithEvidence,
  resolveSteeringForServingClass
} from "../policy/steering-render.js";
import { buildRejectedModelOutputRecoveryMode } from "../turn/run/rejected-output-recovery-mode.js";
import {
  buildExploreRecoveryMode,
  buildFailureRecoveryMode,
  buildTextOnlyPlanRecoveryMode
} from "../policy/recovery/recovery-mode-builders.js";
import { buildStreamRetryRecoveryMode } from "../policy/recovery/recovery-mode-stream-builders.js";

type ToolResultMessage = Pick<ProviderMessage, "tool_call_id" | "content">;

/**
 * Shell task control continues work the sub-agent already started (poll,
 * stdin, stop) — not a read-only browse, so it keeps the streak at zero.
 */
const SHELL_TASK_CONTROL_TOOLS = new Set([
  "shell_task",
  "shell_read",
  "shell_wait",
  "shell_stdin",
  "shell_kill"
]);

/**
 * True when this call acts on the workspace, judged per call through
 * TOOL_EFFECTS (`git` checkout/stash, `web_fetch mode:"collect"`, shell,
 * file writes) — never by tool name alone.
 */
export function isSubAgentActingCall(toolCall: Pick<ProviderToolCall, "function">): boolean {
  const { name, arguments: args } = toolCall.function;
  return isWorkAffectingTool(name, args ?? "{}") || SHELL_TASK_CONTROL_TOOLS.has(name);
}

/**
 * The summary stands inside the abort marker, and the parent looks for that
 * marker only in the last 2,000 characters (`SUBAGENT_PARTIAL_TAIL_WINDOW`);
 * the rest of that window is for the marker's own text and what follows it.
 * @provenance derived
 */
const FAILURE_SUMMARY_CHARS = 1_500;

/** Consecutive tool call names + truncated content, for the abort summary. */
export function buildConsecutiveFailureSummary(toolResults: ToolResultMessage[]): string {
  const summary = toolResults
    .map((r) => {
      const text = messageContentText(r.content);
      return `${r.tool_call_id ?? "?"}: ${text.slice(0, graphemeCutIndex(text, 200))}`;
    })
    .join("\n");
  return summary.slice(0, graphemeCutIndex(summary, FAILURE_SUMMARY_CHARS));
}

/** Nudge injected after an all-failed turn, before the hard-stop threshold. */
export function buildAllFailedNudge(
  consecutiveFailureTurns: number,
  maxConsecutiveFailures: number,
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return {
    role: "system" as const,
    content: buildRecoveryModeMessageForServing(
      buildFailureRecoveryMode(
        `All tool calls failed this turn (${consecutiveFailureTurns}/${maxConsecutiveFailures}). ` +
          "Stop repeating the same approach. Diagnose the specific error above and try a fundamentally different strategy. " +
          "If you cannot proceed, output a brief error summary and stop."
      ),
      servingClass
    )
  };
}

/** Nudge injected once a coder sub-agent has read without writing for too long. */
export function buildExploreOnlyNudge(
  exploreOnlyTurns: number,
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return {
    role: "system" as const,
    content: buildRecoveryModeMessageForServing(
      buildExploreRecoveryMode(exploreOnlyTurns, "change"),
      servingClass
    )
  };
}

/** Truncated generation on a write tool — same recovery voice as the parent loop. */
export function buildTruncatedWriteRecoveryMessage(
  toolNames: string,
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return {
    role: "system" as const,
    content: buildRecoveryModeMessageForServing(
      buildFailureRecoveryMode(
        `Tool(s) ${toolNames} failed — output was truncated by the generation limit and the file was NOT written. ` +
          "Use workspace_append to build large files in smaller chunks (<100 lines), or workspace_create for a smaller first section."
      ),
      servingClass
    )
  };
}

/**
 * Drop the call the output limit or a server runaway guard cut open
 * (`StreamAccumulator.cutToolCall`) — the main loop's `handleCutToolCall`. Cut
 * text writes stay with the truncated-write gate unless the server called the
 * cut a runaway. The notice is the main loop's copy.
 */
export function dropCutToolCall(
  acc: Pick<StreamAccumulator, "cutToolCall"> & Partial<Pick<StreamAccumulator, "serverRunaway">>,
  toolCalls: ProviderToolCall[],
  offeredTools: readonly ProviderToolDefinition[] | undefined,
  usage: Pick<ProviderUsageReport, "completionTokens"> | undefined,
  servingClass: ServingClass = "local_fragile"
): { toolCalls: ProviderToolCall[]; notice?: ProviderMessage; subject?: string } {
  const cut = acc.cutToolCall();
  const toolName = cut?.function.name.trim();
  const runaway = acc.serverRunaway;
  // A runaway cut drops a write too: its prefix is degenerate, not a first chunk.
  if (!cut || !toolName || (isWriteCompletionCall(cut) && runaway === undefined)) {
    return { toolCalls };
  }
  const recovery = buildCutToolCallRecovery({
    toolName,
    path: extractWritePathLenient(cut.function.arguments),
    parameters: offeredTools?.find((tool) => tool.function.name === toolName)?.function.parameters,
    outputTokens: usage?.completionTokens,
    runaway
  });
  return {
    toolCalls: toolCalls.filter((tc) => tc.id !== cut.id),
    subject: recovery.subject,
    notice: {
      role: "system" as const,
      content: renderRecoveryModeMessageWithEvidence(
        recovery.mode,
        recovery.evidence,
        resolveSteeringForServingClass(servingClass)
      )
    }
  };
}

function recoveryNudge(
  mode: Parameters<typeof buildRecoveryModeMessageForServing>[0],
  servingClass: ServingClass
): ProviderMessage {
  return {
    role: "system" as const,
    content: buildRecoveryModeMessageForServing(mode, servingClass)
  };
}

/** Tool calls whose JSON arguments could not be repaired — re-call, do not narrate. */
export function buildMalformedToolJsonNudge(
  failedToolNames: string,
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return recoveryNudge(
    buildStreamRetryRecoveryMode(
      `Tool call(s) for ${failedToolNames || "an unknown tool"} had malformed JSON that could not be repaired.`,
      { forbiddenPatterns: ["describing the work instead of re-calling the tool"] }
    ),
    servingClass
  );
}

/** The provider refused the sub-agent's own output (`isModelOutputRejection`) — re-call, do not narrate. */
export function buildRejectedModelOutputNudge(
  calledTools: readonly string[],
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return recoveryNudge(buildRejectedModelOutputRecoveryMode(calledTools), servingClass);
}

/** A coder sub-agent narrated the implementation instead of calling a write tool. */
export function buildNarratedImplementationNudge(
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return recoveryNudge(
    buildTextOnlyPlanRecoveryMode(
      "Your previous visible text described the implementation without calling any tools; it was not stored as working context.",
      {
        exitCondition: "every file you mention is written with a tool call",
        allowedToolFamilies: ["workspace write"],
        suggestedTools: ["workspace_create", "workspace_append"]
      }
    ),
    servingClass
  );
}

/** A coder sub-agent returned an empty response. */
export function buildEmptyResponseNudge(
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return recoveryNudge(
    buildStreamRetryRecoveryMode(
      "Your previous response was empty. Resume the assigned slice with the next concrete tool call; if you are blocked, return a brief error summary.",
      { forbiddenPatterns: ["another empty response"] }
    ),
    servingClass
  );
}

/** The turn budget is spent: the one tool-less turn left writes the report from what was read. */
export function buildTurnBudgetSpentNudge(
  maxTurns: number,
  servingClass: ServingClass = "local_fragile"
): ProviderMessage {
  return recoveryNudge(
    buildStreamRetryRecoveryMode(
      `Your budget of ${maxTurns} turns is spent and tools are no longer available. This is your last turn: write your report now from what you have already read — findings with file:line evidence, then what you did not get to.`,
      {
        answerAllowed: true,
        forbiddenPatterns: [
          "another tool call",
          "announcing further investigation instead of reporting"
        ]
      }
    ),
    servingClass
  );
}
