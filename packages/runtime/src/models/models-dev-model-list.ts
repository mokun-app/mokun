/**
 * models.dev's list of the models themselves. The provider catalog
 * (`models-dev-catalog.ts`) lists an open model once per host, each with that
 * host's limits, so its bare name is ambiguous there; this list has one record
 * per model and links its weights.
 *
 * The bundled copy answers first: a model it knows needs no network. The live
 * list is asked for newer ones, whole, so no model name leaves the machine.
 */
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import {
  parseModelsDevCatalog,
  primeModelsDevRecord,
  rememberModelsDevModel,
  type ModelsDevCatalogOptions,
  type ModelsDevModel
} from "./models-dev-catalog.js";
import bundledSnapshot from "./models-dev-snapshot.json" with { type: "json" };
import { hubRepoOf, weightsNameOf } from "./weights-name.js";

const LIST_URL = "https://models.dev/models.json";

const HUB_URL = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)/i;

type ModelIndex = Record<string, Record<string, unknown>>;

/** Each model under its own name and under the Hub repos of its weights, lower case. */
function indexModelList(body: unknown): ModelIndex {
  const models: ModelIndex = {};
  for (const [key, value] of Object.entries(asRecord(body) ?? {})) {
    const row = asRecord(value);
    if (!row) continue;
    const { id: _id, ...facts } = row;
    const record = { ...facts, base_model: key };
    const weights = Array.isArray(row.weights) ? row.weights : [];
    const repos = weights.flatMap((entry) => {
      const repo = HUB_URL.exec(asNonEmptyString(asRecord(entry)?.url) ?? "")?.[1];
      return repo ? [repo] : [];
    });
    for (const name of [key.slice(key.lastIndexOf("/") + 1), ...repos]) {
      models[name.toLowerCase()] = record;
    }
  }
  return models;
}

/** The index in the shape the catalog parser reads. */
function asCatalog(models: ModelIndex): unknown {
  return { list: { id: "list", models } };
}

let bundled: ModelIndex | undefined;

function bundledIndex(): ModelIndex {
  bundled ??= indexModelList((bundledSnapshot as { models?: unknown } | undefined)?.models);
  return bundled;
}

/** The names a model may be listed under: its repo, then its weights name. */
function listedNames(ids: readonly string[]): string[] {
  const names = ids.flatMap((id) => [hubRepoOf(id)?.toLowerCase(), weightsNameOf(id)]);
  return [...new Set(names.filter((name): name is string => !!name))];
}

export interface ServedModelRef {
  modelId: string;
  provider?: string | undefined;
}

function rememberBundled(served: ServedModelRef, name: string): ModelsDevModel | undefined {
  const model = parseModelsDevCatalog(asCatalog(bundledIndex()), name);
  if (model) rememberModelsDevModel(served.modelId, served.provider, model);
  return model;
}

/** Keep the bundled record of the first id it knows for the served model. */
export function primeBundledModel(
  served: ServedModelRef,
  ids: readonly string[]
): ModelsDevModel | undefined {
  const name = listedNames(ids).find((candidate) => Object.hasOwn(bundledIndex(), candidate));
  return name === undefined ? undefined : rememberBundled(served, name);
}

/** `primeBundledModel`, then the live list for a model newer than this build. */
export async function primeListedModel(
  served: ServedModelRef,
  ids: readonly string[],
  options: ModelsDevCatalogOptions = {}
): Promise<ModelsDevModel | undefined> {
  return (
    primeBundledModel(served, ids) ??
    (await primeModelsDevRecord(served.modelId, served.provider, listedNames(ids), {
      url: LIST_URL,
      adaptBody: (body) => asCatalog(indexModelList(body)),
      ...options
    }))
  );
}

/**
 * A fine-tune usually keeps the name of the model it was made from and adds
 * its own: the longest listed name it starts with describes its size and
 * modalities more closely than the family row does.
 */
export function primeListedAncestor(
  served: ServedModelRef,
  ids: readonly string[]
): ModelsDevModel | undefined {
  const names = listedNames(ids);
  const ancestors = Object.keys(bundledIndex()).filter((listed) =>
    names.some((name) => name.startsWith(`${listed}-`))
  );
  const nearest = ancestors.sort((a, b) => b.length - a.length)[0];
  return nearest === undefined ? undefined : rememberBundled(served, nearest);
}
