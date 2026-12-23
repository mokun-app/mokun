/**
 * What is known about a model by its name: window, output, images, tools,
 * thinking, sampling. The one source is models.dev's list of the models
 * themselves (one record per model, with a link to its weights), joined with
 * the sampling each maker publishes in `generation_config.json` and the size of
 * the weights. Nothing here
 * is written by hand: `npm run models-dev:snapshot` builds the bundled copy,
 * and a running Mokun refreshes the list whole, so no model name leaves the
 * machine.
 */
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { modelsDevRecord, type ModelsDevModel } from "./models-dev-catalog.js";
import bundledSnapshot from "./models-dev-snapshot.json" with { type: "json" };
import {
  lastModelsDevFile,
  loadModelsDevFile,
  type ModelsDevFileOptions
} from "./models-dev-store.js";
import { hubRepoOf, weightsNameOf } from "./weights-name.js";

const LIST_URL = "https://models.dev/models.json";

const HUB_URL = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)/i;

export interface ListedModel {
  model: ModelsDevModel;
  /** False when only relatives of the name are listed and `model` holds what they share. */
  exact: boolean;
}

interface ModelIndex {
  source: unknown;
  /** As listed, with what the bundled copy joined in. */
  rows: Map<string, Record<string, unknown>>;
  /** By weights name and by Hub repo, lower case. */
  byName: Map<string, ModelsDevModel>;
  /** By each leading part of a name (`nameParts`), the models that start with it. */
  byPrefix: Map<string, ModelsDevModel[]>;
  /** By the whole name as `nameParts`. */
  byParts: Map<string, ModelsDevModel>;
  answers: Map<string, ListedModel | undefined>;
}

/**
 * A name cut into words and numbers, so `qwen3.6:35b` and `Qwen3.6-35B` read
 * the same and `9b` never starts `9bis`.
 */
function nameParts(name: string): string[] {
  return name.toLowerCase().match(/\d+(?:\.\d+)*|\p{L}+/gu) ?? [];
}

/** Hugging Face repositories a listed model's weights are in. */
export function hubReposOf(row: Record<string, unknown>): string[] {
  const weights = Array.isArray(row.weights) ? row.weights : [];
  return weights.flatMap((entry) => {
    const repo = HUB_URL.exec(asNonEmptyString(asRecord(entry)?.url) ?? "")?.[1];
    return repo ? [repo] : [];
  });
}

function buildIndex(source: unknown, bundled: Record<string, unknown> | undefined): ModelIndex {
  const index: ModelIndex = {
    source,
    rows: new Map(),
    byName: new Map(),
    byPrefix: new Map(),
    byParts: new Map(),
    answers: new Map()
  };
  const linked: Array<[name: string, model: ModelsDevModel]> = [];
  for (const [key, value] of Object.entries(asRecord(source) ?? {})) {
    const row = asRecord(value);
    if (!row) continue;
    // The live list has neither; the bundled copy joined them in.
    const joined = asRecord(bundled?.[key]);
    const sampling = row.sampling ?? joined?.sampling;
    const parameters = row.parameters ?? joined?.parameters;
    index.rows.set(key, { ...row, parameters });
    const model = modelsDevRecord(key, { ...row, sampling });
    addName(index, baseName(key), model);
    linked.push(
      ...hubReposOf(row).map((repo): [string, ModelsDevModel] => [repo.toLowerCase(), model])
    );
  }
  // A download carries the repo's name, which need not be the listed one. A
  // model's own name goes first: hosted variants link the weights they run.
  for (const [repo, model] of linked) {
    addOnce(index.byName, repo, model);
    addName(index, baseName(repo), model);
  }
  return index;
}

function baseName(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1).toLowerCase();
}

function addOnce(map: Map<string, ModelsDevModel>, name: string, model: ModelsDevModel): void {
  if (!map.has(name)) map.set(name, model);
}

function addName(index: ModelIndex, name: string, model: ModelsDevModel): void {
  addOnce(index.byName, name, model);
  const parts = nameParts(name);
  for (let length = 1; length <= parts.length; length += 1) {
    const prefix = parts.slice(0, length).join(" ");
    const known = index.byPrefix.get(prefix) ?? [];
    if (!known.includes(model)) index.byPrefix.set(prefix, [...known, model]);
  }
  addOnce(index.byParts, parts.join(" "), model);
}

let current: ModelIndex | undefined;

function currentIndex(): ModelIndex {
  const bundled = asRecord((bundledSnapshot as { models?: unknown } | undefined)?.models);
  const source = lastModelsDevFile(LIST_URL) ?? bundled;
  if (!current || current.source !== source) current = buildIndex(source, bundled);
  return current;
}

function findExact(index: ModelIndex, id: string): ModelsDevModel | undefined {
  const repo = hubRepoOf(id)?.toLowerCase();
  return (
    (repo ? index.byName.get(repo) : undefined) ??
    index.byName.get(baseName(id.trim())) ??
    index.byName.get(weightsNameOf(id))
  );
}

function smallest(values: ReadonlyArray<number | undefined>): number | undefined {
  const known = values.filter((value): value is number => value !== undefined);
  return known.length > 0 ? Math.min(...known) : undefined;
}

/** What a group of related models has in common: a claim holds only when it holds for all. */
function shared(prefix: string, models: readonly ModelsDevModel[]): ModelsDevModel {
  const [first] = models;
  if (first && models.length === 1) return first;
  const capabilities: ModelsDevModel["capabilities"] = {};
  for (const key of ["tool_call", "vision", "reasoning", "structured_output"] as const) {
    const values = models.map((model) => model.capabilities[key]);
    if (values.every((value) => value !== undefined)) capabilities[key] = values.every(Boolean);
  }
  const context = smallest(models.map((model) => model.limits.context));
  const output = smallest(models.map((model) => model.limits.output));
  const sampling = first?.sampling;
  const sameSampling = models.every(
    (model) => JSON.stringify(model.sampling) === JSON.stringify(sampling)
  );
  return {
    canonicalId: prefix,
    modelId: prefix,
    capabilities,
    modalities: {},
    limits: {
      ...(context === undefined ? {} : { context }),
      ...(output === undefined ? {} : { output })
    },
    ...(sampling && sameSampling ? { sampling } : {}),
    source: "models.dev"
  };
}

/**
 * The closest relatives of an unlisted name. A fine-tune keeps the name of its
 * base and adds its own, so a listed name the id starts with is its base; an
 * alias (`qwen3.6:35b`) leaves parts out, so the listed names it starts are
 * what it can mean. A shared word without a version is no relation.
 */
function findRelatives(index: ModelIndex, id: string): ModelsDevModel | undefined {
  const parts = nameParts(weightsNameOf(id));
  const firstNumber = parts.findIndex((part) => /^\d/.test(part));
  if (firstNumber < 1) return undefined;
  for (let length = parts.length; length > firstNumber; length -= 1) {
    const prefix = parts.slice(0, length).join(" ");
    const models = index.byPrefix.get(prefix);
    if (!models) continue;
    return index.byParts.get(prefix) ?? shared(prefix, models);
  }
  return undefined;
}

/** The list's own records, by key. */
export function listedRows(): ReadonlyMap<string, Record<string, unknown>> {
  return currentIndex().rows;
}

/** What is known about a model called by any of `ids`, strongest name first. */
export function listedModel(ids: readonly string[]): ListedModel | undefined {
  const index = currentIndex();
  const key = ids.join("\0");
  if (index.answers.has(key)) return index.answers.get(key);
  const answer = lookUp(index, ids);
  index.answers.set(key, answer);
  return answer;
}

function lookUp(index: ModelIndex, ids: readonly string[]): ListedModel | undefined {
  for (const id of ids) {
    const model = findExact(index, id);
    if (model) return { model, exact: true };
  }
  for (const id of ids) {
    const model = findRelatives(index, id);
    if (model) return { model, exact: false };
  }
  return undefined;
}

/** Refresh the list when its window passed; a failure keeps the one at hand. */
export async function refreshModelList(options: ModelsDevFileOptions = {}): Promise<void> {
  await loadModelsDevFile(options.url ?? LIST_URL, options);
}
