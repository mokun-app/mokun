/**
 * Hugging Face lookup for a model id the local catalog does not name.
 *
 * A served alias or a new repo is not assumed to be a tiny text-only model.
 * The Hub record (repo id, model_type, context length) is cached and the
 * existing catalog matcher decides whether that record is a known family.
 * A miss stays on the capable unknown profile; the live server still owns
 * the real context window.
 */

export interface HuggingFaceModelCard {
  id: string;
  contextTokens?: number;
  modelType?: string;
}

const cache = new Map<string, HuggingFaceModelCard | null>();

const HF_API = "https://huggingface.co/api/models";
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
    config?: { model_type?: unknown; max_position_embeddings?: unknown };
  };
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return undefined;
  const modelType =
    typeof record.config?.model_type === "string" ? record.config.model_type.trim() : undefined;
  const contextTokens = positiveContext(record.config?.max_position_embeddings);
  return {
    id,
    ...(modelType ? { modelType } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {})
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
    const card = key.includes("/")
      ? await fetchCard(fetchImpl, `${HF_API}/${encodeRepo(key)}`, controller.signal)
      : await fetchSearch(fetchImpl, key, controller.signal);
    cache.set(key, card ?? null);
    return card;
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
