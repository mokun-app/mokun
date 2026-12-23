/** The models worth a look here, for a list nobody typed a word for yet. */

import { ratedOpenModels } from "../models/model-ratings.js";
import type { Machine } from "./choose-version.js";
import { ggufRepositoryOf, type HubModel } from "./hub-library.js";
import { leastMemoryMiB } from "./local-library-rows.js";
import { suitableModels } from "./recommend-model.js";

/** @provenance design */
const PICKS = 12;

let known: { budgetMiB: number; models: HubModel[] } | undefined;

/** The strongest models by public tests that fit, each in its most used repository. */
export async function goodPicks(
  machine: Machine,
  options: { signal?: AbortSignal } = {}
): Promise<HubModel[]> {
  if (known?.budgetMiB === machine.budgetMiB) return known.models;
  // This list promises that a model runs, so one that only might fit stays out.
  const rated = suitableModels(ratedOpenModels(), machine).filter(
    ({ parameters }) => parameters && leastMemoryMiB(parameters) <= machine.budgetMiB
  );
  const found = await Promise.all(
    rated.slice(0, PICKS).map(({ repo }) => ggufRepositoryOf(repo, options))
  );
  const models = found.filter((model) => model !== undefined);
  known = { budgetMiB: machine.budgetMiB, models };
  return models;
}
