/**
 * Executes a single sub-agent tool call: cancellation short-circuit,
 * context-file read caching, parent-write conflict / duplicate-append /
 * full-rewrite-of-already-modified-file guards (coder sub-agents only),
 * then the airlock, the parent middleware chain and result compaction.
 */

import { preToolUseBlockBody } from "../hooks/project-hooks.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { extractDirectTextWrites } from "../provenance/direct-write-content.js";
import { sanitizeToolResultText } from "../provenance/hidden-text-sanitizer.js";
import { classifyToolResultProvenanceClass } from "../provenance/tool-result-provenance.js";
import type { ToolResultProvenance } from "../provenance/types.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { comparedByMeaning, noteUntrustedEmbeddings } from "../provenance/semantic-provenance.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import { compactToolResultForHistory } from "../../tools/tool-result-budget.js";
import { composeMiddlewares } from "../tool-middleware.js";
import { bindNestedToolCalls } from "../nested-tool-calls.js";
import {
  finalizeToolCallThroughAirlock,
  planToolCallAirlock,
  refuseThroughAirlock,
  type AirlockExecutionOptions
} from "../airlock/tool-airlock.js";
import { displayOf, keepShownResult, shownResult } from "./sub-agent-shown-result.js";
import { extractUiDiff } from "../../tools/workspace-write/diff-preview.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { runWithToolProgress } from "../../display-catalog/tool-progress.js";
import {
  runWithHandlerRefusalProbe,
  runWithNestedToolCalls,
  runWithToolCallSignal,
  type HandlerRefusalProbe
} from "../../utils/tool-call-context.js";
import { agentDisallowsTool } from "./sub-agent-tool-prep.js";
import { exploreCallReadOnly } from "./tool-utils.js";
import {
  isPreviewedCall,
  markPreviewedCall,
  markRanCall,
  markRefusedCall
} from "./sub-agent-write-tracking.js";
import { classifyCallOutcome } from "../turn/tool-call/call-outcome.js";
import { isToolError } from "../turn/tool-call/tool-result-report.js";
import { toolMessage } from "./sub-agent-executor-helpers.js";
import { answerFromEmbeddedContext } from "./sub-agent-context-files.js";
import { refuseConflictingWrite } from "./sub-agent-write-conflicts.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import {
  applySubAgentPerCallGuard,
  resolveSubAgentGuardContext,
  type SubAgentGuardResult
} from "./sub-agent-per-call-guards.js";
import type {
  SubAgentConfig,
  SubAgentEventHandler,
  SubAgentGuardBlockRow,
  SubAgentState,
  ToolDescriptor
} from "./types.js";

/** The airlock settings the parent takes from its model profile and tool transport. */
export type SubAgentAirlockProfile = Omit<AirlockExecutionOptions, "mode">;

export interface SubAgentToolCallContext {
  config: SubAgentConfig;
  state: SubAgentState;
  executableTools: Map<string, ToolDescriptor>;
  /** Paths already written earlier in this sub-agent run, keyed by the tool that wrote them. */
  filesModifiedInSubAgent: Map<string, string>;
  /** Append-content fingerprints already saved this run, keyed by path. */
  appendFingerprintsInSubAgent: Map<string, Set<string>>;
  /** Full-file-rewrite claims made earlier IN THE SAME TURN (reset each turn). */
  fullRewriteClaimsThisTurn: Map<string, string>;
  /** Per-run airlock settings. */
  airlockProfile?: SubAgentAirlockProfile;
  onEvent?: SubAgentEventHandler;
  /** Parent-side tracing of guard blocks (the run has no dialog of its own). */
  recordGuardBlock?: (row: SubAgentGuardBlockRow) => void;
}

/**
 * Runs one tool call inside a sub-agent turn, returning the resulting tool
 * message. Reports the call as structured progress (`tool_started` /
 * `tool_finished`) — the parent builds labels from it, never from strings.
 */
export async function executeSubAgentToolCall(
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): Promise<ProviderMessage> {
  const { onEvent } = ctx;
  const toolName = toolCall.function.name;
  onEvent?.({
    kind: "tool_started",
    toolCallId: toolCall.id,
    toolName,
    argumentsJson: toolCall.function.arguments
  });
  // The agent's own tools report into its run, never into the parent's step.
  const message = await runWithToolProgress(
    onEvent
      ? (update) => {
          if (update.activity) {
            onEvent({
              kind: "tool_activity",
              toolCallId: toolCall.id,
              activity: update.activity,
              ...(update.activityPhrase ? { activityPhrase: update.activityPhrase } : {})
            });
          }
        }
      : null,
    async () => {
      try {
        return await runWithToolCallSignal(ctx.config.abortSignal, () =>
          runSubAgentToolCall(toolCall, ctx)
        );
      } finally {
        ctx.config.releasePreToolUse?.(toolCall.id);
      }
    }
  );
  onEvent?.({
    kind: "tool_finished",
    toolCallId: toolCall.id,
    toolName,
    argumentsJson: toolCall.function.arguments,
    failed: typeof message.content === "string" && isToolError(message.content, toolName),
    ...(isPreviewedCall(message) ? { previewed: true as const } : {}),
    result: shownResult(message)
  });
  return message;
}

/**
 * Mirror a block into the parent's policy trace so sub-agent guard activity
 * counts as an intervention instead of vanishing.
 */
function mirrorGuardBlock(
  ctx: SubAgentToolCallContext,
  toolCall: ProviderToolCall,
  guard: Extract<SubAgentGuardResult, { blocked: true }>
): void {
  ctx.recordGuardBlock?.({
    callId: toolCall.id,
    toolName: toolCall.function.name,
    agentId: ctx.state.id,
    reason: guard.message,
    guardId: guard.guardId
  });
}

/** Records the result on the parent's ledger when there is one; else classifies it from the call alone. */
function classifyRunResult(
  toolCall: ProviderToolCall,
  rawResult: string,
  ledger: UntrustedContentLedger | undefined,
  cwd: string | undefined
): Pick<ToolResultProvenance, "provenanceClass" | "gitHistory"> {
  const { name, arguments: argumentsJson } = toolCall.function;
  return ledger
    ? ledger.noteToolResultFlow(name, argumentsJson, rawResult, cwd)
    : {
        provenanceClass: classifyToolResultProvenanceClass(name, {
          argumentsJson,
          content: rawResult
        })
      };
}

/** The call as the user's PreToolUse hook leaves it, or the refusal it answers with. */
async function applyPreToolUseHook(
  modelCall: ProviderToolCall,
  call: ProviderToolCall,
  config: SubAgentConfig
): Promise<{ call: ProviderToolCall } | { refused: ProviderMessage }> {
  if (!config.preToolUseHook) return { call };
  const hook = await config.preToolUseHook(call, config.abortSignal);
  if (hook.blocked) {
    return {
      refused: toolMessage(
        modelCall.id,
        renderBlockedRefusal({
          code: "pre_tool_use_hook",
          body: preToolUseBlockBody(call.function.name, hook.blocked)
        })
      )
    };
  }
  return { call: hook.call };
}

/** Why this agent may not make the call, also when a wrapper led to the tool; undefined = it may. */
function withheldFromAgent(
  { function: { name, arguments: args } }: ProviderToolCall,
  config: SubAgentConfig,
  state: SubAgentState
): string | undefined {
  if (agentDisallowsTool(config, name)) {
    return `${name} is not allowed for this agent. Report what it would have been needed for.`;
  }
  if (state.type === "explore" && !exploreCallReadOnly(name, args)) {
    return `${name} is not declared read-only; this explore sub-agent is read-only. Report what should change instead.`;
  }
  return undefined;
}

async function runSubAgentToolCall(
  modelCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): Promise<ProviderMessage> {
  const { config, state, executableTools } = ctx;
  // `call_mcp_tool` (when this agent was offered it) runs as its inner MCP
  // tool from here on, so the hook, the explore contract and the permission
  // chain all see the real tool (`capability-call-admission.ts`).
  // A call naming a tool this agent was offered runs as itself: only a wrapper unwraps.
  const resolved = executableTools.has(modelCall.function.name)
    ? config.resolveCapabilityCall?.(modelCall)
    : undefined;
  const admission =
    resolved && resolved.call.function.name !== modelCall.function.name ? resolved : undefined;
  if (admission && state.type === "explore" && admission.tool.readOnly !== true) {
    return markRefusedCall(
      toolMessage(
        modelCall.id,
        `[error] ${admission.tool.name} is not declared read-only by its server; this explore sub-agent is read-only. Report what should change instead.`
      )
    );
  }
  // Respect cancellation — no new tool call, and no user hook, starts after abort.
  if (config.abortSignal?.aborted) {
    return toolMessage(
      modelCall.id,
      `[tool ${modelCall.function.name} skipped: agent was cancelled]`
    );
  }
  // User PreToolUse hooks first, like the parent's guard spine: a rewritten
  // input (`updatedInput`) then meets every sub-agent guard below.
  const hooked = await applyPreToolUseHook(modelCall, admission?.call ?? modelCall, config);
  if ("refused" in hooked) return markRefusedCall(hooked.refused);
  const toolCall = hooked.call;

  const withheld = withheldFromAgent(toolCall, config, state);
  if (withheld) return markRefusedCall(toolMessage(toolCall.id, `[error] ${withheld}`));

  const fromBrief = await answerFromEmbeddedContext(toolCall, ctx);
  if (fromBrief) return fromBrief;
  const refusedWrite = refuseConflictingWrite(toolCall, ctx);
  if (refusedWrite) return markRefusedCall(refusedWrite);

  const tool =
    (admission && toolCall.function.name === admission.tool.name ? admission.tool : undefined) ??
    executableTools.get(toolCall.function.name);
  if (!tool) {
    return toolMessage(
      toolCall.id,
      `[tool ${toolCall.function.name} not found in sub-agent tool set]`
    );
  }

  // Safety-class guards fail CLOSED: a missing parent brief (non-strict spawn
  // JSON, a brief builder that threw) falls back to safe defaults instead of
  // skipping secret-write / path-boundary / provenance checks altogether.
  const guard = await applySubAgentPerCallGuard(
    toolCall,
    resolveSubAgentGuardContext({
      parentBrief: config.parentBrief,
      cwd: config.cwd,
      agentType: state.type
    })
  );
  if (guard.blocked) {
    mirrorGuardBlock(ctx, toolCall, guard);
    return markRefusedCall(toolMessage(toolCall.id, guard.message));
  }

  return runThroughAirlock(tool, toolCall, ctx);
}

/**
 * One finished call: what the model reads (the airlock rendering, the ledger
 * and provenance bookkeeping, the sanitized text and the bounded result) and
 * the display channels beside it.
 */
function renderSubAgentResult(
  toolCall: ProviderToolCall,
  output: string,
  prepared: ReturnType<typeof planToolCallAirlock>["prepared"],
  finalizeOptions: ReturnType<typeof planToolCallAirlock>["finalizeOptions"],
  config: SubAgentConfig
): { text: string; display: ReturnType<typeof displayOf> } {
  const airlocked = prepared
    ? finalizeToolCallThroughAirlock(prepared, output, finalizeOptions)
    : undefined;
  const rawResult = airlocked?.rawContent ?? output;
  const provenanceContext = config.parentBrief?.provenance;
  const provenance = classifyRunResult(toolCall, rawResult, provenanceContext?.ledger, config.cwd);
  // Same hardening as the parent loop: no forged control markers in any
  // output, no invisible characters in untrusted output.
  const result = sanitizeToolResultText(
    airlocked ? extractUiDiff(airlocked.modelContent).clean : output,
    rawResult,
    { stripHidden: provenance.provenanceClass === "untrusted_origin", defang: true }
  );
  if (provenanceContext) {
    for (const write of extractDirectTextWrites(toolCall)) {
      provenanceContext.ledger.noteWrite(write.path, write.content, write.source);
    }
    // As in the parent loop: the text the model reads, not the raw output behind it.
    if (comparedByMeaning(provenance)) {
      noteUntrustedEmbeddings(provenanceEmbeddingProvider(), provenanceContext.ledger, [result]);
    }
  }
  // Keep sub-agent tool results bounded without hiding tail errors from
  // build/test logs. The shared compactor also normalizes empty outputs.
  const text = compactToolResultForHistory(toolCall.function.name, result, {
    toolArgs: toolCall.function.arguments,
    ...(config.cwd ? { workspaceRoot: config.cwd } : {}),
    ...(config.maxPromptTokens ? { contextBudgetTokens: config.maxPromptTokens } : {})
  });
  return { text, display: displayOf(airlocked) };
}

/**
 * The guarded call runs through the same airlock as the parent loop: repaired
 * and validated arguments reach the tool, a refused call never runs, and the
 * model reads the rendered outcome (fidelity notes included), not the raw output.
 */
async function runThroughAirlock(
  tool: ToolDescriptor,
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): Promise<ProviderMessage> {
  const { config } = ctx;
  const { prepared, finalizeOptions } = planToolCallAirlock(toolCall, tool.parameters, {
    mode: "enforce",
    ...ctx.airlockProfile
  });
  if (prepared?.rejectedOutcome?.status === "error") {
    const { result } = refuseThroughAirlock(
      prepared,
      prepared.rejectedOutcome.error,
      finalizeOptions
    );
    return markRefusedCall(toolMessage(toolCall.id, result.modelContent));
  }
  const executedCall = prepared?.toolCall ?? toolCall;
  const execute = tool.execute.bind(tool);
  // The shared parent chain includes permission middleware and lifecycle hooks.
  const probe: HandlerRefusalProbe = { refused: false };
  let handlerRan = false;
  const runner = composeMiddlewares(config.toolMiddlewares ?? [], async (call) => {
    handlerRan = true;
    return execute(call.function.arguments);
  });

  try {
    // A script the agent runs makes its calls through the agent's own chain.
    const nested = bindNestedToolCalls(
      config.toolMiddlewares ?? [],
      config.parentBrief?.provenance?.ledger,
      config.cwd
    );
    // Around the whole chain: a middleware that answers in the tool's place says what kind of answer.
    const answered = await runWithHandlerRefusalProbe(probe, () =>
      runWithNestedToolCalls(nested, () => runner(executedCall))
    );
    const { clean: output, uiDiff } = extractUiDiff(answered);
    const { text: rendered, display } = renderSubAgentResult(
      toolCall,
      output,
      prepared,
      finalizeOptions,
      config
    );
    // The result is on the ledger now: what the call brought into a sink file is judged with it.
    const sinkNote = await config.parentBrief?.provenance?.settleSinks?.();
    const truncated = sinkNote ? `${rendered}\n\n${sinkNote}` : rendered;
    const message = { role: "tool" as const, tool_call_id: toolCall.id, content: truncated };
    keepShownResult(message, { ...display, ...(uiDiff ? { uiDiff } : {}), output: rendered });
    const outcome = classifyCallOutcome(handlerRan, probe);
    if (outcome === "previewed") return markPreviewedCall(message);
    if (outcome === "refused") return markRefusedCall(message);
    return probe.programResult ? markRanCall(message) : message;
  } catch (error) {
    return {
      role: "tool" as const,
      tool_call_id: toolCall.id,
      content: `<error>Tool ${toolCall.function.name} failed: ${unknownErrorMessage(error, "unknown")}</error>`
    };
  }
}
