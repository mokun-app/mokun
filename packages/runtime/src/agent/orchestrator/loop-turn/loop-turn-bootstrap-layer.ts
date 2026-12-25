import {
  MIN_PROJECT_LAYER_BLOCK_TOKENS,
  remainingProjectLayerTokens,
  type ProjectLayerBlock
} from "../../project-layer-renderer.js";
import type { TaskHarnessContext } from "../../greenfield-task-detection.js";
import {
  buildCodeLocalizationBlock,
  CODE_LOCALIZATION_BLOCK_ID,
  localizationTokensForLayer
} from "../../code-localization.js";
import type { ProjectKnowledgeSearchResult } from "../../../project-knowledge/project-knowledge-types.js";
import { refineFileAcquisitionIntent } from "../../../embeddings/task-harness-semantic.js";
import {
  buildFileAcquisitionPlaybook,
  shouldInjectFileAcquisitionPlaybook
} from "../../file-acquisition-playbook.js";
import {
  ensureProjectMap,
  formatProjectMapPrompt,
  loadProjectMap,
  projectMapExists,
  shouldEnableProjectMap
} from "../../project-map/index.js";
import {
  contractMapExists,
  ensureContractMap,
  formatContractMapPrompt,
  shouldEnableContractMap
} from "../../contracts/index.js";
import type { BootstrapTimer } from "../../bootstrap-timing.js";
import type { ContrastiveEmbedFn } from "../../../embeddings/contrastive-match.js";
import type { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import {
  buildBootstrapRepoContextMap,
  REPO_CONTEXT_MAP_CONTROL_KEY
} from "./loop-turn-repo-map.js";
import type { LoopTurnContext } from "./loop-turn-context.js";

type LayerCtx = Pick<LoopTurnContext, "bootstrapRecord" | "explore">;

/** Project map and contract map — the on-disk plan stores. */
export async function appendPlanStoreBlocks(
  ctx: LayerCtx,
  options: {
    workspaceRoot: string;
    userMessage: string;
    harness: TaskHarnessContext;
    layerBlocks: ProjectLayerBlock[];
  }
): Promise<void> {
  const { workspaceRoot, harness, layerBlocks } = options;
  const mapExists = await projectMapExists(workspaceRoot);
  const contractsExist = contractMapExists(workspaceRoot);
  const map = shouldEnableProjectMap({
    userMessage: options.userMessage,
    mapAlreadyExists: mapExists,
    occupancy: harness.occupancy
  })
    ? (
        await ensureProjectMap(workspaceRoot, {
          servingClass: harness.servingClass
        })
      ).map
    : mapExists
      ? loadProjectMap(workspaceRoot)
      : null;
  if (map) {
    ctx.bootstrapRecord.enableProjectMap();
    const mapPrompt = formatProjectMapPrompt(map, harness.servingClass);
    if (mapPrompt) {
      layerBlocks.push({ id: "project-map", priority: 2, text: mapPrompt });
    }
  }

  if (shouldEnableContractMap({ mapAlreadyExists: contractsExist, occupancy: harness.occupancy })) {
    const { map: contracts, findings } = await ensureContractMap(workspaceRoot);
    layerBlocks.push({ id: "contract-map", priority: 3, text: formatContractMapPrompt(contracts) });
    if (findings.length > 0) {
      layerBlocks.push({
        id: "contract-drift",
        priority: 3,
        text: `[PROJECT CONTRACTS] Existing naming drift detected. Run \`workspace_verify_project\` with checks: ["contract"] or align these names before expanding scope.`
      });
    }
  }
}

/**
 * Request-scoped blocks: file-acquisition playbook, pre-localized code,
 * dependency budget, then the repo map sized to whatever budget is left.
 */
export async function appendRequestContextBlocks(
  ctx: LayerCtx,
  options: {
    workspaceRoot: string;
    userMessage: string;
    occupancy: TaskHarnessContext["occupancy"];
    todos: Array<{ status: string; content: string }> | undefined;
    evidenceLedger: EvidenceLedger;
    embedTexts: ContrastiveEmbedFn | undefined;
    searchProjectKnowledge:
      ((query: string, maxResults: number) => Promise<ProjectKnowledgeSearchResult[]>) | undefined;
    projectLayerBudget: number;
    offeredToolNames: ReadonlySet<string> | undefined;
    timer: BootstrapTimer;
    layerBlocks: ProjectLayerBlock[];
  }
): Promise<void> {
  const { workspaceRoot, userMessage, embedTexts, timer, layerBlocks } = options;
  const acquisitionLexical = shouldInjectFileAcquisitionPlaybook({
    userMessage,
    ...(options.todos ? { todos: options.todos } : {}),
    evidenceLedger: options.evidenceLedger
  });
  const acquisitionSemantic = await refineFileAcquisitionIntent({
    lexical: acquisitionLexical,
    userMessage,
    ...(embedTexts ? { embedTexts } : {})
  });
  if (acquisitionSemantic) {
    layerBlocks.push({
      id: "file-acquisition",
      priority: 4,
      text: buildFileAcquisitionPlaybook(options.offeredToolNames)
    });
  }
  // Pre-localization outranks the repo map: the map is a ranking of the whole
  // repo, these are the symbols retrieval matched against THIS request.
  const endSemantic = timer.startPhase("semantic_overlays");
  // Every request on a tree with code may localize — any language; a request
  // with nothing to find simply gets no block (the chat folder does the same).
  if (options.searchProjectKnowledge && options.occupancy !== "empty") {
    const localized = await buildCodeLocalizationBlock({
      userMessage,
      search: options.searchProjectKnowledge,
      workspaceRoot,
      maxTokens: localizationTokensForLayer(options.projectLayerBudget),
      offeredToolNames: options.offeredToolNames
    });
    if (localized.prompt) {
      ctx.explore.setLocalizedPaths(localized.paths);
      layerBlocks.push({ id: CODE_LOCALIZATION_BLOCK_ID, priority: 3, text: localized.prompt });
    }
  }
  endSemantic();

  const repoMapBudget = remainingProjectLayerTokens(layerBlocks, options.projectLayerBudget);
  // The map ranks the same retrieval index as pre-localization: a host that
  // attached none (a bare test harness) builds no map and scans nothing.
  const repoMapPrompt = options.searchProjectKnowledge
    ? await buildBootstrapRepoContextMap({
        workspaceRoot,
        userMessage,
        budgetTokens: repoMapBudget,
        minBlockTokens: MIN_PROJECT_LAYER_BLOCK_TOKENS,
        localizedPaths: ctx.explore.localizedPaths,
        timer
      })
    : null;
  if (repoMapPrompt) {
    ctx.bootstrapRecord.enableRepoContextMap();
    layerBlocks.push({ id: REPO_CONTEXT_MAP_CONTROL_KEY, priority: 5, text: repoMapPrompt });
  }
}
