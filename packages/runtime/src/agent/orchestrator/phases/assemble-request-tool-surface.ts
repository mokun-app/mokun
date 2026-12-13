/**
 * Tool spec caching/freezing, structured tool mode, and research-only filter.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import {
  buildFrozenWireToolSpecs,
  fingerprintWireToolSpecs,
  serializeToolSpecs
} from "../../wire-tool-specs.js";
import type { WireToolSurfaceFingerprint } from "../../wire-tool-specs.js";
import type { Dialect } from "../../dialect/dialect-types.js";
import {
  applyInbandDialectToRequest,
  renderInbandToolPrompt,
  toInbandTools
} from "../../dialect/inband-render.js";
import { createToolRequestSnapshot } from "../tool-snapshot.js";
import {
  buildStructuredToolCatalogDelta,
  buildStructuredToolModeInstruction,
  FINAL_ANSWER_TOOL_SPEC
} from "../structured-tool-mode.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { DialectHost } from "../host-dialect-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

export interface AssembleToolSurfaceResult {
  toolSpecs: ProviderToolDefinition[] | undefined;
  historyMessages: ProviderMessage[];
  structuredToolModeThisTurn: boolean;
  inbandDialectThisTurn: Dialect | undefined;
  forcedToolModeThisTurn: boolean;
  forceRequiredToolChoiceThisTurn: boolean;
  researchOnlyTurn: boolean;
  schemaFingerprint: WireToolSurfaceFingerprint;
}

/**
 * The frozen wire tool specs for this run (cache → forced final-answer tool →
 * compact/intent/ASCII freeze). Idempotent within a `toolSpecsVersion`.
 */
function resolveFrozenToolSpecs(
  host: Pick<OrchestratorHost, "registry" | "responseMode"> &
    ToolSurfaceStateHost<
      "cachedToolSpecs" | "cachedToolSpecsVersion" | "cacheToolSpecs" | "toolSpecsVersion"
    >,
  tctx: TurnContext,
  modelProfile: ModelRuntimeProfile
): { toolSpecs: ProviderToolDefinition[] | undefined; forcedToolModeThisTurn: boolean } {
  // A per-turn "don't call tools" rule (research-only) belongs in the tail,
  // never the prefix tool block: stripping a warm
  // registry forces a full re-prefill on "ok"/"thanks" follow-ups.
  const allTools = host.registry.all();

  // Use cached tool specs if available and tools haven't changed.
  let toolSpecs: ProviderToolDefinition[] | undefined;
  if (allTools.length > 0) {
    if (
      host.toolSurface.toolSpecsVersion !== host.toolSurface.cachedToolSpecsVersion ||
      !host.toolSurface.cachedToolSpecs
    ) {
      host.toolSurface.cacheToolSpecs(
        allTools.map((t) => ({
          type: "function" as const,
          function: {
            name: t.name,
            ...(t.description ? { description: t.description } : {}),
            ...(t.parameters ? { parameters: t.parameters } : {})
          }
        }))
      );
    }
    toolSpecs = host.toolSurface.cachedToolSpecs;
  }

  // Whole-file edit preference/recovery steers or blocks precision-edit *calls*
  // through the existing edit-recovery guard. It must not strip definitions or
  // invalidate the frozen schema — that rewrites the front-of-prompt tool block
  // and forces a full conversation re-prefill.
  const forcedToolModeThisTurn =
    modelProfile.forcedToolMode && toolSpecs !== undefined && toolSpecs.length > 0;
  if (forcedToolModeThisTurn) {
    toolSpecs = [...toolSpecs!, FINAL_ANSWER_TOOL_SPEC];
  }
  // The freeze keeps the rendered tool schema byte-stable across turns
  // (KV/prefix-cache), but it MUST be re-derived when the tool set
  // changes mid-run (enable_mcp_server, loop-recovery
  // tool refresh — all bump toolSpecsVersion via replaceTools). Skill loads
  // touch neither the schema nor msg0: the body is a tool result.
  if (
    tctx.runFrozenToolSpecs &&
    tctx.runFrozenToolSpecsVersion !== host.toolSurface.toolSpecsVersion
  ) {
    tctx.runFrozenToolSpecs = undefined;
  }
  if (tctx.runFrozenToolSpecs) {
    toolSpecs = tctx.runFrozenToolSpecs;
  } else if (toolSpecs?.length) {
    // Same pipeline as session warmup (6-18): compact + intent + ASCII freeze.
    // Intent rides inside the freeze so `i` is byte-stable, not a per-turn add.
    tctx.runFrozenToolSpecs = buildFrozenWireToolSpecs(toolSpecs, {
      intentTracing: modelProfile.intentTracing === "on",
      chatSurface: host.responseMode === "chat"
    });
    tctx.runFrozenToolSpecsVersion = host.toolSurface.toolSpecsVersion;
    toolSpecs = tctx.runFrozenToolSpecs;
  }
  return { toolSpecs, forcedToolModeThisTurn };
}

/**
 * Structured tool mode ships the envelope contract + a usage catalog (names,
 * descriptions, argument notes) as ONE append-only history notice — the KV rule
 * for large derived blocks (a run control would be dropped by the 2 kB tail
 * clamp every turn, and a request-only message is absent from the next turn's
 * prefix). Call before the request messages are built so this request
 * already serves it. When tools JOIN the offered set only those are appended
 * (delta); a removal needs nothing (the wire does not offer the tool).
 * Compaction resets the latch (`decayDialectLatchAfterCompaction`) and the
 * full notice is committed again.
 */
export function commitStructuredToolModeCatalog(
  host: Pick<OrchestratorHost, "history" | "registry" | "responseMode"> &
    ToolSurfaceStateHost<
      "cachedToolSpecs" | "cachedToolSpecsVersion" | "cacheToolSpecs" | "toolSpecsVersion"
    > &
    DialectHost<
      | "structuredToolFallbackActive"
      | "structuredToolModeInstructionInjected"
      | "structuredToolModeInstructionKey"
      | "commitInstruction"
    >,
  tctx: TurnContext,
  modelProfile: ModelRuntimeProfile
): boolean {
  if (!host.dialect.structuredToolFallbackActive) return false;
  const { toolSpecs } = resolveFrozenToolSpecs(host, tctx, modelProfile);
  if (!toolSpecs?.length) return false;
  const names = toolSpecs.map((spec) => spec.function.name);
  const instructionKey = names.join("\u0000");
  if (
    host.dialect.structuredToolModeInstructionInjected &&
    host.dialect.structuredToolModeInstructionKey === instructionKey
  ) {
    return false;
  }
  const committed = host.dialect.structuredToolModeInstructionInjected
    ? new Set(host.dialect.structuredToolModeInstructionKey.split("\u0000").filter(Boolean))
    : null;
  const added = committed ? toolSpecs.filter((spec) => !committed.has(spec.function.name)) : [];
  if (!committed) {
    host.history.addSystemNoticeOnce(buildStructuredToolModeInstruction(toolSpecs, "proactive"));
  } else if (added.length > 0) {
    host.history.addSystemNoticeOnce(buildStructuredToolCatalogDelta(added));
  }
  // Everything ever catalogued this epoch, so a tool that leaves and returns
  // is not appended twice.
  host.dialect.commitInstruction([...new Set([...(committed ?? []), ...names])].join("\u0000"));
  return !committed || added.length > 0;
}

type ToolSurfaceAssemblyHost = Pick<
  OrchestratorHost,
  "acc" | "id" | "promptStability" | "registry" | "responseMode" | "systemPrompt" | "traceRecorder"
> &
  SubmitInputHost<"traceSubmitId"> &
  ToolSurfaceStateHost<
    | "cachedToolSpecs"
    | "cachedToolSpecsVersion"
    | "cacheToolSpecs"
    | "constitutionGeneration"
    | "setActiveToolSnapshot"
    | "toolSpecsVersion"
  > &
  DialectHost<"inbandDialectActive" | "structuredToolFallbackActive">;

/**
 * Native tool calling is the default for every profile — modern local serving
 * stacks (llama.cpp --jinja, vLLM/SGLang xgrammar, LM Studio) grammar-constrain
 * native tool arguments server-side, which enforces the real per-tool schema.
 * The in-band dialect is the first rung of the escalation ladder in
 * `stream-turn-gates.ts` (in-distribution text, still the model's own syntax).
 * Structured mode, the last rung, is not a transport: it is a layer over the
 * one the run already has. The tool block (wire `tools`, or the in-band
 * catalog) and the history encoding stay byte-identical; only the appended
 * instruction notice and the grammar on the response change, so the escalation
 * request extends the previous one.
 *
 * The dialect is reached only through the ladder — never from a model-name
 * guess: an unrecognized model's native tool calling may work perfectly.
 * Switching transports needs observed evidence, not an unmatched pattern.
 */
function selectToolTransport(
  host: Pick<ToolSurfaceAssemblyHost, "acc" | "dialect">,
  historyMessages: ProviderMessage[],
  frozenToolSpecs: ProviderToolDefinition[] | undefined
): {
  toolSpecs: ProviderToolDefinition[] | undefined;
  historyMessages: ProviderMessage[];
  inbandDialectThisTurn: Dialect | undefined;
  inbandCatalog: string;
} {
  const inbandDialectThisTurn = host.dialect.inbandDialectActive;
  if (!inbandDialectThisTurn || !frozenToolSpecs?.length) {
    return {
      toolSpecs: frozenToolSpecs,
      historyMessages,
      inbandDialectThisTurn,
      inbandCatalog: ""
    };
  }
  // The provider gets no `tools` at all: the catalog is rendered into the
  // prompt in the syntax the model was trained on, and the history is
  // re-encoded so prior calls and results speak the same language. A model
  // shown native `tool_calls` objects while being asked for `<tool_call>`
  // text sees two contradictory formats and copies whichever came last.
  const inbandTools = toInbandTools(frozenToolSpecs);
  host.acc.inbandTools = inbandTools;
  return {
    toolSpecs: undefined,
    historyMessages: applyInbandDialectToRequest(
      historyMessages,
      inbandDialectThisTurn,
      inbandTools
    ),
    inbandDialectThisTurn,
    inbandCatalog: renderInbandToolPrompt(inbandTools, inbandDialectThisTurn)
  };
}

/**
 * Constitution, project layer, and tool schemas must stay byte-stable within a
 * submit (a toolSpecsVersion bump is a sanctioned re-freeze). Memory is NOT
 * observed here — it is committed append-only into history once per submit
 * (`memory-history-commit.ts`), so its cross-submit churn is new history, not
 * prefix drift. In dialect mode the catalog *is* the tool layer, so it is what
 * gets observed — otherwise the layer would read as empty and drift would go
 * unnoticed exactly where the prompt got bigger.
 */
function observePromptLayerDrift(
  host: Pick<ToolSurfaceAssemblyHost, "id" | "promptStability" | "systemPrompt" | "traceRecorder"> &
    SubmitInputHost<"traceSubmitId"> &
    ToolSurfaceStateHost<"constitutionGeneration" | "toolSpecsVersion">,
  projectLayerText: string | undefined,
  inbandCatalog: string,
  toolSpecs: ProviderToolDefinition[] | undefined
): void {
  for (const drift of [
    host.promptStability.observe(
      "constitution",
      host.systemPrompt,
      host.toolSurface.constitutionGeneration
    ),
    host.promptStability.observe("project", projectLayerText ?? ""),
    host.promptStability.observe(
      "tool_schemas",
      inbandCatalog || serializeToolSpecs(toolSpecs ?? []),
      host.toolSurface.toolSpecsVersion
    )
  ]) {
    if (!drift) continue;
    host.traceRecorder?.record({
      type: "state_transition",
      submitId: host.submitInput.traceSubmitId,
      agentId: host.id,
      from: "assembling",
      to: "assembling",
      valid: false,
      reason: `prompt_layer_drift:${drift.layer}:${drift.previousHash}->${drift.currentHash}`
    });
  }
}

/** Fingerprints the wire schema and traces a hash that moved mid-run. */
function fingerprintToolSchema(
  host: Pick<ToolSurfaceAssemblyHost, "id" | "traceRecorder"> &
    SubmitInputHost<"traceSubmitId"> &
    ToolSurfaceStateHost<"toolSpecsVersion">,
  tctx: TurnContext,
  toolSpecs: ProviderToolDefinition[] | undefined
): WireToolSurfaceFingerprint {
  const schemaFingerprint = fingerprintWireToolSpecs(toolSpecs);
  const previousHash = tctx.runFrozenToolSchemaHash;
  tctx.runFrozenToolSchemaHash = schemaFingerprint.hash;
  if (previousHash && previousHash !== schemaFingerprint.hash) {
    host.traceRecorder?.record({
      type: "state_transition",
      submitId: host.submitInput.traceSubmitId,
      agentId: host.id,
      from: "assembling",
      to: "assembling",
      valid: false,
      reason: `tool_schema_hash_changed:${previousHash}->${schemaFingerprint.hash}:toolSpecsVersion=${host.toolSurface.toolSpecsVersion}`
    });
  }
  return schemaFingerprint;
}

/** Builds the per-turn tool surface: caching, freeze, structured mode, snapshot. */
export function assembleRequestToolSurface(
  host: ToolSurfaceAssemblyHost,
  tctx: TurnContext,
  historyMessages: ProviderMessage[],
  modelProfile: ModelRuntimeProfile
): AssembleToolSurfaceResult {
  const { loopCtx } = tctx;
  const frozen = resolveFrozenToolSpecs(host, tctx, modelProfile);
  const forcedToolModeThisTurn = frozen.forcedToolModeThisTurn;

  // Drives the `[RESEARCH MODE]` ephemeral tail block and the todo-reminder
  // suppression downstream. It must NOT filter the tool schema: the flag is
  // re-derived per turn from the latest user text, so hiding `update_todo_list`
  // on research turns rewrote the ~46 kB tool block mid-conversation and forced a
  // full re-prefill (measured: 18 → 17 tools between two turns of one session).
  // The tail block already instructs the model not to call it, which is the
  // cache-neutral place for a per-turn rule.
  // Snapshot view (`TaskHarnessContext.researchOnly`): one submit-scoped owner
  // instead of a per-turn act-verb table over the latest user text.
  const researchOnlyTurn = loopCtx.taskHarness.researchOnly;

  const transport = selectToolTransport(host, historyMessages, frozen.toolSpecs);
  const { toolSpecs, inbandDialectThisTurn } = transport;
  observePromptLayerDrift(
    host,
    loopCtx.bootstrapRecord.projectLayerText,
    transport.inbandCatalog,
    toolSpecs
  );

  const structuredToolModeThisTurn =
    host.dialect.structuredToolFallbackActive && Boolean(frozen.toolSpecs?.length);
  tctx.streamHandler.suppressStructuredToolEnvelopePreview = structuredToolModeThisTurn;

  // The snapshot is what the model is offered this request, whichever transport
  // carries it (wire `tools`, in-band catalog, structured envelope).
  host.toolSurface.setActiveToolSnapshot(
    createToolRequestSnapshot(host.registry, frozen.toolSpecs)
  );
  // High-rung locate is steer-only (guard-registry + loop-phase). Forcing
  // tool_choice:"required" while browse is deferred would deadlock — no legal
  // read AND no text answer. The one-shot flag is only read here: the surface
  // can be built twice per turn (budget compaction refresh), so the assemble
  // step consumes it once after the final surface.
  const forceRequiredToolChoiceThisTurn =
    !forcedToolModeThisTurn &&
    toolSpecs !== undefined &&
    toolSpecs.length > 0 &&
    loopCtx.steering.forceToolChoiceRequiredNextTurn;

  const schemaFingerprint = fingerprintToolSchema(host, tctx, toolSpecs);

  return {
    toolSpecs,
    historyMessages: transport.historyMessages,
    structuredToolModeThisTurn,
    inbandDialectThisTurn,
    forcedToolModeThisTurn,
    forceRequiredToolChoiceThisTurn,
    researchOnlyTurn,
    schemaFingerprint
  };
}
