/**
 * Per-provider model catalog for the Providers Models card (Swift
 * `ProvidersViewModel.fetchModels`): fetched when the editing provider
 * changes, refreshable on demand, and seeded by a successful connection test.
 * An empty fetch keeps the previous catalog; the caller falls back to the
 * runtime's `availableModels` while none is cached.
 */

import { useEffect, useRef, useState } from "react";
import type { ProviderEntry } from "./provider-catalog.js";
import type { ProviderModelsResult } from "./provider-settings-model.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export interface ProviderModelsState {
  /** Cached catalog for `providerId`, or undefined when none was fetched. */
  catalogFor: (providerId: string) => string[] | undefined;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  /** Adopts models reported by a successful connection test. */
  adopt: (providerId: string, models: string[]) => void;
  clearError: () => void;
  clearCatalogs: () => void;
}

/** The servers Mokun knows to serve a model on this machine (Swift `AppSettings.isLocalServingProvider`). */
const LOCAL_SERVING_PROVIDERS: ReadonlySet<string> = new Set(["lmstudio", "ollama", "llamacpp"]);

type Setter<T> = (update: T | ((previous: T) => T)) => void;

/** A non-empty fetch replaces the provider's catalog; the error always updates. */
function applyResult(
  id: string,
  result: ProviderModelsResult,
  setCatalogs: Setter<Record<string, string[]>>,
  setError: Setter<string | null>
): void {
  if (result.models.length > 0) {
    setCatalogs((previous) => ({ ...previous, [id]: result.models }));
  }
  setError(result.error ?? null);
}

function message(err: unknown): string {
  return unknownErrorMessage(err);
}

/**
 * `selected` is the provider entry object, not its id: a relabelled or
 * re-listed entry refetches, exactly like the pre-extraction effect. A custom
 * local server that is not the chosen provider is only contacted by Refresh:
 * opening its card must not probe a server nobody set up. The three known
 * local servers (Swift `isLocalServingProvider`) are listed quietly on open:
 * a non-empty answer fills the available list (which models are enabled stays
 * the user's choice), an empty or failed one shows nothing.
 */
export function useProviderModels(
  actions: { getModels: (provider?: string) => Promise<ProviderModelsResult> },
  selected: Pick<ProviderEntry, "id" | "isLocal" | "isActive"> | null
): ProviderModelsState {
  const [catalogs, setCatalogs] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The selected entry is a new object on every list load; the effect follows what it reads.
  const getModels = useRef(actions.getModels);
  getModels.current = actions.getModels;
  const selectedId = selected?.id ?? null;
  const dormantLocal = selected ? selected.isLocal && !selected.isActive : false;

  useEffect(() => {
    if (selectedId === null) return;
    const providerId = selectedId;
    let cancelled = false;
    if (dormantLocal) {
      if (!LOCAL_SERVING_PROVIDERS.has(providerId)) return;
      void getModels
        .current(providerId)
        .then((result) => {
          if (cancelled || result.models.length === 0) return;
          setCatalogs((previous) =>
            previous[providerId] ? previous : { ...previous, [providerId]: result.models }
          );
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    setError(null);
    void getModels
      .current(providerId)
      .then((result) => {
        if (!cancelled) applyResult(providerId, result, setCatalogs, setError);
      })
      .catch((err) => {
        if (!cancelled) setError(message(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, dormantLocal]);

  return {
    catalogFor: (id) => catalogs[id],
    loading,
    error,
    refresh: () => {
      if (!selected) return;
      const providerId = selected.id;
      setLoading(true);
      setError(null);
      void actions
        .getModels(providerId)
        .then((result) => applyResult(providerId, result, setCatalogs, setError))
        .catch((err) => setError(message(err)))
        .finally(() => setLoading(false));
    },
    adopt: (id, models) => {
      setCatalogs((previous) => ({ ...previous, [id]: models }));
      setError(null);
    },
    clearError: () => setError(null),
    clearCatalogs: () => setCatalogs({})
  };
}
