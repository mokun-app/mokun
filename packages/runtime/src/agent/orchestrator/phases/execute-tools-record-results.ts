/**
 * execute-tools sub-phase: turns raw tool-execution results into the
 * history-recorded, model-facing form — dynamic browser-collection
 * follow-up for `web_collect`, policy-steer-note suffixing, history
 * compaction, the "tool not in registry" refresh-and-retry check, the
 * tool-result history messages, inline-widget tracking, and workspace
 * vision injection. See `runExecuteToolsPhase` for the overall phase spine.
 */

import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { graphemeCutIndex } from "../../../utils/text-segmentation.js";
import { stripToolVisionMarker } from "../../../tools/tool-result-vision.js";
import {
  compactToolResultForHistory,
  isSearchClassTool,
  resolveToolResultHistoryCharLimit,
  SearchClassTurnBudget
} from "../../../tools/tool-result-budget.js";
import { injectWorkspaceVisionFromToolResults } from "../../../tools/workspace/workspace-vision-inject.js";
import { runDynamicBrowserCollection } from "../dynamic-browser-collection.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { resolveServingModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import {
  getCharsPerToken,
  getTokenEstimateCalibration
} from "../../../models/token-calibration.js";
import { toolResultRoomTokens } from "../provider-payload-policy.js";
import { resolvePostCompactionGrowthThreshold } from "../prompt-compaction-policy.js";
import { servingIdentityOf } from "../../../models/serving-model-registry.js";
import { resolveEffectiveVisionSupport } from "../../../models/vision-serving-capability.js";
import { extractDirectTextWrites } from "../../provenance/direct-write-content.js";
import { sanitizeToolResultText } from "../../provenance/hidden-text-sanitizer.js";
import { noteUntrustedEmbeddings } from "../../provenance/semantic-provenance.js";
import { provenanceEmbeddingProvider } from "../../provenance/provenance-embedding-provider.js";
import type { ToolResultProvenance } from "../../provenance/types.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import { isPassingGreenProgressCheck } from "../../evidence/verification-evidence.js";
import { demandsWorkspaceWrite } from "../../policy/recovery/recovery-mode.js";
import { isWebFetchCollectionCall } from "../web-collection-policy.js";
import { retryAfterRecovery } from "./complete-turn.js";
import type { RetryTurn } from "./complete-turn.js";
import type { UnrunReason } from "../tool-executor.js";
import { rollbackTurnForRecovery } from "../turn-budget-rollback.js";
import type { CollectTargets } from "../../../utils/tool-call-context.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

export type RawExecutedToolResultRow = {
  id: string;
  name: string;
  content: string;
  modelContent: string;
  structuredEvidence?: { failingTests?: string[] };
  /** The harness wrote this result instead of the tool: its own refusals stay readable. */
  harnessRefusal?: true;
  /** The executor answered without running the call (see `ExecutedToolResult.unrun` in tool-executor). */
  unrun?: UnrunReason;
  /** A program's own report: the tool ran. */
  programResult?: true;
  programFailed?: true;
  /** What a collection call resolved on the write plane; the browser-rendered follow-up writes exactly these. */
  collectTargets?: CollectTargets;
  /** The workspace files the call really opened (see `ExecutedToolResult.openedFiles` in tool-executor). */
  openedFiles?: string[];
};

type ExecutedToolResultRow = RawExecutedToolResultRow & {
  provenance: ToolResultProvenance;
};

export interface CompactedToolResultRow extends ExecutedToolResultRow {
  compactedContent: string;
}

export interface RecordToolResultsResult {
  /** Set when the caller must return this outcome immediately. */
  outcome: TurnOutcome | null;
  results: ExecutedToolResultRow[];
  compactedResults: CompactedToolResultRow[];
  /**
   * A tool in this batch was missing from the registry and the surface was
   * refreshed — retry the turn, but only AFTER the post-effects of the calls
   * that DID run.
   *
   * Retrying before the history write and `runPostToolBatchEffects` would drop
   * everything the batch already did to disk (a successful `workspace_create`,
   * for instance) from the bookkeeping — `filesModifiedThisSession`, the write
   * ledger, churn detection — and the history sanitizer would drop the orphaned
   * assistant message. The model would write the file again and
   * `applyCreateExistingGuard` would block the retry.
   */
  retryAfterEffects?: RetryTurn;
}

/**
 * Append POLICY STEER notes to a tool result. After a passing integration /
 * asset / smoke check, drop notes that still demand a workspace write.
 */
export function applyPolicySteerSuffix(
  content: string,
  notes: readonly string[] | undefined,
  toolName: string
): string {
  const kept = filterGreenCheckWriteSteerNotes(toolName, content, notes);
  const unique = [...new Set(kept)];
  if (unique.length === 0) return content;
  return `${content}\n\n[POLICY STEER]\n${unique.join("\n")}`;
}

export function filterGreenCheckWriteSteerNotes(
  toolName: string,
  content: string,
  notes: readonly string[] | undefined
): string[] {
  if (!notes?.length) return [];
  if (!isPassingGreenProgressCheck(toolName, content)) return [...notes];
  return notes.filter((note) => !demandsWorkspaceWrite(note));
}

export type RecordToolResultsHost = ToolSurfaceStateHost<"activeToolSnapshot"> &
  Pick<
    OrchestratorHost,
    | "eventEmitter"
    | "gateway"
    | "gatewayForRole"
    | "history"
    | "id"
    | "maybeRefreshToolsForContext"
    | "middlewares"
    | "modelProfileCache"
    | "registry"
    | "resolveAttachments"
    | "untrustedContentLedger"
    | "workspaceRoot"
  >;

/**
 * Classify each result's provenance on the ledger (stripping hidden text from
 * untrusted output, defanging control markers in every output) and remember the
 * untrusted chunks semantically. Steer suffixes are appended after this.
 */
export function annotateResultProvenance(
  {
    untrustedContentLedger: ledger,
    workspaceRoot
  }: Pick<RecordToolResultsHost, "untrustedContentLedger" | "workspaceRoot">,
  regularCalls: readonly ProviderToolCall[],
  rawResults: readonly RawExecutedToolResultRow[]
): ExecutedToolResultRow[] {
  const results: ExecutedToolResultRow[] = rawResults.map((result) => {
    const toolCall = regularCalls.find((call) => call.id === result.id);
    const provenance = ledger.noteToolResultFlow(
      result.name,
      toolCall?.function.arguments ?? "{}",
      result.content,
      workspaceRoot
    );
    // Output of any origin reaches the model without control markers it could
    // mistake for the app; untrusted output also without characters its reader
    // cannot see (tag smuggling, bidi overrides, zero-width payloads).
    const modelContent = sanitizeToolResultText(result.modelContent, result.content, {
      stripHidden: provenance.provenanceClass === "untrusted_origin",
      defang: result.harnessRefusal !== true
    });
    return {
      ...result,
      ...(modelContent === result.modelContent ? {} : { modelContent }),
      provenance
    };
  });

  // The semantic companion to the shingle ledger: remember the untrusted chunks
  // so a later paraphrase/translation of an instruction in them is caught even
  // without shingle overlap. Started here, settled by the guard that reads it.
  // Only the text the model reads can be mirrored into an action; the raw
  // output behind it (a whole page beside its excerpt) costs embedding time
  // in proportion to its size and adds nothing the model saw.
  noteUntrustedEmbeddings(
    provenanceEmbeddingProvider(),
    ledger,
    results
      .filter((result) => result.provenance.provenanceClass === "untrusted_origin")
      .map((result) => result.modelContent)
  );
  return results;
}

/** Replaces a browser-collection result with its dynamically collected content. */
async function followUpDynamicCollection(
  host: Pick<RecordToolResultsHost, "eventEmitter" | "id" | "middlewares" | "registry"> &
    ToolSurfaceStateHost<"activeToolSnapshot">,
  regularCalls: readonly ProviderToolCall[],
  resultsInput: readonly RawExecutedToolResultRow[],
  abortSignal: AbortSignal
): Promise<RawExecutedToolResultRow[]> {
  return Promise.all(
    resultsInput.map(async (result) => {
      const sourceCall = regularCalls.find((call) => call.id === result.id);
      const isCollectionResult =
        result.name === "web_collect" ||
        (result.name === "web_fetch" && sourceCall && isWebFetchCollectionCall(sourceCall));
      if (!isCollectionResult) return result;
      try {
        const dynamicContent = await runDynamicBrowserCollection({
          webCollectResult: result.content,
          orchestratorId: host.id,
          registry: host.registry,
          middlewares: host.middlewares,
          activeToolSnapshot: host.toolSurface.activeToolSnapshot,
          eventEmitter: host.eventEmitter,
          targets: result.collectTargets,
          abortSignal
        });
        return dynamicContent
          ? { ...result, content: dynamicContent, modelContent: dynamicContent }
          : result;
      } catch (error) {
        const message = unknownErrorMessage(error);
        return {
          ...result,
          content:
            result.content +
            `\n\n[dynamic browser collection failed: ${message.slice(0, graphemeCutIndex(message, 500))}]`
        };
      }
    })
  );
}

/** Appends the guards' steer notes to each result they target. */
function applySteerNotesToResults(
  results: readonly ExecutedToolResultRow[],
  guardSteerNotes: ReadonlyMap<string, string[]>
): ExecutedToolResultRow[] {
  return results.map((result) => {
    const notes = guardSteerNotes.get(result.id);
    const withSteer = applyPolicySteerSuffix(result.content, notes, result.name);
    if (withSteer === result.content) return result;
    const modelContent = applyPolicySteerSuffix(result.modelContent, notes, result.name);
    return {
      ...result,
      content: withSteer,
      modelContent
    };
  });
}

/**
 * Characters each result of this batch may add to the next request: the prompt
 * budget's room after the request this turn sent and its reply
 * (`toolResultRoomTokens`), never below one compaction epoch's growth allowance:
 * compaction can free older history, so a result is shrunk only past what it
 * could. Undefined while the turn has no measured request.
 */
function toolResultRoomChars(tctx: TurnContext, resultCount: number): number | undefined {
  const { contextBudget, selectedModel } = tctx;
  if (contextBudget <= 0 || tctx.calibrationEstimatedTokens <= 0) return undefined;
  const tokens = toolResultRoomTokens({
    promptBudgetTokens: contextBudget,
    promptTokens: Math.round(
      tctx.calibrationEstimatedTokens * getTokenEstimateCalibration(selectedModel)
    ),
    completionTokens: tctx.lastProviderUsage?.completionTokens ?? 0,
    resultCount,
    modelId: selectedModel
  });
  const allowance = Math.floor(resolvePostCompactionGrowthThreshold(contextBudget) / resultCount);
  return Math.floor(Math.max(tokens, allowance) * getCharsPerToken(selectedModel));
}

/** The history-bound form of each result; search-class tools share one per-turn budget. */
function compactResultsForHistory(
  workspaceRoot: string,
  contextBudget: number,
  roomChars: number | undefined,
  regularCalls: readonly ProviderToolCall[],
  results: readonly ExecutedToolResultRow[]
): CompactedToolResultRow[] {
  // Per-turn cumulative budget for search-class tools: multiple web_search /
  // recall_memories calls in one turn share a combined char budget so they
  // cannot flood the context together (measured: 2×17k tok in one turn).
  const searchBudget = new SearchClassTurnBudget({ contextBudgetTokens: contextBudget });
  return results.map((res) => {
    // The model reads the airlock's rendered outcome; raw
    // `content` stays authoritative for post-effects and parsing.
    const historyContent = stripToolVisionMarker(res.modelContent ?? res.content);
    // Budgets classify a frontdoor call by the handler it delegates to.
    const toolArgs = regularCalls.find((call) => call.id === res.id)?.function.arguments ?? "{}";
    let compactedContent: string;
    if (isSearchClassTool(res.name, toolArgs)) {
      const categoryLimit = resolveToolResultHistoryCharLimit(res.name, {
        contextBudgetTokens: contextBudget,
        ...(roomChars === undefined ? {} : { roomChars }),
        toolArgs
      });
      const effectiveLimit = searchBudget.claimBudget(res.name, categoryLimit, toolArgs);
      compactedContent = compactToolResultForHistory(res.name, historyContent, {
        workspaceRoot,
        contextBudgetTokens: contextBudget,
        overrideCharLimit: effectiveLimit
      });
      searchBudget.recordUsed(res.name, compactedContent.length, toolArgs);
    } else {
      compactedContent = compactToolResultForHistory(res.name, historyContent, {
        workspaceRoot,
        contextBudgetTokens: contextBudget,
        ...(roomChars === undefined ? {} : { roomChars }),
        toolArgs
      });
    }
    return {
      ...res,
      content: historyContent,
      compactedContent
    };
  });
}

/** A tool missing from the registry or snapshot: refresh the surface and arm the deferred retry. */
export async function refreshSurfaceOnMissingTool(
  host: Pick<RecordToolResultsHost, "maybeRefreshToolsForContext">,
  loopCtx: TurnContext["loopCtx"],
  compactedResults: readonly CompactedToolResultRow[]
): Promise<RetryTurn | undefined> {
  let retryAfterEffects: RetryTurn | undefined;
  const missing = compactedResults.filter((result) => result.unrun === "unavailable");
  if (missing.length > 0) {
    const toolNames = missing.map((result) => result.name).join(", ");
    const refreshRecovery = await host.maybeRefreshToolsForContext("tool_failure", toolNames);
    if (refreshRecovery) {
      retryAfterEffects = retryAfterRecovery(refreshRecovery);
      rollbackTurnForRecovery(loopCtx, retryAfterEffects);
    }
  }
  return retryAfterEffects;
}

/** Tool-result images go to the turn's own model; one that cannot see pixels keeps the text. */
async function injectToolResultVision(
  host: Pick<
    RecordToolResultsHost,
    "gateway" | "gatewayForRole" | "history" | "modelProfileCache" | "resolveAttachments"
  >,
  tctx: TurnContext,
  results: readonly ExecutedToolResultRow[]
): Promise<void> {
  const turnGateway = host.gatewayForRole?.(tctx.role) ?? host.gateway;
  const turnServingIdentity = servingIdentityOf(turnGateway, tctx.selectedModel);
  const turnProfile =
    host.modelProfileCache.get(tctx.selectedModel) ??
    resolveServingModelRuntimeProfile(tctx.selectedModel, turnServingIdentity);
  await injectWorkspaceVisionFromToolResults(
    results.map((res) => ({
      id: res.id,
      name: res.name,
      content: res.content
    })),
    {
      history: host.history,
      supportsVision: resolveEffectiveVisionSupport(
        tctx.selectedModel,
        turnProfile.supportsVision,
        turnServingIdentity
      ),
      ...(host.resolveAttachments ? { resolveAttachments: host.resolveAttachments } : {})
    }
  );
}

/**
 * Post-processes tool results (dynamic browser collection, steer-note
 * suffixing), compacts them for history, checks for a stale tool registry
 * (retrying the turn when a tool wasn't found), records the tool-result
 * history messages, tracks inline-widget renders, and injects workspace
 * vision attachments discovered in the results.
 */
export async function recordToolResults(
  host: RecordToolResultsHost,
  tctx: TurnContext,
  regularCalls: ProviderToolCall[],
  resultsInput: RawExecutedToolResultRow[],
  guardSteerNotes: Map<string, string[]>
): Promise<RecordToolResultsResult> {
  const { loopCtx, contextBudget } = tctx;

  const rawResults = await followUpDynamicCollection(
    host,
    regularCalls,
    resultsInput,
    tctx.abortSignal
  );
  const results = applySteerNotesToResults(
    annotateResultProvenance(host, regularCalls, rawResults),
    guardSteerNotes
  );
  const compactedResults = compactResultsForHistory(
    host.workspaceRoot,
    contextBudget,
    toolResultRoomChars(tctx, results.length),
    regularCalls,
    results
  );

  // History FIRST — unconditionally. Every call in this batch gets its `tool`
  // answer, including the ones that failed with "not found in registry": that is
  // what keeps the assistant `tool_calls` message from being dropped as an
  // orphan, and what makes the successful siblings survive a refresh retry.
  for (const res of compactedResults) {
    host.history.addMessage({
      role: "tool",
      tool_call_id: res.id,
      content: res.compactedContent
    });
  }

  const retryAfterEffects = await refreshSurfaceOnMissingTool(host, loopCtx, compactedResults);
  for (const toolCall of regularCalls) {
    for (const write of extractDirectTextWrites(toolCall)) {
      host.untrustedContentLedger.noteWrite(write.path, write.content);
    }
  }

  await injectToolResultVision(host, tctx, results);
  return {
    outcome: null,
    results,
    compactedResults,
    ...(retryAfterEffects ? { retryAfterEffects } : {})
  };
}
