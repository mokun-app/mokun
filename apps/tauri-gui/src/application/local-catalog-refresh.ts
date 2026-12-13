/**
 * Which providers an opened Providers page or model picker re-lists: a local or self-hosted server the
 * runtime last found unreachable (or unchecked), so one that came up reads as reachable without "Fetch
 * models". A provider is asked at most once per interval; only an open triggers it, never a status change,
 * so there is no loop.
 */

import type { ProviderCatalogStatusRow } from "../domain/provider-catalog-status.js";

/** @provenance design the picker and the Providers page are opened far more often than a server flaps */
export const LOCAL_CATALOG_REFRESH_INTERVAL_MS = 30_000;

export interface LocalCatalogRefreshGate {
  /** The provider ids to re-list now; each is marked asked. */
  due(
    rows: ReadonlyArray<ProviderCatalogStatusRow>,
    isLocal: (providerId: string) => boolean,
    now?: number
  ): string[];
}

export function createLocalCatalogRefreshGate(
  minIntervalMs: number = LOCAL_CATALOG_REFRESH_INTERVAL_MS
): LocalCatalogRefreshGate {
  const last = new Map<string, number>();
  return {
    due(rows, isLocal, now = Date.now()) {
      const ids = rows
        .filter(
          (row) =>
            row.state !== "ok" && (isLocal(row.provider) || row.provider.startsWith("custom"))
        )
        .map((row) => row.provider)
        .filter((id) => {
          const asked = last.get(id);
          return asked === undefined || now - asked >= minIntervalMs;
        });
      for (const id of ids) last.set(id, now);
      return ids;
    }
  };
}
