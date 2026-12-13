/**
 * Served-id → catalog-id refs.
 *
 * A local alias is not a family guess. The provider config points that id at
 * an official model record (`ref`), and limits / tool shape / modalities come
 * from the record.
 * The record is the runtime catalog row or the models.dev entry. This module
 * only stores the pointer (and which ids a served id stands for,
 * `modelIdentityTargets`). Live context and vision-serving evidence still
 * override the record.
 */

import { credibleTokens } from "./serving-metadata-probe.js";
import { getObservedServedModel } from "./serving-model-registry.js";

const refs = new Map<string, string>();

export type ModelIdentityRefs = Readonly<Record<string, string>>;

export function resetModelIdentityRefs(): void {
  refs.clear();
  declared.clear();
}

/** Replace the process ref table. Empty or missing targets are dropped. */
export function setModelIdentityRefs(table: ModelIdentityRefs | undefined): void {
  refs.clear();
  if (!table) return;
  for (const [alias, target] of Object.entries(table)) {
    const servedId = alias.trim();
    const catalogId = target.trim();
    if (!servedId || !catalogId || servedId === catalogId) continue;
    refs.set(servedId, catalogId);
  }
}

export function getModelIdentityRefs(): ModelIdentityRefs {
  return Object.fromEntries(refs);
}

/**
 * What a user or a provider's settings declare about a served model: the
 * model it stands for (`ref`) and its limits. The opencode / codex knob
 * (`limit.context`, `model_context_window`) — for a model no catalog knows,
 * or a server that serves less than the catalog says.
 */
export interface DeclaredModelOverride {
  ref?: string;
  contextTokens?: number;
  outputTokens?: number;
}

/**
 * One table per source, replaced whole whenever that source re-declares:
 * `settings` (per-model overrides on the checked models in Providers) and a
 * provider's own field (Azure `deployment=model`). Keys are the served id, or
 * `provider\0model` for an entry bound to one provider. The settings source
 * outranks provider declarations; the selection file's refs outrank both.
 */
const declared = new Map<string, ReadonlyMap<string, DeclaredModelOverride>>();
const SETTINGS_SOURCE = "settings";

export function setDeclaredModelOverrides(
  source: string,
  table: Readonly<Record<string, DeclaredModelOverride>>
): void {
  const entries: Array<[string, DeclaredModelOverride]> = [];
  for (const [key, raw] of Object.entries(table)) {
    const servedKey = key.trim();
    const override = cleanOverride(servedKey, raw);
    if (servedKey && override) entries.push([servedKey, override]);
  }
  if (entries.length === 0) declared.delete(source);
  else declared.set(source, new Map(entries));
}

export function setDeclaredModelRefs(source: string, table: ModelIdentityRefs): void {
  setDeclaredModelOverrides(
    source,
    Object.fromEntries(Object.entries(table).map(([alias, ref]) => [alias, { ref }]))
  );
}

/** Settings-key for an override bound to one provider. */
export function declaredOverrideKey(provider: string, modelId: string): string {
  return `${provider.trim()}\0${modelId.trim()}`;
}

/**
 * The declared override for a served id, fields merged by precedence (user
 * settings first). A provider-bound entry wins over a bare-id one.
 */
export function declaredModelOverride(
  modelId: string,
  provider?: string
): DeclaredModelOverride | undefined {
  const servedId = modelId.trim();
  if (!servedId) return undefined;
  const keys = provider ? [declaredOverrideKey(provider, servedId), servedId] : [servedId];
  const sources = [...declared.keys()].sort(
    (a, b) => Number(b === SETTINGS_SOURCE) - Number(a === SETTINGS_SOURCE)
  );
  let merged: DeclaredModelOverride | undefined;
  for (const source of sources) {
    const table = declared.get(source)!;
    for (const key of keys) {
      const entry = table.get(key);
      if (entry) merged = { ...entry, ...(merged ?? {}) };
    }
  }
  return merged;
}

function cleanOverride(
  servedId: string,
  raw: DeclaredModelOverride | undefined
): DeclaredModelOverride | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const ref = typeof raw.ref === "string" ? raw.ref.trim() : "";
  const bareId = servedId.split("\0").pop() ?? servedId;
  const contextTokens = credibleTokens(raw.contextTokens);
  const outputTokens = credibleTokens(raw.outputTokens);
  const override: DeclaredModelOverride = {
    ...(ref && ref !== bareId ? { ref } : {}),
    ...(contextTokens ? { contextTokens } : {}),
    ...(outputTokens ? { outputTokens } : {})
  };
  return Object.keys(override).length > 0 ? override : undefined;
}

/**
 * Catalog id this served alias points at, if the user (selection file,
 * settings) or a provider's settings declared one. The served id itself is not
 * rewritten.
 */
export function modelIdentityRefTarget(modelId: string, provider?: string): string | undefined {
  const servedId = modelId.trim();
  if (!servedId) return undefined;
  return refs.get(servedId) ?? declaredModelOverride(servedId, provider)?.ref;
}

/**
 * Catalog ids a served id stands for, strongest first: the declared ref, then
 * the model the hosted endpoint reported running (an Azure deployment name or
 * relay alias), then that report and the requested id without their snapshot
 * date — catalogs key `gpt-4o`, while servers answer, and users pick, a dated
 * snapshot id. Callers try the served id itself first; these only fill in what
 * it does not name.
 */
export function modelIdentityTargets(modelId: string, endpointUrl?: string): string[] {
  const observed = getObservedServedModel(endpointUrl, modelId);
  const undated = observed === undefined ? undefined : withoutSnapshotDate(observed);
  const targets = [
    modelIdentityRefTarget(modelId),
    observed,
    undated,
    withoutSnapshotDate(modelId.trim())
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
  return [...new Set(targets)].filter((target) => target !== modelId.trim());
}

/**
 * The id family-specific wire rules read (GPT-5 reasoning contract, Responses
 * routing, per-family parameter overrides): the declared model, else the
 * model the hosted endpoint reported without its snapshot date, else the
 * served id. For a real model id the report names the same model, so only an
 * alias changes what the rules see. The request itself still sends the served
 * id.
 */
export function modelWireFamilyId(modelId: string, endpointUrl?: string): string {
  const observed = getObservedServedModel(endpointUrl, modelId);
  return (
    modelIdentityRefTarget(modelId) ??
    (observed === undefined ? undefined : withoutSnapshotDate(observed)) ??
    modelId
  );
}

/** `gpt-4o-<yyyy-mm-dd>` → `gpt-4o`: catalogs and family rules key the undated id. */
function withoutSnapshotDate(modelId: string): string {
  return modelId.replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

// Router / OpenAI model-line parsing shared by the model catalog and the provider wire.

export type OpenAiChatWireKind = "standard" | "reasoning" | "chat_tuned";

/**
 * Serving hosts that mint `<host>-<upstream-id>` (Databricks FM API
 * `databricks-gpt-5-6-luna`). Slash authors (`openai/gpt-5.6-luna`) are
 * stripped first. Extend this list — do not special-case one model ID.
 */
const SERVING_HOST_MODEL_PREFIXES = ["databricks-"] as const;

/**
 * Strip router/serving prefixes so family classifiers see the upstream id.
 * - OpenRouter / Together: `openai/gpt-5.6-luna` → `gpt-5.6-luna`
 * - Databricks FM API: `databricks-gpt-5-6-luna` → `gpt-5-6-luna`
 */
export function unwrapRoutedModelId(modelId: string): string {
  const id = modelId.trim().toLowerCase();
  const slash = id.indexOf("/");
  let rest = slash > 0 ? id.slice(slash + 1).trim() : id;
  for (const prefix of SERVING_HOST_MODEL_PREFIXES) {
    if (rest.startsWith(prefix)) rest = rest.slice(prefix.length);
  }
  return rest;
}

/** Lower-cased router author of `author/model`, if any. */
export function routedAuthor(modelId: string): string | undefined {
  const slash = modelId.indexOf("/");
  if (slash <= 0) return undefined;
  return modelId.slice(0, slash).trim().toLowerCase();
}

/**
 * First `gpt-<N>` generation on the reasoning Chat Completions contract.
 * @provenance external
 */
const FIRST_GPT_REASONING_GENERATION = 5;

/**
 * Azure's dotless deployment name for `gpt-3.5` (35).
 * @provenance external
 */
const AZURE_DOTLESS_GPT_3_5 = 35;

const OPENAI_MODEL_LINE = /^(?:gpt-(\d+)|(o)(\d+))(?=$|[.\-_/])/;

/** `gpt-5.6-luna` → gpt line, generation 5; `o3-mini` → o line, generation 3. */
function parseOpenAiModelLine(
  id: string
): { line: "gpt" | "o"; generation: number; rest: string } | undefined {
  const match = OPENAI_MODEL_LINE.exec(id);
  if (!match) return undefined;
  const line = match[2] ? "o" : "gpt";
  const generation = Number.parseInt(match[1] ?? match[3] ?? "", 10);
  if (!Number.isFinite(generation) || (line === "o" && generation < 1)) return undefined;
  // Azure spells gpt-3.5 without the dot (`gpt-35-turbo`): generation 3, not 35.
  const dotless = line === "gpt" && generation === AZURE_DOTLESS_GPT_3_5 ? 3 : generation;
  return { line, generation: dotless, rest: id.slice(match[0].length) };
}

/** `gpt-<N>` for N >= 5, chat-tuned variants included. */
export function isOpenAiGptReasoningGeneration(modelId: string): boolean {
  const parsed = parseOpenAiModelLine(unwrapRoutedModelId(modelId));
  return parsed?.line === "gpt" && parsed.generation >= FIRST_GPT_REASONING_GENERATION;
}

/** Any OpenAI-authored GPT / o-series id, whatever its generation. */
export function isOpenAiModelFamily(modelId: string): boolean {
  const id = unwrapRoutedModelId(modelId);
  return /^gpt-\d/.test(id) || parseOpenAiModelLine(id) !== undefined;
}

/** Classify a model ID for OpenAI Chat Completions wire shaping. */
export function resolveOpenAiChatWireKind(modelId: string): OpenAiChatWireKind {
  const parsed = parseOpenAiModelLine(unwrapRoutedModelId(modelId));
  if (!parsed) return "standard";
  if (parsed.line === "o") return "reasoning";
  if (parsed.generation < FIRST_GPT_REASONING_GENERATION) return "standard";
  return /^-chat(?:$|[.\-_/])/.test(parsed.rest) ? "chat_tuned" : "reasoning";
}

export function isOpenAiReasoningChatModel(modelId: string): boolean {
  return resolveOpenAiChatWireKind(modelId) === "reasoning";
}
