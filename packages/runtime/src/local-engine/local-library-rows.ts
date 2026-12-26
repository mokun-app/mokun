/** How the facts of the local engine are put into rows for the clients. */

import { LEAST_BITS } from "./choose-version.js";
import type { DownloadState } from "./model-downloads.js";
import { localModelId, readGgufRepository, repoOfModelId } from "./gguf-files.js";
import { makerOf } from "./hub-names.js";
import type { LocalEngine } from "./local-engine.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";
import type {
  LocalDownloadRow,
  LocalMemoryUse,
  LocalModelFit,
  LocalModelRow,
  LocalSuggestionRow,
  LocalSuggestions
} from "./local-library-types.js";
import { AUTOMATIC_CONTEXT_TOKENS, type MemoryNeed, type MemoryPlan } from "./memory-plan.js";
import type { InstalledModel } from "./model-store.js";
import { modelTitle } from "./model-title.js";
import type { ModelSuggestion } from "./recommend-model.js";
import type { SuggestionState } from "./suggestion-desk.js";

/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

/** Models measured side by side; each starts two short programs.
 * @provenance design */
const MEASURE_LANES = 3;

export const memoryOf = (need: MemoryNeed, tableMiB: number): LocalMemoryUse => ({
  modelMiB: need.modelMiB,
  conversationMiB: need.contextMiB + need.computeMiB,
  tableMiB
});

export function fitOf(plan: MemoryPlan, trainedTokens: number): LocalModelFit {
  if (!plan.fits) return "tooLarge";
  return plan.longestTokens < Math.min(trainedTokens, AUTOMATIC_CONTEXT_TOKENS) ? "tight" : "fits";
}

async function inLanes<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = [...items.entries()];
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift())
      results[next[0]] = await work(next[1]);
  };
  await Promise.all(Array.from({ length: MEASURE_LANES }, lane));
  return results;
}

export function modelRows(
  engine: LocalEngine,
  models: readonly InstalledModel[],
  settings: LocalEngineSettings | undefined
): Promise<LocalModelRow[]> {
  return inLanes(models, (model) => modelRow(engine, model, settings));
}

async function modelRow(
  engine: LocalEngine,
  model: InstalledModel,
  settings: LocalEngineSettings | undefined
): Promise<LocalModelRow> {
  const { plan, line, trainedTokens } = await engine.opening(model, settings);
  return {
    id: model.id,
    name: modelTitle(model.repo),
    maker: makerOf(model.repo, model.header.baseModels),
    file: model.file,
    ...(model.version.quant ? { quant: model.version.quant } : {}),
    ...(model.version.bits ? { bits: model.version.bits } : {}),
    sizeBytes: model.version.size + (model.projector?.size ?? 0),
    images: model.projector !== undefined,
    source: model.root.kind,
    fit: fitOf(plan, trainedTokens),
    contextTokens: plan.contextTokens,
    memory: memoryOf(plan.need, line?.tableMiB ?? 0)
  };
}

export function downloadRow(state: DownloadState): LocalDownloadRow {
  const repo = repoOfModelId(state.id);
  const version = state.id.slice(repo.length + 1);
  const { versions } = readGgufRepository("", [{ path: `${version}.gguf`, size: 0 }]);
  const quant = versions[0]?.quant;
  return {
    ...state,
    name: modelTitle(repo),
    maker: makerOf(repo, []),
    ...(quant ? { quant } : {})
  };
}

function suggestionRow(suggestion: ModelSuggestion): LocalSuggestionRow {
  const { model, repo, version, plan, line, license, tokensPerSecond } = suggestion;
  return {
    id: localModelId(repo, version.label),
    repo,
    version: version.label,
    name: model.name,
    ...(version.quant ? { quant: version.quant } : {}),
    ...(version.bits ? { bits: version.bits } : {}),
    downloadBytes: suggestion.downloadBytes,
    images: suggestion.projector !== undefined,
    ...(license ? { license } : {}),
    contextTokens: plan.contextTokens,
    memory: memoryOf(plan.need, line.tableMiB),
    ...(tokensPerSecond ? { tokensPerSecond: Math.round(tokensPerSecond) } : {}),
    tests: model.tests
  };
}

export function suggestionRows(state: SuggestionState): LocalSuggestions {
  if (state.phase !== "ready") return { phase: state.phase };
  const { complete, best, smaller } = state;
  return {
    phase: "ready",
    complete,
    ...(best ? { best: suggestionRow(best) } : {}),
    ...(smaller ? { smaller: suggestionRow(smaller) } : {})
  };
}

/** What a model of that many weights takes at least when it still works well. */
export const leastMemoryMiB = (weights: number): number =>
  (weights * LEAST_BITS) / 8 / BYTES_PER_MIB;
