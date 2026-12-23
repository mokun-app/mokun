/** How the facts of the local engine are put into rows for the clients. */

import { LEAST_BITS } from "./choose-version.js";
import type { DownloadState } from "./model-downloads.js";
import { localModelId, readGgufRepository, repoOfModelId } from "./gguf-files.js";
import type { HubModel } from "./hub-library.js";
import type {
  LocalDownloadRow,
  LocalMemoryUse,
  LocalModelFit,
  LocalSearchRow,
  LocalSuggestionRow,
  LocalSuggestions
} from "./local-library-types.js";
import { AUTOMATIC_CONTEXT_TOKENS, type MemoryNeed, type MemoryPlan } from "./memory-plan.js";
import { modelTitle } from "./model-title.js";
import type { ModelSuggestion } from "./recommend-model.js";
import type { SuggestionState } from "./suggestion-desk.js";

/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

export const memoryOf = (need: MemoryNeed, tableMiB: number): LocalMemoryUse => ({
  modelMiB: need.modelMiB,
  conversationMiB: need.contextMiB + need.computeMiB,
  tableMiB
});

export function fitOf(plan: MemoryPlan, trainedTokens: number): LocalModelFit {
  if (!plan.fits) return "tooLarge";
  return plan.contextTokens < Math.min(trainedTokens, AUTOMATIC_CONTEXT_TOKENS) ? "tight" : "fits";
}

export const packerOf = (repo: string) => repo.slice(0, repo.indexOf("/"));

export function downloadRow(state: DownloadState): LocalDownloadRow {
  const version = state.id.slice(repoOfModelId(state.id).length + 1);
  const { versions } = readGgufRepository("", [{ path: `${version}.gguf`, size: 0 }]);
  const quant = versions[0]?.quant;
  return { ...state, name: modelTitle(repoOfModelId(state.id)), ...(quant ? { quant } : {}) };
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

/** Up to half of the weights may be a table on the disk. */
export function searchRow(model: HubModel, budgetMiB: number): LocalSearchRow {
  const leastMiB = leastMemoryMiB(model.weights ?? 0);
  const fit = !leastMiB
    ? undefined
    : leastMiB <= budgetMiB
      ? "fits"
      : leastMiB / 2 > budgetMiB
        ? "tooLarge"
        : undefined;
  return {
    repo: model.repo,
    name: modelTitle(model.repo),
    packer: packerOf(model.repo),
    downloads: model.downloads,
    images: model.images,
    gated: model.gated,
    ...(model.license ? { license: model.license } : {}),
    ...(fit ? { fit } : {})
  };
}
