/**
 * Hugging Face lookup for a model id the local catalog does not name.
 *
 * A served alias or a new repo is not assumed to be a tiny text-only model.
 * The Hub record (repo id, model_type, context length) is cached and the
 * existing catalog matcher decides whether that record is a known family.
 * A miss stays on the capable unknown profile; the live server still owns
 * the real context window.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { hubRepoOf, weightsNameOf } from "./weights-name.js";

export interface HuggingFaceModelCard {
  id: string;
  contextTokens?: number;
  modelType?: string;
  /** Repos these weights were quantized, tuned or merged from. */
  baseModels?: string[];
  /** The Hub task takes images. */
  vision?: boolean;
}

const cache = new Map<string, HuggingFaceModelCard | null>();

const HF_API = "https://huggingface.co/api/models";
/** Hub tasks (`pipeline_tag`) whose models read images beside text. */
const IMAGE_INPUT_TASKS: ReadonlySet<string> = new Set(["image-text-to-text", "any-to-any"]);
/** `base_model:org/name` or `base_model:quantized:org/name` in a repo's tags. */
const BASE_MODEL_TAG = /^base_model:(?:[a-z_]+:)?([^:/]+\/[^:/]+)$/;
const LOOKUP_TIMEOUT_MS = 4_000;

export function resetHuggingFaceModelCache(): void {
  cache.clear();
}

export function cachedHuggingFaceModel(modelId: string): HuggingFaceModelCard | null | undefined {
  return cache.get(modelId.trim());
}

export function parseHuggingFaceModelPayload(body: unknown): HuggingFaceModelCard | undefined {
  if (!body || typeof body !== "object") return undefined;
  const record = body as {
    id?: unknown;
    modelId?: unknown;
    pipeline_tag?: unknown;
    tags?: unknown;
    gguf?: { context_length?: unknown };
    config?: { model_type?: unknown; max_position_embeddings?: unknown };
  };
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return undefined;
  const modelType =
    typeof record.config?.model_type === "string" ? record.config.model_type.trim() : undefined;
  const contextTokens =
    positiveContext(record.config?.max_position_embeddings) ??
    positiveContext(record.gguf?.context_length);
  const tags = Array.isArray(record.tags) ? record.tags : [];
  const baseModels = tags.flatMap((tag) => {
    const repo = typeof tag === "string" ? BASE_MODEL_TAG.exec(tag)?.[1] : undefined;
    return repo ? [repo] : [];
  });
  const task = typeof record.pipeline_tag === "string" ? record.pipeline_tag : undefined;
  return {
    id,
    ...(modelType ? { modelType } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(baseModels.length > 0 ? { baseModels: [...new Set(baseModels)] } : {}),
    ...(task ? { vision: IMAGE_INPUT_TASKS.has(task) } : {})
  };
}

/**
 * Accept a search row only when its repo id, or its repo name, equals the
 * query and exactly one row does. The first of several hits is not an identity.
 */
export function parseHuggingFaceSearchPayload(
  query: string,
  body: unknown
): HuggingFaceModelCard | undefined {
  if (!Array.isArray(body)) return undefined;
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  const matches: HuggingFaceModelCard[] = [];
  for (const entry of body) {
    const card = parseHuggingFaceModelPayload(entry);
    if (!card) continue;
    const id = card.id.toLowerCase();
    const repoName = id.slice(id.lastIndexOf("/") + 1);
    if (id === needle || repoName === needle) matches.push(card);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

/** One lookup per id. Failures cache as a miss so a down Hub does not stall every turn. */
export async function primeHuggingFaceModel(
  modelId: string,
  fetchImpl: typeof fetch = fetch
): Promise<HuggingFaceModelCard | undefined> {
  const key = modelId.trim();
  if (!key || key.length > 240) return undefined;
  const cached = cache.get(key);
  if (cached !== undefined) return cached ?? undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  timer.unref?.();
  try {
    const repo = hubRepoOf(key);
    const card = repo
      ? await fetchCard(fetchImpl, `${HF_API}/${encodeRepo(repo)}`, controller.signal)
      : await fetchSearch(fetchImpl, weightsNameOf(key), controller.signal);
    const described = card && (await withConfiguredContext(fetchImpl, card, controller.signal));
    cache.set(key, described ?? null);
    return described;
  } catch {
    cache.set(key, null);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function encodeRepo(id: string): string {
  return id
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

async function fetchCard(
  fetchImpl: typeof fetch,
  url: string,
  signal: AbortSignal
): Promise<HuggingFaceModelCard | undefined> {
  const response = await fetchImpl(url, { signal, headers: { accept: "application/json" } });
  if (!response.ok) return undefined;
  return parseHuggingFaceModelPayload(await response.json());
}

/** The Hub record omits the window of an unquantized repo; its `config.json` has it. */
async function withConfiguredContext(
  fetchImpl: typeof fetch,
  card: HuggingFaceModelCard,
  signal: AbortSignal
): Promise<HuggingFaceModelCard> {
  if (card.contextTokens !== undefined) return card;
  const url = `https://huggingface.co/${encodeRepo(card.id)}/resolve/main/config.json`;
  try {
    const response = await fetchImpl(url, { signal, headers: { accept: "application/json" } });
    if (!response.ok) return card;
    const config = asRecord(await response.json());
    const contextTokens =
      positiveContext(config?.max_position_embeddings) ??
      positiveContext(asRecord(config?.text_config)?.max_position_embeddings);
    return contextTokens === undefined ? card : { ...card, contextTokens };
  } catch (error) {
    noteSuppressedError("huggingface-model-identity.config", error, "probe");
    return card;
  }
}

async function fetchSearch(
  fetchImpl: typeof fetch,
  modelId: string,
  signal: AbortSignal
): Promise<HuggingFaceModelCard | undefined> {
  const url = `${HF_API}?search=${encodeURIComponent(modelId)}&limit=5`;
  const response = await fetchImpl(url, { signal, headers: { accept: "application/json" } });
  if (!response.ok) return undefined;
  return parseHuggingFaceSearchPayload(modelId, await response.json());
}

function positiveContext(value: unknown): number | undefined {
  const numeric =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(numeric)) return undefined;
  const floored = Math.floor(numeric);
  return floored >= 1024 ? floored : undefined;
}
