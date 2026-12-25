/**
 * Executes a single sub-agent tool call: cancellation short-circuit,
 * context-file read caching, parent-write conflict / duplicate-append /
 * full-rewrite-of-already-modified-file guards (coder sub-agents only),
 * then the airlock, the parent middleware chain and result compaction.
 */

import { preToolUseBlockBody } from "../hooks/project-hooks.js";
import { stat } from "node:fs/promises";
import path from "node:path";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { extractDirectTextWrites } from "../provenance/direct-write-content.js";
import { sanitizeToolResultText } from "../provenance/hidden-text-sanitizer.js";
import { classifyToolResultProvenanceClass } from "../provenance/tool-result-provenance.js";
import type { ProvenanceClass } from "../provenance/types.js";
import type { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { noteUntrustedEmbeddings } from "../provenance/semantic-provenance.js";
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
import { extractUiDiff } from "../../tools/workspace-write/diff-preview.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { runWithToolProgress } from "../../display-catalog/tool-progress.js";
import {
  runWithHandlerRefusalProbe,
  runWithNestedToolCalls,
  runWithToolCallSignal,
  type HandlerRefusalProbe
} from "../../utils/tool-call-context.js";
import { FULL_FILE_REWRITE_TOOLS, toolCallWritesFiles } from "../../tools/tool-effects.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { exploreCallReadOnly } from "./tool-utils.js";
import { markProgramResult } from "./sub-agent-write-tracking.js";
import { isToolError } from "../orchestrator/tool-result-report.js";
import { parentAuthoredPath, parentModifiedPathSinceSpawn } from "./sub-agent-executor-helpers.js";
import {
  fingerprintAppendContent,
  parseToolContent,
  parseWriteToolPaths
} from "../orchestrator/tool-call/tool-call-parsing.js";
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
    failed: typeof message.content === "string" && isToolError(message.content, toolName)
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
): ProvenanceClass {
  const { name, arguments: argumentsJson } = toolCall.function;
  return ledger
    ? ledger.noteToolResultFlow(name, argumentsJson, rawResult, cwd).provenanceClass
    : classifyToolResultProvenanceClass(name, { argumentsJson, content: rawResult });
}

function toolMessage(toolCallId: string, content: string): ProviderMessage {
  return { role: "tool" as const, tool_call_id: toolCallId, content };
}

/** A whole-file read of a file the brief embeds, answered from the brief while the snapshot is current. */
async function answerFromEmbeddedContext(
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): Promise<ProviderMessage | undefined> {
  const { config, filesModifiedInSubAgent } = ctx;
  // Short-circuit only while the embedded snapshot is still current. Any
  // parent/sub-agent write or post-embed filesystem change must go through the
  // real workspace_read tool and its middleware chain.
  if (toolCall.function.name !== "workspace_read" || config.contextFiles.length === 0) {
    return undefined;
  }
  const readArgs = parseNormalizedToolArguments(toolCall.function.arguments);
  // Only a whole-file read of a wholly embedded file is answered from the
  // brief; a range, or a file embedded as a head, goes to the real tool.
  const wholeFileRead = readArgs.offset === undefined && readArgs.limit === undefined;
  const hit =
    typeof readArgs.path === "string" && wholeFileRead
      ? config.contextFiles.find((f) => f.path === readArgs.path && f.embeddedLines === undefined)
      : undefined;
  if (!hit) return undefined;
  try {
    const currentPath = path.resolve(config.cwd ?? process.cwd(), hit.path);
    const metadata = await stat(currentPath);
    const parentWrote = parentModifiedPathSinceSpawn(
      config.parentFilesModifiedThisSession,
      config.parentFilesModifiedAtSpawn,
      hit.path,
      config.parentFileWriteGenerations,
      config.parentFileWriteGenerationsAtSpawn
    );
    const subAgentWrote = filesModifiedInSubAgent.has(hit.path);
    const snapshotIsFresh =
      hit.embeddedAtMs !== undefined &&
      metadata.mtimeMs <= hit.embeddedAtMs &&
      hit.mtimeMs === metadata.mtimeMs &&
      hit.size === metadata.size;
    if (!parentWrote && !subAgentWrote && snapshotIsFresh) {
      // The content is already in the brief (kept through compaction):
      // point at it instead of paying for the same file twice.
      return toolMessage(
        toolCall.id,
        `\`${hit.path}\` is unchanged since you were spawned; its full content is in ` +
          "REFERENCE FILES in your task message. Use that copy."
      );
    }
  } catch (error) {
    // Fall through to the real workspace_read tool when the snapshot path
    // disappeared or its metadata cannot be checked.
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      console.warn("[sub-agent] embedded-context freshness check failed:", error);
    }
  }
  return undefined;
}

/**
 * Parent-write conflict, duplicate-append and full-rewrite-of-a-modified-file
 * refusals (general sub-agents only); a full rewrite that passes is claimed for
 * the rest of the turn.
 */
function refuseConflictingWrite(
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): ProviderMessage | undefined {
  const { config, state, filesModifiedInSubAgent, appendFingerprintsInSubAgent } = ctx;
  const { fullRewriteClaimsThisTurn } = ctx;
  const writePaths = parseWriteToolPaths(toolCall.function.name, toolCall.function.arguments);
  const targetPath = writePaths[0];
  const conflictPath = writePaths.find((candidate) =>
    parentAuthoredPath(config.parentFilesModifiedThisSession, candidate)
  );
  if (
    state.type === "general" &&
    conflictPath &&
    toolCallWritesFiles(toolCall.function.name, toolCall.function.arguments)
  ) {
    return toolMessage(
      toolCall.id,
      renderBlockedRefusal({
        code: "sub_agent_parent_modified",
        body:
          `Parent already modified \`${conflictPath}\` this session. ` +
          "Do not write this path from the sub-agent. Re-read with workspace_read to see the parent's version, " +
          "then leave the file alone or report the conflict so the parent can apply any remaining change."
      })
    );
  }

  if (state.type === "general" && targetPath && toolCall.function.name === "workspace_append") {
    const fingerprint = fingerprintAppendContent(parseToolContent(toolCall.function.arguments));
    if (fingerprint && appendFingerprintsInSubAgent.get(targetPath)?.has(fingerprint)) {
      return toolMessage(
        toolCall.id,
        renderBlockedRefusal({
          code: "sub_agent_duplicate_append",
          body:
            `Duplicate workspace_append refused for \`${targetPath}\`. ` +
            "This exact append block was already saved in this sub-agent. Do not append it again. " +
            "If the file is corrupted, use workspace_create for a clean full-file repair or workspace_replace for a targeted fix."
        })
      );
    }
  }

  const previousTool = targetPath
    ? (filesModifiedInSubAgent.get(targetPath) ?? fullRewriteClaimsThisTurn.get(targetPath))
    : undefined;
  const isAppendRepairRewrite =
    previousTool === "workspace_append" && !fullRewriteClaimsThisTurn.has(targetPath ?? "");
  const rewritesFile =
    state.type === "general" && targetPath && FULL_FILE_REWRITE_TOOLS.has(toolCall.function.name);
  if (rewritesFile && previousTool && !isAppendRepairRewrite) {
    return toolMessage(
      toolCall.id,
      renderBlockedRefusal({
        code: "sub_agent_rewrite_after_edit",
        body:
          `\`${targetPath}\` was already modified in this sub-agent via ${previousTool}. ` +
          "Do not rebuild or overwrite it from scratch. Read only to verify, then append missing sections, make a targeted replace/edit, or run verification."
      })
    );
  }
  if (rewritesFile) fullRewriteClaimsThisTurn.set(targetPath, toolCall.function.name);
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
    return toolMessage(
      modelCall.id,
      `[error] ${admission.tool.name} is not declared read-only by its server; this explore sub-agent is read-only. Report what should change instead.`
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
  let toolCall = admission?.call ?? modelCall;
  if (config.preToolUseHook) {
    const hook = await config.preToolUseHook(toolCall);
    if (hook.blocked) {
      return toolMessage(
        modelCall.id,
        renderBlockedRefusal({
          code: "pre_tool_use_hook",
          body: preToolUseBlockBody(toolCall.function.name, hook.blocked)
        })
      );
    }
    toolCall = hook.call;
  }

  if (
    state.type === "explore" &&
    !exploreCallReadOnly(toolCall.function.name, toolCall.function.arguments)
  ) {
    return toolMessage(
      toolCall.id,
      `[error] ${toolCall.function.name} is not declared read-only; this explore sub-agent is read-only. Report what should change instead.`
    );
  }

  const fromBrief = await answerFromEmbeddedContext(toolCall, ctx);
  if (fromBrief) return fromBrief;
  const refusedWrite = refuseConflictingWrite(toolCall, ctx);
  if (refusedWrite) return refusedWrite;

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
    return toolMessage(toolCall.id, guard.message);
  }

  return runThroughAirlock(tool, toolCall, ctx);
}

/**
 * What the model reads of one finished call: the airlock rendering, the ledger
 * and provenance bookkeeping, the sanitized text and the bounded result.
 */
function renderSubAgentResult(
  toolCall: ProviderToolCall,
  output: string,
  prepared: ReturnType<typeof planToolCallAirlock>["prepared"],
  finalizeOptions: ReturnType<typeof planToolCallAirlock>["finalizeOptions"],
  config: SubAgentConfig
): string {
  const airlocked = prepared
    ? finalizeToolCallThroughAirlock(prepared, output, finalizeOptions)
    : undefined;
  const rawResult = airlocked?.rawContent ?? output;
  const provenanceContext = config.parentBrief?.provenance;
  const provenanceClass = classifyRunResult(
    toolCall,
    rawResult,
    provenanceContext?.ledger,
    config.cwd
  );
  // Same hardening as the parent loop: no forged control markers in any
  // output, no invisible characters in untrusted output.
  const result = sanitizeToolResultText(
    airlocked ? extractUiDiff(airlocked.modelContent).clean : output,
    rawResult,
    { stripHidden: provenanceClass === "untrusted_origin", defang: true }
  );
  if (provenanceContext) {
    for (const write of extractDirectTextWrites(toolCall)) {
      provenanceContext.ledger.noteWrite(write.path, write.content);
    }
    // As in the parent loop: the text the model reads, not the raw output behind it.
    if (provenanceClass === "untrusted_origin") {
      noteUntrustedEmbeddings(provenanceEmbeddingProvider(), provenanceContext.ledger, [result]);
    }
  }
  // Keep sub-agent tool results bounded without hiding tail errors from
  // build/test logs. The shared compactor also normalizes empty outputs.
  return compactToolResultForHistory(toolCall.function.name, result, {
    toolArgs: toolCall.function.arguments,
    ...(config.cwd ? { workspaceRoot: config.cwd } : {}),
    ...(config.maxPromptTokens ? { contextBudgetTokens: config.maxPromptTokens } : {})
  });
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
    return { role: "tool" as const, tool_call_id: toolCall.id, content: result.modelContent };
  }
  const executedCall = prepared?.toolCall ?? toolCall;
  const execute = tool.execute.bind(tool);
  // The shared parent chain includes permission middleware and lifecycle hooks.
  const probe: HandlerRefusalProbe = { refused: false };
  const runner = composeMiddlewares(config.toolMiddlewares ?? [], async (call) =>
    runWithHandlerRefusalProbe(probe, () => execute(call.function.arguments))
  );

  try {
    // A script the agent runs makes its calls through the agent's own chain.
    const nested = bindNestedToolCalls(
      config.toolMiddlewares ?? [],
      config.parentBrief?.provenance?.ledger,
      config.cwd
    );
    const output = extractUiDiff(
      await runWithNestedToolCalls(nested, () => runner(executedCall))
    ).clean;
    const truncated = renderSubAgentResult(toolCall, output, prepared, finalizeOptions, config);
    const message = { role: "tool" as const, tool_call_id: toolCall.id, content: truncated };
    return probe.programResult && !probe.refused ? markProgramResult(message) : message;
  } catch (error) {
    return {
      role: "tool" as const,
      tool_call_id: toolCall.id,
      content: `<error>Tool ${toolCall.function.name} failed: ${unknownErrorMessage(error, "unknown")}</error>`
    };
  }
}
