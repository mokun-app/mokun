/**
 * The `assembling` phase.
 *
 * Thin spine: model selection, tool surface, context budget, sampling, trace.
 * Tool-surface logic lives in `assemble-request-tool-surface.ts`; context
 * budget / compaction lives in `assemble-request-context-budget.ts`.
 */

import type { RunHandleHost } from "../host-run-state.js";
import { PLAN_MODE_NOTICE, PLAN_STEPS_NOTICE } from "../../../permissions/approval-mode.js";
import { TALK_MODE_NOTICE } from "../../../speech/talk/talk-mode-notice.js";
import { fromProvider, inRequestPreparation } from "../../../provider/openai-error-mapping.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { type ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { resolveRequestIntentTracing } from "../../../models/model-adaptivity.js";
import type { ModelRole } from "../../../models/types.js";
import { lastUserMessageText } from "../../turn/tool-call/tool-call-parsing.js";
import {
  assembleRequestToolSurface,
  type AssembleToolSurfaceResult
} from "./assemble-request-tool-surface.js";
import { assembleRequestContextBudget } from "./assemble-request-context-budget.js";
import { type AssembleContextBudgetHost } from "./context-budget-compaction.js";
import {
  buildNativeRequestMessages,
  commitRequestContextIdentity,
  primeTurnModelProfile,
  recordServingIdentity,
  resolveTurnThinking,
  type BaseMessagesHost,
  type ContextIdentityHost,
  type ModelProfileHost,
  type SamplingHost,
  type ServingIdentityHost,
  type ThinkingHost,
  type TurnModel
} from "./assemble-request-turn-model.js";
import { type TraceHost } from "./assemble-request-trace.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { COMPACTION_SURFACE_PRUNE_REASON } from "../../prepare-tools-shared.js";
import { maybeApplyHighRungAutoLocate } from "../discovery-auto-locate.js";
import { resolveSessionContextTail } from "../session-manifest.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { deliverQueuedShellSettleNotices } from "../../../tools/definitions/handlers/shell/shell-task-settle-notify.js";
import { deliverBackgroundSubAgentReports } from "./execute-tools-subagents.js";
import { drainSteeredUserInput } from "./assemble-request-steer.js";
import { renderProviderControlBlock } from "../../../provider/history-message-sanitizer.js";
import { type TurnToolSurface, publishSettledRequest } from "./assemble-request-publish.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import { clearRunControl } from "../run-controls.js";
import { countPendingTodos } from "../../turn/history/todo-tail-reminder.js";

const MODEL_CACHE_TTL = 5 * 60 * 1000; // 5 minutes @provenance derived

/** The family hint sits right behind the system prompt (or leads, without one). */
function seatModelFamilySystemHint(
  messages: ProviderMessage[],
  hint: string | undefined
): ProviderMessage[] {
  if (!hint) return messages;
  const block = renderProviderControlBlock({
    kind: "control",
    content: hint,
    source: "run-control"
  });
  const [first, ...rest] = messages;
  return first?.role === "system" ? [first, block, ...rest] : [block, ...messages];
}

type TurnOpenHost = Pick<
  OrchestratorHost,
  "history" | "sessionId" | "systemPrompt" | "transitionTurn"
> &
  RunHandleHost<"sinkGuard"> &
  Parameters<typeof deliverBackgroundSubAgentReports>[0] &
  Parameters<typeof drainSteeredUserInput>[0];

type TurnRunControlsHost = Pick<
  OrchestratorHost,
  "activeRunControls" | "registry" | "setRunControl" | "toolContextReminder"
> &
  OwnerCallbacksHost<"getActiveTodoObligationEpochId" | "getTodos"> &
  OwnerCallbacksHost<"getApprovalMode" | "getTalkMode">;

type PreRequestHost = Pick<
  OrchestratorHost,
  "history" | "registry" | "setRunControl" | "workspaceRoot"
> &
  OwnerCallbacksHost<"searchProjectKnowledge">;

type StreamResetHost = Pick<OrchestratorHost, "acc" | "eventEmitter" | "id" | "setStatus"> &
  OwnerCallbacksHost<"getSkillWorkspacePolicy">;

type SelectModelHost = Pick<OrchestratorHost, "dialect" | "modelForRole"> &
  OwnerCallbacksHost<"prepareServingModel">;

type StaleSurfaceHost = Pick<OrchestratorHost, "history" | "refreshToolsForContext"> &
  ToolSurfaceStateHost<"toolSurfaceStaleAfterCompaction" | "clearStaleAfterCompaction">;

/** Every host member `runAssembleRequestPhase` and its steps read or write. */
export type AssembleRequestHost = TurnOpenHost &
  TurnRunControlsHost &
  PreRequestHost &
  StreamResetHost &
  SelectModelHost &
  ServingIdentityHost &
  ModelProfileHost &
  StaleSurfaceHost &
  ContextIdentityHost &
  BaseMessagesHost &
  ThinkingHost &
  SamplingHost &
  TraceHost &
  Parameters<typeof assembleRequestToolSurface>[0] &
  AssembleContextBudgetHost &
  Pick<OrchestratorHost, "eventEmitter" | "id">;

function pickTurnToolSurface(surface: TurnToolSurface): TurnToolSurface {
  return {
    toolSpecs: surface.toolSpecs,
    structuredToolModeThisTurn: surface.structuredToolModeThisTurn,
    inbandDialectThisTurn: surface.inbandDialectThisTurn,
    forceRequiredToolChoiceThisTurn: surface.forceRequiredToolChoiceThisTurn,
    researchOnlyTurn: surface.researchOnlyTurn
  };
}

async function cachedModelIdForRole(
  host: Pick<OrchestratorHost, "modelForRole">,
  tctx: TurnContext,
  role: ModelRole
): Promise<string> {
  const cached = tctx.cachedModelForRole;
  if (cached?.role === role && Date.now() - cached.timestamp < MODEL_CACHE_TTL) {
    return cached.modelId;
  }
  const result = await host.modelForRole(role);
  tctx.cachedModelForRole = { role, modelId: result.modelId, timestamp: Date.now() };
  return result.modelId;
}

/** Opens the turn at a safe boundary: every tool result of the previous batch is paired in history. */
async function openAssembleTurn(host: TurnOpenHost, tctx: TurnContext): Promise<void> {
  const { loopCtx } = tctx;
  host.transitionTurn("assembling", "turn_start");
  loopCtx.output.beginTurn();
  // Background-shell settle notices.
  deliverQueuedShellSettleNotices(host.sessionId, {
    addHistoryNotice: (content) => {
      host.history.addSystemNoticeOnce(content);
    }
  });
  await deliverBackgroundSubAgentReports(host, tctx);
  // What the last batch, a background task or a merged sub-agent left in a file that takes effect on its own.
  const sinkNote = await host.run.sinkGuard.settleUnasked();
  if (sinkNote) host.history.addSystemNoticeOnce(sinkNote);
  // Steered user messages (queue "Steer" button) join the run here, after the
  // previous batch's tool results — append-only, as real user turns.
  await drainSteeredUserInput(host);
}

/** Sets or clears the per-turn informational run controls. */
export function refreshTurnRunControls(
  host: TurnRunControlsHost,
  loopCtx: Pick<
    LoopTurnContext,
    "bootstrapRecord" | "output" | "responseMode" | "taskHarness" | "workplanScope"
  >
): void {
  if (loopCtx.responseMode === "code") {
    const sessionContext = resolveSessionContextTail(loopCtx, {
      ...(host.owner.getTodos ? { getTodos: host.owner.getTodos } : {}),
      ...(host.owner.getActiveTodoObligationEpochId
        ? { getActiveTodoObligationEpochId: host.owner.getActiveTodoObligationEpochId }
        : {}),
      registry: host.registry
    });
    if (sessionContext) {
      host.setRunControl("session-context", sessionContext, { family: "informational_note" });
    } else {
      clearRunControl(host, "session-context");
    }
  } else {
    clearRunControl(host, "session-context");
  }
  if (host.owner.getApprovalMode?.() === "plan") {
    host.setRunControl("plan-mode", PLAN_MODE_NOTICE, {
      family: "informational_note",
      everyMessage: true
    });
    const { getTodos, getActiveTodoObligationEpochId } = host.owner;
    const openSteps = countPendingTodos({
      ...(getTodos ? { getTodos } : {}),
      ...(getActiveTodoObligationEpochId ? { getActiveTodoObligationEpochId } : {}),
      registry: host.registry
    });
    if (openSteps > 0 && loopCtx.output.turnCount === 1) {
      host.setRunControl("plan-steps", PLAN_STEPS_NOTICE, {
        family: "informational_note",
        oneShot: true
      });
    }
  } else {
    clearRunControl(host, "plan-mode");
  }
  if (host.owner.getTalkMode?.()) {
    host.setRunControl("talk-mode", TALK_MODE_NOTICE, { family: "informational_note" });
  } else {
    clearRunControl(host, "talk-mode");
  }
  if (host.toolContextReminder) {
    host.setRunControl("tool-context", host.toolContextReminder, { family: "informational_note" });
  } else {
    clearRunControl(host, "tool-context");
  }
}

/** The high-rung locate, before the request is built. */
async function refreshContextBeforeRequest(
  host: PreRequestHost,
  loopCtx: LoopTurnContext
): Promise<void> {
  // Drive high-rung recovery: harness search once per episode, before the
  // request is assembled so the compact candidate block is in run-controls.
  await maybeApplyHighRungAutoLocate({
    loopCtx,
    ...(host.owner.searchProjectKnowledge ? { search: host.owner.searchProjectKnowledge } : {}),
    workspaceRoot: host.workspaceRoot,
    // So the injected block can only ever name locate tools that are on the
    // wire and that the enforcing gate accepts.
    registryToolNames: host.registry.all().map((tool) => tool.name),
    inject: (key, text) =>
      host.setRunControl(key, text, { oneShot: true, ttlTurns: 2, family: "informational_note" })
  });
}

/** Resets the stream state for a new request and announces the turn; returns its start time. */
function startStreamForTurn(host: StreamResetHost, tctx: TurnContext): number {
  host.acc.reset();
  tctx.streamHandler.reset();
  // Stream-time write-path airlock (skill owns_output → no artifacts/, package read-only).
  const skillWorkspacePolicy = host.owner.getSkillWorkspacePolicy?.();
  tctx.streamHandler.writePathPolicyCtx = skillWorkspacePolicy ? { skillWorkspacePolicy } : null;

  host.setStatus("thinking");
  host.eventEmitter.emit({ type: "status", orchestratorId: host.id, status: "thinking" });

  const turnStart = Date.now();
  host.eventEmitter.emit({ type: "turn_started", orchestratorId: host.id });
  return turnStart;
}

/** The cached model id for the role; a changed model releases the dialect latch. */
async function selectModelForTurn(host: SelectModelHost, tctx: TurnContext): Promise<string> {
  const selectedModel = await cachedModelIdForRole(host, tctx, tctx.role);
  if (host.dialect.dialectModelId !== undefined && host.dialect.dialectModelId !== selectedModel) {
    host.dialect.reset();
  }
  host.dialect.noteModel(selectedModel);
  const prepare = host.owner.prepareServingModel;
  if (prepare) await fromProvider(() => prepare(tctx.role, selectedModel));
  return selectedModel;
}

/** Re-ranks the tool surface once after a compaction made it stale. */
async function refreshStaleToolSurface(host: StaleSurfaceHost, tctx: TurnContext): Promise<void> {
  if (host.toolSurface.toolSurfaceStaleAfterCompaction) {
    host.toolSurface.clearStaleAfterCompaction();
    await host.refreshToolsForContext?.({
      query: lastUserMessageText(host.history.getHistory()),
      reason: COMPACTION_SURFACE_PRUNE_REASON
    });
    tctx.runFrozenToolSpecs = undefined;
  }
}

/**
 * A compaction during the budget pass leaves the tool surface stale: re-rank
 * it and rebuild the surface values, keeping the compacted/tailed messages
 * (re-assembling history would re-apply inband/structured rewrites on top of
 * an already-final request view).
 */
async function refreshToolSurfaceAfterBudget(
  host: StaleSurfaceHost & Parameters<typeof assembleRequestToolSurface>[0],
  tctx: TurnContext,
  historyMessages: ProviderMessage[],
  modelProfile: ModelRuntimeProfile,
  current: AssembleToolSurfaceResult
): Promise<TurnToolSurface> {
  if (host.toolSurface.toolSurfaceStaleAfterCompaction && host.refreshToolsForContext) {
    host.toolSurface.clearStaleAfterCompaction();
    await host.refreshToolsForContext({
      query: lastUserMessageText(host.history.getHistory()),
      reason: COMPACTION_SURFACE_PRUNE_REASON
    });
    tctx.runFrozenToolSpecs = undefined;
    return pickTurnToolSurface(
      assembleRequestToolSurface(host, tctx, historyMessages, modelProfile)
    );
  }
  host.toolSurface.clearStaleAfterCompaction();
  return pickTurnToolSurface(current);
}

/** Selects the role's model and records everything its wire evidence is keyed on. */
async function prepareTurnModel(
  host: SelectModelHost & ServingIdentityHost & ModelProfileHost & StaleSurfaceHost,
  tctx: TurnContext
): Promise<TurnModel> {
  const { role } = tctx;
  const selectedModel = await selectModelForTurn(host, tctx);
  const { contextGateway, servingIdentity } = recordServingIdentity(host, role, selectedModel);
  const modelProfile = await primeTurnModelProfile(host, selectedModel, servingIdentity);
  await refreshStaleToolSurface(host, tctx);
  return { role, selectedModel, modelProfile, servingIdentity, contextGateway };
}

/**
 * Assembles the next provider request onto `tctx`. A local failure leaves as a
 * `RequestPreparationError`; the calls that talk to the provider (`fromProvider`)
 * keep their own classification.
 */
export function runAssembleRequestPhase(
  host: AssembleRequestHost,
  tctx: TurnContext
): Promise<void> {
  return inRequestPreparation(
    () => assembleRequest(host, tctx),
    () => tctx.abortSignal.aborted
  );
}

async function assembleRequest(host: AssembleRequestHost, tctx: TurnContext): Promise<void> {
  const { role, loopCtx } = tctx;
  await openAssembleTurn(host, tctx);
  refreshTurnRunControls(host, loopCtx);
  await refreshContextBeforeRequest(host, loopCtx);
  const turnStart = startStreamForTurn(host, tctx);

  // ── Context budget enforcement ──────────────────────────────────
  // Estimate total tokens. If we significantly exceed the model's recommended
  // prompt budget, compact BEFORE sending — otherwise the provider may reject.
  const turnModel = await prepareTurnModel(host, tctx);
  const { selectedModel, modelProfile } = turnModel;
  const runLevelThinking = commitRequestContextIdentity(host, turnModel);
  const nativeMessages = await buildNativeRequestMessages(host, tctx, turnModel);

  const surfaceProfile: ModelRuntimeProfile = {
    ...modelProfile,
    intentTracing: resolveRequestIntentTracing(modelProfile, runLevelThinking)
  };
  const toolSurface = assembleRequestToolSurface(host, tctx, nativeMessages, surfaceProfile);
  const { effectiveThinking, modelFamilySystemHint, modelFamilyTailHint } = resolveTurnThinking(
    host,
    selectedModel,
    modelProfile,
    toolSurface.structuredToolModeThisTurn,
    runLevelThinking
  );
  const applyModelFamilySystemHint = (messages: ProviderMessage[]): ProviderMessage[] =>
    seatModelFamilySystemHint(messages, modelFamilySystemHint);

  const budget = await assembleRequestContextBudget(host, tctx, {
    role,
    historyMessages: applyModelFamilySystemHint(toolSurface.historyMessages),
    toolSpecs: toolSurface.toolSpecs,
    modelProfile,
    selectedModel,
    effectiveThinking,
    sessionTemplateThinking: runLevelThinking,
    researchOnlyTurn: toolSurface.researchOnlyTurn,
    actClass: loopCtx.taskHarness.actClass,
    modelFamilyTailHint,
    applyModelFamilySystemHint,
    ...(toolSurface.inbandDialectThisTurn
      ? { inbandDialect: toolSurface.inbandDialectThisTurn }
      : {})
  });
  const surface = await refreshToolSurfaceAfterBudget(
    host,
    tctx,
    budget.historyMessages,
    surfaceProfile,
    toolSurface
  );
  loopCtx.steering.clearRequiredToolChoice();
  publishSettledRequest(host, tctx, {
    turnStart,
    turnModel,
    runLevelThinking,
    effectiveThinking,
    budget,
    surface
  });
}
