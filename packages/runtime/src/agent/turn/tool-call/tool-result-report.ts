import type { DualChannelSource } from "../../airlock/dual-channel.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import type { StepDetail } from "../../../contracts/step-detail-types.js";
import type { McpAppChannel } from "../../../contracts/mcp-app-meta.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { isBrowserVerificationInfrastructureFailure } from "../../evidence/browser-verify-infrastructure-failure.js";
import { ToolRegistry } from "../../tool-registry.js";
import { type ToolRequestSnapshot } from "./tool-snapshot.js";
import {
  finalizeToolCallThroughAirlock,
  planToolCallAirlock,
  refuseThroughAirlock,
  type AirlockExecutionOptions,
  type AirlockFinalizeOptions
} from "../../airlock/tool-airlock.js";
import { presentToolOutcome } from "../../airlock/compatibility-shim.js";
import { appendModelAttachments, splitDualChannelTrailer } from "../../airlock/dual-channel.js";
import { deriveDefaultDualChannel } from "../../airlock/default-dual-channel.js";
import type {
  AirlockExecutionResult,
  AirlockMode,
  PreparedAirlockCall,
  ToolOutcomePresentation
} from "../../airlock/types.js";
import { extractUiDiff, UI_DIFF_SENTINEL } from "../../../tools/workspace-write/diff-preview.js";
import { isToolResultFailure } from "../../../tools/tool-result/tool-result-outcome.js";
import { parseToolArgumentsStrict } from "../../dialect/tool-arg-normalize.js";
import { type ToolProgressUpdate } from "../../../display-catalog/tool-progress.js";
import { type CollectTargets } from "../../../utils/tool-call-context.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";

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
   * A preview answered in the tool's place (`reportSimulatedResult`): the call
   * counts as a success and changed nothing on disk.
   */
  simulated?: true;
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

export type ToolExecutionHooks = {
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
      /** See `ExecutedToolResult.simulated`. */
      simulated?: true;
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
export function answerAirlockRejection(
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
export function presentThroughAirlock(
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
export function presentWithoutAirlock(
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
export function answerWithoutRunning(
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
export function reportExecutedTool(
  toolCall: ProviderToolCall,
  presented: PresentedToolOutput,
  uiDiff: string | undefined,
  hooks: ToolExecutionHooks | undefined,
  facts: {
    harnessRefusal: boolean;
    simulated: boolean;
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
    ...(detail ? { detail } : {}),
    ...(facts.simulated ? { simulated: true as const } : {})
  });
  return {
    content: contentForUi,
    modelContent,
    ...(facts.harnessRefusal ? { harnessRefusal: true as const } : {}),
    ...(facts.simulated ? { simulated: true as const } : {}),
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
export function reportToolFailure(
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
export function planThroughAirlock(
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
      noteSuppressedError("tool-result-report.isToolError", error, "probe");
    }
  }
  return isToolResultFailure(output, toolName);
}
