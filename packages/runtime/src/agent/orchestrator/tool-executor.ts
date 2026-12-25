import type { DualChannelSource } from "../airlock/dual-channel.js";
import type { DisplayPhrase, StepDetail } from "../../contracts/presentation-types.js";
import type { McpAppChannel } from "../../contracts/mcp-app-meta.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { isBrowserVerificationInfrastructureFailure } from "../../tools/browser-verify/infrastructure-failure.js";
import { isProvablyReadOnlyShellCommand } from "../../tools/shell/shell-read-only.js";
import {
  toolCallParallelSafe,
  type ReadOnlyCallContext
} from "../../tools/tool-effects-read-only.js";
import { resolveEffectiveShellToolName } from "../../tools/shell/shell-task-actions.js";
import { ToolRegistry } from "../tool-registry.js";
import { composeMiddlewares, type ToolMiddleware } from "../tool-middleware.js";
import { runWithToolBatch } from "../permission/permission-batch-ask.js";
import { isToolInSnapshot, type ToolRequestSnapshot } from "./tool-snapshot.js";
import {
  finalizeToolCallThroughAirlock,
  planToolCallAirlock,
  refuseThroughAirlock,
  type AirlockExecutionOptions,
  type AirlockFinalizeOptions,
  type PreparedAirlockCall
} from "../airlock/tool-airlock.js";
import { presentToolOutcome } from "../airlock/compatibility-shim.js";
import { appendModelAttachments, splitDualChannelTrailer } from "../airlock/dual-channel.js";
import { deriveDefaultDualChannel } from "../airlock/default-dual-channel.js";
import type {
  AirlockExecutionResult,
  AirlockMode,
  ToolOutcomePresentation
} from "../airlock/types.js";
import { extractUiDiff, UI_DIFF_SENTINEL } from "../../tools/workspace-write/diff-preview.js";
import { isToolResultFailure } from "../../tools/tool-result/tool-result-outcome.js";
import {
  parseNormalizedToolArguments,
  parseToolArgumentsStrict
} from "../../tools/tool-arg-normalize.js";
import {
  runWithToolProgress,
  type ToolProgressUpdate
} from "../../display-catalog/tool-progress.js";
import {
  runWithHandlerRefusalProbe,
  type CollectTargets,
  runWithToolCallSignal,
  type HandlerRefusalProbe
} from "../../utils/tool-call-context.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ExecutedToolResult {
  /** Raw tool output — authoritative for post-effects and machine parsing. */
  content: string;
  /**
   * What the model reads: in airlock enforce mode this carries the
   * rendered ToolOutcome (status, fidelity, normalization echo) appended to
   * the raw output. Identical to `content` in off/observe modes (after
   * dual-channel trailer strip).
   */
  modelContent: string;
  /** GUI summary when the tool attached a dual-channel trailer. */
  displaySummary?: string;
  /** Expand-only presentation actions — never model history. */
  displayActions?: string[];
  /** Harness-only evidence supplied through the dual-channel trailer. */
  structuredEvidence?: { failingTests?: string[] };
  /**
   * The harness wrote this result in place of the tool's output (airlock,
   * permission, a handler policy refusal). Set where the refusal is created;
   * the sanitizer and the budget rollbacks read it, never the text.
   */
  harnessRefusal?: true;
  /**
   * The result is the report of a program the tool ran to its own end (its
   * output and exit status). Whatever it says, the call executed: the loop's
   * failure budgets read this fact, never the text.
   */
  programResult?: true;
  /** With `programResult`: the program exited with a failure verdict (thrash accounting only). */
  programFailed?: true;
  /**
   * The executor answered without running the call: the run was cancelled, or
   * the tool is not in this request's surface. Distinct from `harnessRefusal`
   * (a refusal charges the refused-batch budget; an unavailable tool belongs to
   * the failing-batch router).
   */
  unrun?: UnrunReason;
  /** The tool (or a middleware) threw; `content` is the harness's wrapper of the error, not tool output. */
  threw?: true;
  /** A collection call's resolved write targets (see `reportCollectTargets`); never on the wire. */
  collectTargets?: CollectTargets;
  /** The workspace files the call really opened (see `reportOpenedFiles`); absent = the tool did not say. */
  openedFiles?: string[];
}

export type UnrunReason = "cancelled" | "unavailable";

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
  run: () => Promise<string>
): Promise<string> {
  return settleUnlessAborted(signal, run, () => CANCELLED_TOOL_RESULT);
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

type ToolExecutionHooks = {
  onStart?: (toolCall: ProviderToolCall) => void;
  onResult?: (
    toolCall: ProviderToolCall,
    output: string,
    modelOutput?: string,
    display?: {
      displaySummary?: string;
      displayPhrase?: DisplayPhrase;
      displayActions?: string[];
      sources?: DualChannelSource[];
      structuredEvidence?: { failingTests?: string[] };
      mcpApp?: McpAppChannel;
      detail?: StepDetail;
    }
  ) => void;
  onOutcome?: (
    toolCall: ProviderToolCall,
    outcome: ToolOutcomePresentation,
    airlock: AirlockExecutionResult
  ) => void;
  /** Live progress the running tool reports (`reportToolProgress`) — presentation only. */
  onProgress?: (toolCall: ProviderToolCall, update: ToolProgressUpdate) => void;
};

/** Output split into what the UI event and the model each get to see. */
interface PresentedToolOutput {
  contentBody: string;
  modelContent: string;
  displaySummary: string | undefined;
  displayPhrase: DisplayPhrase | undefined;
  displayActions: string[] | undefined;
  sources: DualChannelSource[] | undefined;
  structuredEvidence: { failingTests?: string[] } | undefined;
  mcpApp: McpAppChannel | undefined;
  detail: StepDetail | undefined;
}

/** The airlock refused the call before it ran: answer with its error outcome. */
function answerAirlockRejection(
  toolCall: ProviderToolCall,
  prepared: PreparedAirlockCall,
  error: { message: string; code: string },
  finalizeOptions: AirlockFinalizeOptions,
  hooks: ToolExecutionHooks | undefined
): ExecutedToolResult {
  const { output, result: rejected } = refuseThroughAirlock(prepared, error, finalizeOptions);
  hooks?.onOutcome?.(toolCall, presentToolOutcome(rejected.outcome), rejected);
  hooks?.onResult?.(toolCall, output, rejected.modelContent, {
    ...(rejected.displaySummary ? { displaySummary: rejected.displaySummary } : {}),
    ...(rejected.displayPhrase ? { displayPhrase: rejected.displayPhrase } : {}),
    ...(rejected.displayActions ? { displayActions: rejected.displayActions } : {})
  });
  return {
    content: output,
    modelContent: rejected.modelContent,
    harnessRefusal: true,
    ...(rejected.displaySummary ? { displaySummary: rejected.displaySummary } : {}),
    ...(rejected.displayActions ? { displayActions: rejected.displayActions } : {})
  };
}

/** Airlock on: finalize through it and announce the outcome. */
function presentThroughAirlock(
  prepared: PreparedAirlockCall,
  executedToolCall: ProviderToolCall,
  outputClean: string,
  finalizeOptions: AirlockFinalizeOptions,
  hooks: ToolExecutionHooks | undefined,
  notExecuted: boolean
): PresentedToolOutput {
  const airlockResult = finalizeToolCallThroughAirlock(
    prepared,
    outputClean,
    notExecuted ? { ...finalizeOptions, notExecuted } : finalizeOptions
  );
  const presented: PresentedToolOutput = {
    contentBody: airlockResult.rawContent,
    modelContent: extractUiDiff(airlockResult.modelContent).clean,
    displaySummary: airlockResult.displaySummary,
    displayPhrase: airlockResult.displayPhrase,
    displayActions: airlockResult.displayActions,
    sources: airlockResult.sources,
    structuredEvidence: airlockResult.structuredEvidence,
    mcpApp: airlockResult.mcpApp,
    detail: airlockResult.detail
  };
  hooks?.onOutcome?.(executedToolCall, presentToolOutcome(airlockResult.outcome), airlockResult);
  return presented;
}

/**
 * Airlock off — still strip dual-channel trailers and apply default GUI
 * channel enrichment so display chrome never lands in model history
 */
function presentWithoutAirlock(
  executedToolCall: ProviderToolCall,
  outputClean: string
): PresentedToolOutput {
  const split = splitDualChannelTrailer(outputClean);
  const parsedArgs = parseToolArgumentsStrict(executedToolCall.function.arguments, {
    toolName: executedToolCall.function.name
  });
  const args = parsedArgs.ok ? parsedArgs.args : undefined;
  const channel = deriveDefaultDualChannel({
    toolName: executedToolCall.function.name,
    body: split.body,
    ...(args ? { args } : {}),
    existing: split.channel
  });
  return {
    contentBody: split.body,
    modelContent: appendModelAttachments(split.body, channel.modelAttachments),
    displaySummary: channel.displaySummary,
    displayPhrase: channel.displayPhrase,
    displayActions: channel.displayActions,
    sources: channel.sources,
    structuredEvidence: channel.structuredEvidence,
    mcpApp: channel.mcpApp,
    detail: channel.detail
  };
}

/**
 * Answer a call the executor does not run. An unavailable tool is announced
 * like every other refused call; a cancelled one is not (a start event would
 * park the turn on an input request that never runs).
 */
function answerWithoutRunning(
  toolCall: ProviderToolCall,
  text: string,
  unrun: UnrunReason,
  hooks?: ToolExecutionHooks
): ExecutedToolResult {
  if (unrun === "unavailable") {
    hooks?.onStart?.(toolCall);
    hooks?.onResult?.(toolCall, text, text);
  }
  return { content: text, modelContent: text, unrun };
}

/** Emits the result event and builds the executed result. */
function reportExecutedTool(
  toolCall: ProviderToolCall,
  presented: PresentedToolOutput,
  uiDiff: string | undefined,
  hooks: ToolExecutionHooks | undefined,
  facts: {
    harnessRefusal: boolean;
    unrun?: UnrunReason | undefined;
    programResult: boolean;
    programFailed: boolean;
    collectTargets?: CollectTargets | undefined;
    openedFiles?: string[] | undefined;
  }
): ExecutedToolResult {
  const { contentBody, modelContent, displaySummary, displayPhrase, displayActions } = presented;
  const { sources } = presented;
  const { structuredEvidence, mcpApp, detail } = presented;
  const contentForUi = uiDiff ? `${contentBody}${UI_DIFF_SENTINEL}${uiDiff}` : contentBody;
  // UI event keeps the sentinel so the presentation plane can extract the diff;
  // model history only sees `modelContent` (stripped of dual-channel trailer).
  hooks?.onResult?.(toolCall, contentForUi, modelContent, {
    ...(displaySummary ? { displaySummary } : {}),
    ...(displaySummary && displayPhrase ? { displayPhrase } : {}),
    ...(displayActions ? { displayActions } : {}),
    ...(sources?.length ? { sources } : {}),
    ...(structuredEvidence ? { structuredEvidence } : {}),
    ...(mcpApp ? { mcpApp } : {}),
    ...(detail ? { detail } : {})
  });
  return {
    content: contentForUi,
    modelContent,
    ...(facts.harnessRefusal ? { harnessRefusal: true as const } : {}),
    ...(facts.unrun ? { unrun: facts.unrun } : {}),
    ...(facts.programResult ? { programResult: true as const } : {}),
    ...(facts.programFailed ? { programFailed: true as const } : {}),
    ...(facts.collectTargets ? { collectTargets: facts.collectTargets } : {}),
    ...(facts.openedFiles ? { openedFiles: facts.openedFiles } : {}),
    ...(displaySummary ? { displaySummary } : {}),
    ...(displayActions ? { displayActions } : {}),
    ...(structuredEvidence ? { structuredEvidence } : {})
  };
}

/** The tool (or a middleware) threw: report the failure through the same channels. */
function reportToolFailure(
  toolCall: ProviderToolCall,
  executedToolCall: ProviderToolCall,
  prepared: PreparedAirlockCall | undefined,
  finalizeOptions: AirlockFinalizeOptions,
  hooks: ToolExecutionHooks | undefined,
  error: unknown
): ExecutedToolResult {
  const msg = unknownErrorMessage(error, "unknown");
  const failed = `[tool ${toolCall.function.name} execution failed: ${msg}]`;
  let modelContent = failed;
  if (prepared) {
    const airlockResult = finalizeToolCallThroughAirlock(prepared, failed, finalizeOptions);
    modelContent = airlockResult.modelContent;
    hooks?.onOutcome?.(executedToolCall, presentToolOutcome(airlockResult.outcome), airlockResult);
  }
  hooks?.onResult?.(toolCall, failed, modelContent);
  return { content: failed, modelContent, threw: true };
}

/** The call's arguments run through the airlock; `prepared` is undefined when it is off. */
function planThroughAirlock(
  toolCall: ProviderToolCall,
  registryTool: NonNullable<ReturnType<ToolRegistry["get"]>>,
  snapshot: ToolRequestSnapshot | undefined,
  airlock: AirlockMode | AirlockExecutionOptions
): ReturnType<typeof planToolCallAirlock> {
  // Validate against the exact schema shown to the model this request:
  // the snapshot holds the compacted/frozen specs the provider payload used.
  const shownSpec = snapshot?.toolSpecs.find(
    (spec) => spec.function.name === toolCall.function.name
  );
  const schema = shownSpec?.function.parameters ?? registryTool.function.parameters;
  return planToolCallAirlock(toolCall, schema, airlock);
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

  // A middleware that answers without reaching the handler (permission, policy)
  // wrote the result itself; so did a handler that refused through `refuseAsHarness`.
  let handlerRan = false;
  const probe: HandlerRefusalProbe = { refused: false };
  const baseRunner = async (tc: ProviderToolCall): Promise<string> => {
    handlerRan = true;
    const t = registry.get(tc.function.name);
    if (!t) {
      return `[tool ${tc.function.name} not found]`;
    }
    return runWithHandlerRefusalProbe(probe, () => t.execute(tc.function.arguments));
  };

  const runner = composeMiddlewares(middlewares, baseRunner);

  try {
    // Race the tool with the run abort signal. Shell process groups are already
    // swept by cancel(); this returns a cancelled result to the model without
    // waiting on non-shell long-runners that ignore AbortSignal.
    const onProgress = hooks?.onProgress;
    const output = await runWithToolProgress(
      onProgress ? (update) => onProgress(toolCall, update) : null,
      () =>
        runWithToolCallSignal(signal, () =>
          runToolWithOptionalAbort(signal, () => runner(executedToolCall))
        )
    );
    const { clean: outputClean, uiDiff } = extractUiDiff(output);
    const harnessRefusal = !handlerRan || probe.refused;
    const presented = prepared
      ? presentThroughAirlock(
          prepared,
          executedToolCall,
          outputClean,
          finalizeOptions,
          hooks,
          harnessRefusal
        )
      : presentWithoutAirlock(executedToolCall, outputClean);
    return reportExecutedTool(toolCall, presented, uiDiff, hooks, {
      harnessRefusal,
      unrun: signal?.aborted && output === CANCELLED_TOOL_RESULT ? "cancelled" : undefined,
      programResult: probe.programResult === true && !harnessRefusal,
      programFailed:
        probe.programResult === true && probe.programFailed === true && !harnessRefusal,
      collectTargets: harnessRefusal ? undefined : probe.collectTargets,
      openedFiles: harnessRefusal ? undefined : probe.openedFiles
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

/**
 * Returns true if the tool result looks like an error response.
 * Infrastructure soft-skips (e.g. missing Playwright Chromium) are not errors —
 * they must not burn loop-recovery or QA budgets.
 */
export function isToolError(output: string, toolName?: string): boolean {
  const trimmed = output.trim();
  if (trimmed.startsWith("{")) {
    try {
      if (isBrowserVerificationInfrastructureFailure(trimmed)) return false;
    } catch (error) {
      // Fall through to envelope classifier.
      noteSuppressedError("tool-executor.isToolError", error, "probe");
    }
  }
  return isToolResultFailure(output, toolName);
}
