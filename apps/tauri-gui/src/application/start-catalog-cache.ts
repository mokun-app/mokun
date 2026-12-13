/**
 * The model catalog and thinking levels the app last read from a runtime, kept
 * on this computer for the Code start view, which opens before any runtime
 * exists. Display data only: the runtime's settings stay the truth, and the
 * pick made from this copy is applied there once the folder's runtime is up.
 */

import type { ProviderModelOption } from "../features/providers/model-catalog.js";
import { isRecord } from "../domain/is-record.js";
import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

const KEY = "mokun.startCatalog";

export interface StartCatalog {
  modelOptions: ProviderModelOption[];
  activeModel: string | null;
  activeProvider: string | null;
  availableModels: string[];
  thinkingVariants: Array<{ id: string; label: string }>;
  thinkingMode: string | null;
  showTokenCounts: boolean;
}

interface CatalogSource {
  modelOptions?: ReadonlyArray<ProviderModelOption> | undefined;
  activeModel?: string | null | undefined;
  activeProvider?: string | null | undefined;
  availableModels?: ReadonlyArray<string> | undefined;
  thinkingVariants?: ReadonlyArray<{ id: string; label: string }> | undefined;
  thinkingMode?: string | null | undefined;
  showTokenCounts?: boolean | undefined;
}

export function cacheStartCatalog(
  source: CatalogSource,
  storage: StorageLike | null = defaultStorage()
): void {
  const catalog: StartCatalog = {
    modelOptions: [...(source.modelOptions ?? [])],
    activeModel: source.activeModel ?? null,
    activeProvider: source.activeProvider ?? null,
    availableModels: [...(source.availableModels ?? [])],
    thinkingVariants: [...(source.thinkingVariants ?? [])],
    thinkingMode: source.thinkingMode ?? null,
    showTokenCounts: source.showTokenCounts ?? true
  };
  try {
    writeJson(storage, KEY, catalog);
  } catch {
    // A full or blocked store only leaves the Code start view without a model list.
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * One cached model with the names and facts it was shown with. Whether it is loaded or paused
 * is live state, not kept: the start view's copy would be stale.
 */
function cachedOption(entry: unknown): ProviderModelOption[] {
  if (!isRecord(entry) || typeof entry.provider !== "string" || typeof entry.model !== "string") {
    return [];
  }
  return [
    {
      provider: entry.provider,
      model: entry.model,
      ...(typeof entry.providerLabel === "string" ? { providerLabel: entry.providerLabel } : {}),
      ...(typeof entry.displayName === "string" ? { displayName: entry.displayName } : {}),
      ...(typeof entry.contextTokens === "number" ? { contextTokens: entry.contextTokens } : {}),
      ...(entry.hosting === "local" || entry.hosting === "hosted" ? { hosting: entry.hosting } : {})
    }
  ];
}

/** The last cached catalog; null when none was saved or it is unreadable. */
export function readStartCatalog(
  storage: StorageLike | null = defaultStorage()
): StartCatalog | null {
  try {
    const raw = readJson<unknown>(storage, KEY);
    if (!isRecord(raw) || !Array.isArray(raw.modelOptions)) return null;
    const modelOptions = raw.modelOptions.flatMap(cachedOption);
    const levels = Array.isArray(raw.thinkingVariants)
      ? raw.thinkingVariants.flatMap((entry) =>
          isRecord(entry) && typeof entry.id === "string" && typeof entry.label === "string"
            ? [{ id: entry.id, label: entry.label }]
            : []
        )
      : [];
    return {
      modelOptions,
      activeModel: typeof raw.activeModel === "string" ? raw.activeModel : null,
      activeProvider: typeof raw.activeProvider === "string" ? raw.activeProvider : null,
      availableModels: strings(raw.availableModels),
      thinkingVariants: levels,
      thinkingMode: typeof raw.thinkingMode === "string" ? raw.thinkingMode : null,
      showTokenCounts: raw.showTokenCounts !== false
    };
  } catch {
    return null;
  }
}
