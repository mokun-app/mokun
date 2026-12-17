import {
  resolveProjectLayerBudgetTokens,
  renderProjectLayer,
  type ProjectLayerBlock
} from "../project-layer-renderer.js";
import { detectTaskHarnessContext, type TaskHarnessContext } from "../greenfield-task-detection.js";
import type { DesignSelection } from "../../design/design-selection-write-scope.js";
import type { ModelReliabilityTier } from "../../models/model-runtime-profile.js";
import { resolveSteeringForServingClass } from "../steering-render.js";
import {
  buildFolderLocalizationBlock,
  FOLDER_LOCALIZATION_BLOCK_ID,
  type KnowledgeSearchFn
} from "../code-localization.js";
import { lastUserAuthoredText } from "./tool-call-parsing.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { BootstrapTimer } from "../bootstrap-timing.js";
import {
  DELIVERABLE_ROUTING_BLOCK_ID,
  formatDeliverableRoutingNote
} from "../task-harness-deliverable-view.js";
import {
  isAbortedManualNodeInit,
  isScaffoldEstablished,
  isStackBootstrapped,
  resolveGreenfieldBootstrapMode
} from "../../tools/stack-bootstrap/scaffold-guard.js";
import { buildGreenfieldBootstrapRecoveryMode } from "./recovery-mode.js";
import { prepareBehavioralBugRecovery } from "../behavioral-bug-policy.js";
import {
  formatGreenfieldBootstrapLayerBlock,
  resolveHarnessContextStrictness,
  applyThrashBumpToStrictness,
  type HarnessContextStrictness
} from "../harness-strictness.js";
import type { ThrashStrictnessAccumulator } from "../thrash-strictness-accumulator.js";
import type { ContrastiveEmbedFn } from "../../embeddings/contrastive-match.js";
import {
  recordAttachmentSourceAvailability,
  type AttachmentEvidenceTarget
} from "../attachment-evidence-policy.js";
import {
  applySubmitSpecSources,
  openSubmitWorkplan,
  resolveSubmitSlicePlan,
  seedSubmitImplementationPlan,
  workplanLayerBlock
} from "./loop-turn-bootstrap-workplan.js";
import { appendPlanStoreBlocks, appendRequestContextBlocks } from "./loop-turn-bootstrap-layer.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { LoopSubmitFacts } from "./loop-turn-submit-facts.js";
import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import { WorkspaceEvidenceStore } from "../evidence/workspace-evidence-store.js";

export interface LoopTurnBootstrapOptions {
  workspaceRoot: string;
  /** The conversation submitting — owns this submit's workplan (`WorkplanScope`). */
  sessionId?: string;
  getHistory: () => ProviderMessage[];
  getTodos?: () => Array<{ status: string; content: string }>;
  /** `key` pins the block to a stable run-control slot so a later rebuild replaces it. */
  addSystemMessage: (content: string, key?: string) => void;
  responseMode?: "chat" | "code";
  /** Exact attachment evidence already placed in this submit's controls. */
  attachmentEvidenceTargets?: readonly AttachmentEvidenceTarget[];
  attachmentEvidenceEpoch?: string;
  /** Page-file selections this submit's references carry. */
  designSelections?: readonly DesignSelection[];
  /** Live prompt budget; sizes the project layer (one renderer for all plan stores). Unknown = default window. */
  promptBudgetTokens?: number | undefined;
  /**
   * Workspace-code retrieval, used to pre-localize the request before the turn
   * (see `code-localization.ts`). Absent when no knowledge index is attached —
   * the model then discovers files itself, as it did before.
   */
  searchProjectKnowledge?: KnowledgeSearchFn;
  /** The chat's working folder (null when none is attached): the folder pre-localization scope. */
  workingFolder?: string | null;
  /** Tools on this request — pre-localization copy and deliverable routing name only offered ones. */
  offeredToolNames?: ReadonlySet<string>;
  /** Contrastive overlay for act-class on a lexical miss. */
  embedTexts?: ContrastiveEmbedFn;
  goalRequested?: boolean;
  /** Live provider endpoint — serving-class, never a model-id fork. */
  providerUrl?: string;
  provider?: string;
  reliabilityTier?: ModelReliabilityTier;
  submitModelId?: string;
  thrashStrictnessAccumulator?: ThrashStrictnessAccumulator;
  sessionSuccessfulToolchainInstall?: boolean;
  onScaffoldProgress?: () => void;
}

/** The submit's attachment targets, each stamped with the submit epoch it lacks. */
function submitAttachmentTargets(options: LoopTurnBootstrapOptions): AttachmentEvidenceTarget[] {
  return (options.attachmentEvidenceTargets ?? []).map((target) => ({
    ...target,
    ...(target.sourceEpoch
      ? {}
      : options.attachmentEvidenceEpoch
        ? { sourceEpoch: options.attachmentEvidenceEpoch }
        : {})
  }));
}

/** Submit-start strictness, bumped by thrash evidence from earlier submits. */
function resolveSubmitStrictness(
  userMessage: string,
  options: LoopTurnBootstrapOptions,
  harness: TaskHarnessContext
): { strictness: HarnessContextStrictness; thrashBumpActive: boolean } {
  const strictness = resolveHarnessContextStrictness({
    servingClass: harness.servingClass,
    actClass: harness.actClass,
    greenfield: harness.greenfield,
    largeTask: harness.largeTask,
    occupancy: harness.occupancy,
    userMessage
  });
  const accumulator = options.thrashStrictnessAccumulator;
  if (!accumulator) return { strictness, thrashBumpActive: false };
  if (isAbortedManualNodeInit(options.workspaceRoot)) {
    accumulator.noteAbortedNodeInitOnDisk();
  }
  const thrashBumpActive = accumulator.snapshot().bumpActive;
  return {
    strictness: applyThrashBumpToStrictness(strictness, thrashBumpActive),
    thrashBumpActive
  };
}

/**
 * Everything fixed before the first turn: evidence plane, attachment targets,
 * the task-harness snapshot and its strictness — in that order.
 */
async function resolveSubmitFacts(
  options: LoopTurnBootstrapOptions,
  timer: BootstrapTimer
): Promise<{ facts: LoopSubmitFacts; pendingTodoCount: number }> {
  const { workspaceRoot } = options;
  const attachmentEvidenceTargets = submitAttachmentTargets(options);
  const userMessage = lastUserAuthoredText(options.getHistory());
  const evidence = {
    ledger: new EvidenceLedger(),
    store: new WorkspaceEvidenceStore(workspaceRoot)
  };
  await timer.measure("evidence_plane", () => evidence.store.loadInto(evidence.ledger));
  if (attachmentEvidenceTargets.length > 0) {
    recordAttachmentSourceAvailability(
      evidence.ledger,
      attachmentEvidenceTargets,
      options.attachmentEvidenceEpoch ?? "attachment-submit"
    );
  }
  const pendingTodoCount =
    options.getTodos?.().filter((item) => item.status !== "completed").length ?? 0;
  const taskHarness = await timer.measure("task_harness", () =>
    detectTaskHarnessContext({
      workspaceRoot,
      userMessage,
      pendingTodoCount,
      ...(options.providerUrl !== undefined ? { providerUrl: options.providerUrl } : {}),
      ...(options.provider !== undefined ? { provider: options.provider } : {}),
      ...(options.reliabilityTier !== undefined
        ? { reliabilityTier: options.reliabilityTier }
        : {}),
      ...(options.embedTexts ? { embedTexts: options.embedTexts } : {}),
      ...(options.goalRequested ? { goalRequested: true } : {}),
      ...(options.offeredToolNames ? { offeredToolNames: options.offeredToolNames } : {}),
      onScanCacheHit: (label) => timer.recordCacheHit(label)
    })
  );
  const { strictness, thrashBumpActive } = resolveSubmitStrictness(
    userMessage,
    options,
    taskHarness
  );
  const facts: LoopSubmitFacts = {
    userMessage,
    responseMode: options.responseMode ?? "code",
    workspaceRootForTier: workspaceRoot,
    workplanScope: { workspaceRoot, sessionId: options.sessionId ?? "" },
    taskHarness,
    // Goal is a view of the submit snapshot (one task-shape owner), shared by
    // every plane that names a next action (budgets, read-thrash, explore /
    // no-mutate recovery).
    runGoal: taskHarness.runGoal,
    harnessStrictness: strictness,
    thrashBumpActive,
    submitModelId: options.submitModelId || undefined,
    submitReliabilityTier: options.reliabilityTier,
    thrashAccumulator: options.thrashStrictnessAccumulator,
    onScaffoldProgress: options.onScaffoldProgress,
    designSelections: [...(options.designSelections ?? [])],
    attachmentEvidenceTargets,
    evidence
  };
  return { facts, pendingTodoCount };
}

/** Behavioral-bug recovery, single-file contract, scaffold facts and greenfield bootstrap. */
async function prepareHarnessRecovery(
  ctx: LoopTurnContext,
  workspaceRoot: string,
  harness: TaskHarnessContext,
  strictness: HarnessContextStrictness,
  layerBlocks: ProjectLayerBlock[]
): Promise<void> {
  const behavioralBug = await prepareBehavioralBugRecovery({
    workspaceRoot,
    userMessage: ctx.userMessage,
    taskHarness: harness
  });
  if (behavioralBug) {
    layerBlocks.push({ id: "behavioral-bug", priority: 1, text: behavioralBug.prompt });
  }
  let stackBootstrapped = await isStackBootstrapped(workspaceRoot);
  const scaffoldEstablished = await isScaffoldEstablished({
    workspaceRoot,
    sessionSuccessfulToolchainInstall: ctx.scaffold.sessionSuccessfulToolchainInstall,
    harnessVerifiedProgress: false,
    occupancy: harness.occupancy
  });
  if (scaffoldEstablished) {
    stackBootstrapped = true;
  }
  const greenfieldMode = resolveGreenfieldBootstrapMode({
    stackBootstrapped,
    scaffoldEstablished,
    harnessGreenfield: harness.greenfield,
    workspaceRoot,
    occupancy: harness.occupancy
  });
  ctx.scaffold.seed({ stackBootstrapped, scaffoldEstablished, greenfieldMode });
  if (!ctx.scaffold.greenfieldMode || ctx.scaffold.scaffoldEstablished) return;
  if (strictness.bootstrapRecovery === "off") return;
  // The harness does not choose the product: no stack is inferred from
  // user text here, and the catalog is offered stack-free (the model or
  // `workspace_bootstrap_stack` `auto` picks). A bootstrap RecoveryMode is
  // a mandate — armed at submit start only on thrash evidence from
  // earlier submits, never on occupancy alone.
  if (strictness.forceToolOnSubmit) {
    ctx.steering.requireToolChoiceNextTurn();
  }
  if (ctx.thrashBumpActive) {
    ctx.armRecoveryMode(buildGreenfieldBootstrapRecoveryMode(strictness));
  }
  layerBlocks.push({
    id: "greenfield-bootstrap",
    priority: 0,
    text: formatGreenfieldBootstrapLayerBlock(strictness)
  });
}

/**
 * Submit start: resolves the submit facts, builds the `LoopTurnContext` from
 * them, and (code mode) renders the budgeted project layer.
 */
export async function bootstrapLoopTurnContext(
  create: (facts: LoopSubmitFacts) => LoopTurnContext,
  options: LoopTurnBootstrapOptions
): Promise<LoopTurnContext> {
  const timer = new BootstrapTimer();
  const { workspaceRoot } = options;
  const { facts, pendingTodoCount } = await resolveSubmitFacts(options, timer);
  const ctx = create(facts);
  const latestUserMessage = ctx.userMessage;
  const harness = ctx.taskHarness;
  const strictness = ctx.harnessStrictness;
  ctx.scaffold.seedToolchainInstall(options.sessionSuccessfulToolchainInstall === true);

  // Code mode only: workplan prompt layer. The workplan + evidence plane own
  // done criteria.
  if (ctx.responseMode === "chat") {
    const submitted: Array<{ text: string; id: string }> = [];
    // A chat with a working folder: the files its index matches for this request, append-only
    // (`code-localization.ts`) — every request, in any language; a greeting finds nothing.
    if (options.workingFolder && options.searchProjectKnowledge) {
      const endFolder = timer.startPhase("semantic_overlays");
      const block = await buildFolderLocalizationBlock({
        userMessage: latestUserMessage,
        search: options.searchProjectKnowledge,
        folderRoot: options.workingFolder,
        offeredToolNames: options.offeredToolNames ?? new Set()
      });
      endFolder();
      if (block) submitted.push({ text: block, id: FOLDER_LOCALIZATION_BLOCK_ID });
    }
    // Spec-driven artifact family of the request (any language) — a routing hint, append-only.
    const routing = harness.deliverableFamily
      ? formatDeliverableRoutingNote(harness.deliverableFamily)
      : undefined;
    if (routing) submitted.push({ text: routing, id: DELIVERABLE_ROUTING_BLOCK_ID });
    // Recorded like the code-mode layer, so a compaction re-seats them.
    ctx.bootstrapRecord.commitProjectLayer({
      text: submitted.map((block) => block.text).join("\n\n"),
      blocks: submitted.map((block) => block.text),
      blockIds: submitted.map((block) => block.id)
    });
    for (const block of submitted) options.addSystemMessage(block.text, block.id);
    ctx.bootstrapRecord.setTiming(timer.finish());
    return ctx;
  }
  // Plan stores declare prioritized blocks; ONE budget-aware
  // renderer decides what reaches the prompt (flushed before return).
  const layerBlocks: ProjectLayerBlock[] = [];
  const endHarnessRecovery = timer.startPhase("harness_recovery");
  await prepareHarnessRecovery(ctx, workspaceRoot, harness, strictness, layerBlocks);
  endHarnessRecovery();

  const endWorkplan = timer.startPhase("workplan");
  const cursor = await openSubmitWorkplan({
    scope: ctx.workplanScope,
    userMessage: latestUserMessage,
    harness
  });
  ctx.plan.setEpoch(cursor.epoch);
  ctx.plan.setSlicePlan(await resolveSubmitSlicePlan(cursor));
  await applySubmitSpecSources(cursor, strictness, layerBlocks);
  await appendPlanStoreBlocks(ctx, {
    workspaceRoot,
    userMessage: latestUserMessage,
    harness,
    layerBlocks
  });
  if (
    await seedSubmitImplementationPlan(cursor, {
      slicePlanActive: Boolean(ctx.plan.slicePlanState),
      pendingTodoCount
    })
  ) {
    ctx.bootstrapRecord.enableImplementationPlan();
  }
  ctx.plan.setEpoch(cursor.epoch);
  endWorkplan();

  const workplanBlock = workplanLayerBlock(ctx, cursor);
  if (workplanBlock) layerBlocks.push(workplanBlock);

  const projectLayerBudget = resolveProjectLayerBudgetTokens(options.promptBudgetTokens);
  await appendRequestContextBlocks(ctx, {
    workspaceRoot,
    userMessage: latestUserMessage,
    occupancy: harness.occupancy,
    todos: options.getTodos?.(),
    evidenceLedger: ctx.evidenceLedger,
    embedTexts: options.embedTexts,
    searchProjectKnowledge: options.searchProjectKnowledge,
    projectLayerBudget,
    offeredToolNames: options.offeredToolNames,
    timer,
    layerBlocks
  });
  const layer = renderProjectLayer(layerBlocks, projectLayerBudget, {
    compactDerived: resolveSteeringForServingClass(harness.servingClass) === "minimal"
  });
  ctx.bootstrapRecord.commitProjectLayer({
    text: layer.blocks.join("\n\n"),
    blocks: [...layer.blocks],
    blockIds: [...layer.keptIds]
  });
  layer.blocks.forEach((text, i) => options.addSystemMessage(text, layer.keptIds[i]));
  ctx.bootstrapRecord.setTiming(timer.finish());
  return ctx;
}
