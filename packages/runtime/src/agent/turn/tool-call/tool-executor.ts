import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { isProvablyReadOnlyShellCommand } from "../../../tools/shell/shell-read-only.js";
import {
  toolCallParallelSafe,
  type ReadOnlyCallContext
} from "../../../tools/tool-effects-read-only.js";
import { resolveEffectiveShellToolName } from "../../../tools/shell/shell-task-actions.js";
import { ToolRegistry } from "../../tool-registry.js";
import { composeMiddlewares, type ToolMiddleware } from "../../tool-middleware.js";
import { runWithToolBatch } from "../../permission/permission-batch-ask.js";
import { isToolInSnapshot, type ToolRequestSnapshot } from "./tool-snapshot.js";
import { type AirlockExecutionOptions } from "../../airlock/tool-airlock.js";
import type { AirlockMode } from "../../airlock/types.js";
import { extractUiDiff } from "../../../tools/workspace-write/diff-preview.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import { runWithToolProgress } from "../../../display-catalog/tool-progress.js";
import {
  runWithHandlerRefusalProbe,
  type CollectTargets,
  runWithToolCallSignal,
  type HandlerRefusalProbe
} from "../../../utils/tool-call-context.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { classifyCallOutcome } from "./call-outcome.js";
import {
  type ExecutedToolResult,
  type ToolExecutionHooks,
  type UnrunReason,
  answerAirlockRejection,
  answerWithoutRunning,
  planThroughAirlock,
  presentThroughAirlock,
  presentWithoutAirlock,
  reportExecutedTool,
  reportToolFailure
} from "./tool-result-report.js";

const CANCELLED_TOOL_RESULT = JSON.stringify({
  success: false,
  error: "cancelled by user",
  code: "aborted"
});

/**
 * Resolve when `run` settles OR when `signal` aborts — whichever first.
 * Does not cancel underlying work that ignores AbortSignal; cancel() still
 * owns process-group kill for shells and MCP shutdown via cancelSideEffects.
 */
export function runToolWithOptionalAbort(
  signal: AbortSignal | undefined,
  run: () => Promise<string>,
  probe?: HandlerRefusalProbe
): Promise<string> {
  return settleUnlessAborted(signal, run, () => probe?.doneOutput?.() ?? CANCELLED_TOOL_RESULT);
}

/**
 * The same leave-on-abort wait for any await of a run that takes no signal of
 * its own (a user hook, a headless crawl): a stopped run must not stay active
 * until that work ends.
 */
export function settleUnlessAborted<T>(
  signal: AbortSignal | undefined,
  run: () => Promise<T>,
  whenAborted: () => T
): Promise<T> {
  if (!signal) return run();
  if (signal.aborted) return Promise.resolve(whenAborted());
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      resolve(whenAborted());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    run().then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(
          error instanceof Error ? error : new Error(unknownErrorMessage(error), { cause: error })
        );
      }
    );
  });
}

/** Presents what a call that ran returned, and reports it with what the handler declared. */
function reportToolOutput(
  toolCall: ProviderToolCall,
  executedToolCall: ProviderToolCall,
  run: {
    output: string;
    prepared: ReturnType<typeof planThroughAirlock>["prepared"];
    finalizeOptions: ReturnType<typeof planThroughAirlock>["finalizeOptions"];
    hooks: ToolExecutionHooks | undefined;
    handlerRan: boolean;
    probe: HandlerRefusalProbe;
    signal: AbortSignal | undefined;
  }
): ExecutedToolResult {
  const { output, prepared, finalizeOptions, hooks, handlerRan, probe, signal } = run;
  const { clean: outputClean, uiDiff } = extractUiDiff(output);
  const outcome = classifyCallOutcome(handlerRan, probe);
  const harnessAuthored = outcome !== "ran";
  const presented = prepared
    ? presentThroughAirlock(
        prepared,
        executedToolCall,
        outputClean,
        finalizeOptions,
        hooks,
        harnessAuthored
      )
    : presentWithoutAirlock(executedToolCall, outputClean);
  return reportExecutedTool(toolCall, presented, uiDiff, hooks, {
    harnessRefusal: outcome === "refused",
    simulated: outcome === "previewed",
    unrun: signal?.aborted && output === CANCELLED_TOOL_RESULT ? "cancelled" : undefined,
    programResult: probe.programResult === true && !harnessAuthored,
    programFailed: probe.programResult === true && probe.programFailed === true && !harnessAuthored,
    collectTargets: harnessAuthored ? undefined : probe.collectTargets,
    openedFiles: harnessAuthored ? undefined : probe.openedFiles
  });
}

function runAbortably(
  toolCall: ProviderToolCall,
  run: () => Promise<string>,
  hooks: ToolExecutionHooks | undefined,
  signal: AbortSignal | undefined,
  probe: HandlerRefusalProbe
): Promise<string> {
  // Race the tool with the run abort signal. Shell process groups are already
  // swept by cancel(); this returns a cancelled result to the model without
  // waiting on non-shell long-runners that ignore AbortSignal.
  const onProgress = hooks?.onProgress;
  return runWithToolProgress(onProgress ? (update) => onProgress(toolCall, update) : null, () =>
    runWithToolCallSignal(signal, () => runToolWithOptionalAbort(signal, run, probe))
  );
}

/**
 * Execute a single tool call with middleware wrapping.
 */
export async function executeToolWithMiddleware(
  toolCall: ProviderToolCall,
  registry: ToolRegistry,
  middlewares: ToolMiddleware[],
  hooks?: ToolExecutionHooks,
  snapshot?: ToolRequestSnapshot,
  airlock: AirlockMode | AirlockExecutionOptions = "off",
  signal?: AbortSignal
): Promise<ExecutedToolResult> {
  if (signal?.aborted) return answerWithoutRunning(toolCall, CANCELLED_TOOL_RESULT, "cancelled");
  if (!isToolInSnapshot(snapshot, toolCall.function.name)) {
    return answerWithoutRunning(
      toolCall,
      `[tool ${toolCall.function.name} not available in this request snapshot — tool set was frozen at turn start]`,
      "unavailable",
      hooks
    );
  }

  const tool = registry.get(toolCall.function.name);
  if (!tool) {
    return answerWithoutRunning(
      toolCall,
      `[tool ${toolCall.function.name} not found in registry]`,
      "unavailable",
      hooks
    );
  }

  hooks?.onStart?.(toolCall);
  const { prepared, finalizeOptions } = planThroughAirlock(toolCall, tool, snapshot, airlock);
  if (prepared?.rejectedOutcome?.status === "error") {
    return answerAirlockRejection(
      toolCall,
      prepared,
      prepared.rejectedOutcome.error,
      finalizeOptions,
      hooks
    );
  }
  const executedToolCall = prepared?.toolCall ?? toolCall;

  // A middleware that answers without reaching the handler (permission, policy,
  // preview) wrote the result itself; so did a handler that refused through `refuseAsHarness`.
  let handlerRan = false;
  const probe: HandlerRefusalProbe = { refused: false };
  const baseRunner = async (tc: ProviderToolCall): Promise<string> => {
    handlerRan = true;
    const t = registry.get(tc.function.name);
    if (!t) {
      return `[tool ${tc.function.name} not found]`;
    }
    return t.execute(tc.function.arguments);
  };

  const runner = composeMiddlewares(middlewares, baseRunner);

  try {
    // Around the whole chain: a middleware that answers in the tool's place says what kind of answer.
    const output = await runWithHandlerRefusalProbe(probe, () =>
      runAbortably(toolCall, () => runner(executedToolCall), hooks, signal, probe)
    );
    return reportToolOutput(toolCall, executedToolCall, {
      output,
      prepared,
      finalizeOptions,
      hooks,
      handlerRan,
      probe,
      signal
    });
  } catch (error) {
    return reportToolFailure(toolCall, executedToolCall, prepared, finalizeOptions, hooks, error);
  }
}

/**
 * Whether a call may run concurrently within the same assistant turn.
 * Same-turn parallel only appends results at the history tail — tool schemas
 * stay frozen, so this is KV-prefix-safe (AGENTS.md). The tool-effects plane
 * owns which builtins qualify; a bridged MCP tool qualifies only when its
 * server declared it read-only (`context.isMcpToolReadOnly`).
 */
export function canRunToolInParallel(
  toolCall: ProviderToolCall,
  context: ReadOnlyCallContext = {}
): boolean {
  const name = toolCall.function.name;
  const args = toolCall.function.arguments;
  if (toolCallParallelSafe(resolveEffectiveShellToolName(name, args), args, context)) return true;
  // shell_exec: command-aware only — never parallel by name alone (cwd races).
  if (name === "shell_exec") {
    const parsed = parseNormalizedToolArguments(args, { toolName: name });
    return isProvablyReadOnlyShellCommand(typeof parsed.command === "string" ? parsed.command : "");
  }
  return false;
}

/**
 * Execute tool calls while preserving model order for mutations and unknown
 * tools. Consecutive read-only calls are batched in parallel.
 *
 * When `signal` is aborted, remaining calls are not started. In-flight
 * parallel batch members may still finish; the next batch/item is skipped.
 */
export async function executeToolCallsWithScheduler<T>(
  toolCalls: ProviderToolCall[],
  runOne: (toolCall: ProviderToolCall) => Promise<T>,
  signal?: AbortSignal,
  context: ReadOnlyCallContext = {}
): Promise<T[]> {
  const results = new Array<T>(toolCalls.length);
  let batch: Array<{ toolCall: ProviderToolCall; index: number }> = [];

  const flushBatch = async (): Promise<void> => {
    if (batch.length === 0) return;
    if (signal?.aborted) {
      batch = [];
      return;
    }
    const completed = await Promise.all(
      batch.map(async ({ toolCall, index }) => ({
        index,
        result: await runOne(toolCall)
      }))
    );
    for (const { index, result } of completed) {
      results[index] = result;
    }
    batch = [];
  };

  if (signal?.aborted) {
    return results;
  }

  for (let index = 0; index < toolCalls.length; index++) {
    if (signal?.aborted) {
      await flushBatch();
      break;
    }
    const toolCall = toolCalls[index]!;
    if (canRunToolInParallel(toolCall, context)) {
      batch.push({ toolCall, index });
      continue;
    }

    await flushBatch();
    if (signal?.aborted) break;
    results[index] = await runOne(toolCall);
  }

  await flushBatch();
  return results;
}

/**
 * Execute multiple tool calls and return their results.
 */
export async function executeToolCalls(
  toolCalls: ProviderToolCall[],
  registry: ToolRegistry,
  middlewares: ToolMiddleware[],
  hooks?: ToolExecutionHooks,
  snapshot?: ToolRequestSnapshot,
  airlock: AirlockMode | AirlockExecutionOptions = "off",
  signal?: AbortSignal
): Promise<
  Array<{
    id: string;
    name: string;
    content: string;
    modelContent: string;
    displaySummary?: string;
    displayActions?: string[];
    structuredEvidence?: { failingTests?: string[] };
    harnessRefusal?: true;
    simulated?: true;
    unrun?: UnrunReason;
    programResult?: true;
    programFailed?: true;
    collectTargets?: CollectTargets;
    openedFiles?: string[];
  }>
> {
  return runWithToolBatch(toolCalls, () =>
    executeToolCallsWithScheduler(
      toolCalls,
      async (tc) => {
        const result = await executeToolWithMiddleware(
          tc,
          registry,
          middlewares,
          hooks,
          snapshot,
          airlock,
          signal
        );
        return {
          id: tc.id,
          name: tc.function.name,
          content: result.content,
          modelContent: result.modelContent,
          ...(result.displaySummary ? { displaySummary: result.displaySummary } : {}),
          ...(result.displayActions ? { displayActions: result.displayActions } : {}),
          ...(result.structuredEvidence ? { structuredEvidence: result.structuredEvidence } : {}),
          ...(result.harnessRefusal ? { harnessRefusal: true as const } : {}),
          ...(result.simulated ? { simulated: true as const } : {}),
          ...(result.unrun ? { unrun: result.unrun } : {}),
          ...(result.programResult ? { programResult: true as const } : {}),
          ...(result.programFailed ? { programFailed: true as const } : {}),
          ...(result.collectTargets ? { collectTargets: result.collectTargets } : {}),
          ...(result.openedFiles ? { openedFiles: result.openedFiles } : {})
        };
      },
      signal,
      { isMcpToolReadOnly: (toolName) => registry.get(toolName)?.readOnly === true }
    )
  );
}
