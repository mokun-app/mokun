/**
 * Small, fail-open client for the public models.dev catalog.
 *
 * The catalog is reference metadata only. Callers must keep live serving
 * evidence (for example the provider's current context window) authoritative.
 */
import { asRecord } from "../utils/unknown-record.js";
import { modelIdentityTargets } from "./model-identity.js";
import bundledSnapshot from "./models-dev-snapshot.json" with { type: "json" };
import {
  lastModelsDevFile,
  loadModelsDevFile,
  MODELS_DEV_TTL_MS,
  resetModelsDevStore,
  type ModelsDevFileOptions
} from "./models-dev-store.js";
import { parseModelsDevCatalog, type ModelsDevModel } from "./models-dev-record.js";

export type ModelsDevCatalogOptions = ModelsDevFileOptions;

const DEFAULT_URL = "https://models.dev/api.json";

/**
 * `retryAt` marks a miss: one no live body confirmed (no body at all, or only
 * the snapshot / a stale last-known-good body because the fetch failed)
 * expires with the body fetch's cooldown, one a live body confirmed with the
 * catalog's own TTL, so a model the catalog adds later is found. A hit, which
 * is a usable value, carries none.
 */
type ResolvedEntry = { model: ModelsDevModel | null; retryAt?: number };
const resolvedModelCache = new Map<string, ResolvedEntry>();

/** The ids a provider offers by the last file at hand, for when its own listing cannot be reached. */
export function modelsDevProviderModelIds(providerId: string): string[] {
  const file = asRecord(lastModelsDevFile(DEFAULT_URL) ?? bundledSnapshot);
  const provider = asRecord(
    (asRecord(file?.providers) ?? file)?.[modelsDevProviderKey(providerId)]
  );
  return Object.keys(asRecord(provider?.models) ?? {});
}

/** Drop all process-cached payloads; useful for tests and explicit refreshes. */
export function resetModelsDevCatalogCache(): void {
  resetModelsDevStore();
  resolvedModelCache.clear();
}

function resolvedKey(modelId: string, providerId?: string): string {
  return `${providerId?.trim() ?? ""}::${modelId.trim()}`;
}

/** Cached-only lookup for synchronous request assembly. */
export function cachedModelsDevModel(
  modelId: string,
  providerId?: string
): ModelsDevModel | null | undefined {
  return resolvedModelCache.get(resolvedKey(modelId, providerId))?.model;
}

/**
 * True when no prime ran for this pick yet, or the last one found no model
 * and its cooldown (unreachable catalog) or the catalog TTL (not listed) has
 * passed.
 */
export function modelsDevNeedsPriming(
  modelId: string,
  providerId?: string,
  now: () => number = Date.now
): boolean {
  const entry = resolvedModelCache.get(resolvedKey(modelId, providerId));
  return !entry || (entry.retryAt !== undefined && entry.retryAt <= now());
}

interface CatalogLookup {
  model?: ModelsDevModel | undefined;
  /** False for a miss that no live body confirmed: the fetch failed and only a fallback body (or none) was asked. */
  settled: boolean;
  /** When an unsettled lookup may fetch again. */
  retryAt: number;
}

/**
 * A miss in a file no live answer backs is not settled. The public catalog
 * then falls back to the snapshot shipped with the runtime
 * (`npm run models-dev:snapshot`), so an offline first start still knows a
 * hosted model's window instead of planning it at the 65 536 default.
 */
async function lookupCatalog(
  modelId: string,
  options: ModelsDevCatalogOptions
): Promise<CatalogLookup> {
  const url = (options.url ?? DEFAULT_URL).trim();
  const file = await loadModelsDevFile(url, options);
  const body = file.body ?? (url === DEFAULT_URL ? bundledSnapshot : undefined);
  const model = parseModelsDevCatalog(body, modelId);
  return { model, settled: file.live || model !== undefined, retryAt: file.retryAt };
}

/**
 * Fetches at most once per cache window (concurrent calls share one request).
 * A failed refresh returns the last known good payload and suppresses retries
 * for a short cooldown, so a catalog outage does not add work to every turn.
 */
export async function getModelsDevModel(
  modelId: string,
  options: ModelsDevCatalogOptions = {}
): Promise<ModelsDevModel | undefined> {
  return (await lookupCatalog(modelId, options)).model;
}

/**
 * Mokun provider ids whose models.dev provider key differs. Without the right
 * key only the bare id is looked up, and ids several hosts serve (open-weight
 * repos on Together) are ambiguous there — measured 6/29 Together models
 * resolved unmapped vs 29/29 mapped (api.json).
 */
const MODELS_DEV_PROVIDER_KEYS: Readonly<Record<string, string>> = {
  gemini: "google",
  together: "togetherai",
  fireworks: "fireworks-ai",
  novita: "novita-ai",
  moonshot: "moonshotai",
  dashscope: "alibaba",
  opencodego: "opencode-go",
  chatgpt: "openai"
};

/** Hosted providers models.dev has no catalog for: no snapshot entry, no lookup key. */
export const MODELS_DEV_UNLISTED_PROVIDERS: ReadonlySet<string> = new Set(["sambanova"]);

/** models.dev provider key for a Mokun provider id. */
export function modelsDevProviderKey(providerId: string): string {
  return MODELS_DEV_PROVIDER_KEYS[providerId] ?? providerId;
}

/**
 * Prime a provider-qualified id first, then accept an unqualified id only when
 * the catalog says it is unique. Both queries share the same downloaded body.
 * A served id the catalog does not know (Azure deployment, proxy alias) is
 * looked up through the catalog ids it stands for (`modelIdentityTargets`).
 * The cache stays keyed by Mokun's provider id and the SERVED id (what
 * `cachedModelsDevModel` reads), so every consumer sees the target's record.
 */
export async function primeModelsDevModel(
  modelId: string,
  providerId?: string,
  options: ModelsDevCatalogOptions = {},
  endpointUrl?: string
): Promise<ModelsDevModel | undefined> {
  const id = modelId.trim();
  const provider = providerId?.trim();
  if (!id) return undefined;
  const catalogProvider = provider ? modelsDevProviderKey(provider) : undefined;
  let lookup: CatalogLookup = { settled: false, retryAt: 0 };
  for (const name of [id, ...modelIdentityTargets(id, endpointUrl)]) {
    lookup = await lookupModelsDevId(name, catalogProvider, options);
    if (lookup.model) break;
  }
  const now = options.now ?? Date.now;
  const missRetryAt = lookup.settled
    ? now() + Math.max(1_000, options.ttlMs ?? MODELS_DEV_TTL_MS)
    : lookup.retryAt;
  resolvedModelCache.set(resolvedKey(id, provider), {
    model: lookup.model ?? null,
    ...(lookup.model ? {} : { retryAt: missRetryAt })
  });
  return lookup.model;
}

async function lookupModelsDevId(
  id: string,
  catalogProvider: string | undefined,
  options: ModelsDevCatalogOptions
): Promise<CatalogLookup> {
  const qualified =
    catalogProvider && !id.startsWith(`${catalogProvider}/`)
      ? `${catalogProvider}/${id}`
      : undefined;
  const first = qualified ? await lookupCatalog(qualified, options) : undefined;
  return first?.model ? first : lookupCatalog(id, options);
}
