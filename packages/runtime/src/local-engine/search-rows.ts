/** The results of a search on the hub as the clients show them: one row per model, whoever packed it. */

import { listedModel, listedRows } from "../models/models-dev-model-list.js";
import { templateAbilities } from "../models/template-variables.js";
import { asNonEmptyString } from "../utils/unknown-record.js";
import type { HubModel } from "./hub-library.js";
import { makerOf, nameOf, onlyPacks, ownerOf } from "./hub-names.js";
import { leastMemoryMiB } from "./local-library-rows.js";
import type { LocalPacking, LocalSearchRow } from "./local-library-types.js";
import { modelTitle } from "./model-title.js";

/** The most used ones; behind them come copies hardly anybody takes.
 * @provenance design */
const PACKINGS = 6;

/** Judged by the number of weights alone. Up to half of them may be a table on the disk. */
function fitOfWeights(weights: number, budgetMiB: number): LocalSearchRow["fit"] {
  const leastMiB = leastMemoryMiB(weights);
  if (!leastMiB) return undefined;
  if (leastMiB <= budgetMiB) return "fits";
  return leastMiB / 2 > budgetMiB ? "tooLarge" : undefined;
}

const packing = ({ repo, downloads, likes, gated, updatedAt }: HubModel): LocalPacking => ({
  repo,
  packer: ownerOf(repo),
  downloads,
  likes,
  gated,
  ...(updatedAt ? { updatedAt } : {})
});

/** What the public list says about this very model; relatives do not count. */
function listedFacts(repo: string) {
  const listed = listedModel([nameOf(repo)]);
  if (!listed?.exact) return undefined;
  const row = listedRows().get(listed.model.canonicalId);
  return {
    capabilities: listed.model.capabilities,
    contextTokens: listed.model.limits.context,
    description: asNonEmptyString(row?.description),
    releasedAt: asNonEmptyString(row?.release_date),
    parameters: typeof row?.parameters === "number" ? row.parameters : undefined
  };
}

function searchRow(packed: readonly HubModel[], budgetMiB: number): LocalSearchRow {
  const model = packed[0]!;
  const listed = listedFacts(model.repo);
  // The template inside the file decides what works here; the list speaks where the hub did not read it.
  const abilities = model.chatTemplate ? templateAbilities(model.chatTemplate) : undefined;
  const parameters = model.weights ?? listed?.parameters;
  const fit = fitOfWeights(parameters ?? 0, budgetMiB);
  const contextTokens = model.contextTokens ?? listed?.contextTokens;
  const releasedAt = listed?.releasedAt ?? model.createdAt;
  return {
    repo: model.repo,
    name: modelTitle(model.repo),
    maker: makerOf(model.repo, [model.baseModel]),
    images: packed.some(({ images }) => images) || listed?.capabilities.vision === true,
    tools: abilities?.tools ?? listed?.capabilities.tool_call ?? false,
    thinking: (abilities?.thinking || listed?.capabilities.reasoning) ?? false,
    ...(listed?.description ? { description: listed.description } : {}),
    ...(releasedAt ? { releasedAt } : {}),
    ...(parameters ? { parameters } : {}),
    ...(model.architecture ? { architecture: model.architecture } : {}),
    ...(contextTokens ? { contextTokens } : {}),
    ...(model.license ? { license: model.license } : {}),
    ...(fit ? { fit } : {}),
    packings: packed.slice(0, PACKINGS).map(packing)
  };
}

/** `first`: the repository asked for by name leads its row, however often others are used. */
export function searchRows(
  models: readonly HubModel[],
  budgetMiB: number,
  first?: string
): LocalSearchRow[] {
  const rows = new Map<string, HubModel[]>();
  for (const model of models) {
    const { repo, baseModel } = model;
    // Some packings name another base or none at all; a listed model is known by its name as well.
    const listed = listedModel([nameOf(repo)]);
    const key = (
      listed?.exact ? listed.model.canonicalId : onlyPacks(repo, baseModel) ? baseModel : repo
    ).toLowerCase();
    const row = rows.get(key) ?? [];
    if (repo.toLowerCase() === first?.toLowerCase()) row.unshift(model);
    else row.push(model);
    rows.set(key, row);
  }
  return [...rows.values()].map((packed) => searchRow(packed, budgetMiB));
}
