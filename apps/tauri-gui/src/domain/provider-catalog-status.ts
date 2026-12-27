/**
 * Per-provider model-catalog reachability — the runtime's full-snapshot
 * `providerCatalogStatus` rows, rendered as-is. A decode that tolerates older
 * runtimes (absent field) and malformed rows; nothing here blocks a feature.
 */

import { isRecord } from "./is-record.js";

export const PROVIDER_CATALOG_STATES = [
  "ok",
  "stale",
  "unreachable",
  "unchecked",
  "notSetUp"
] as const;

export type ProviderCatalogState = (typeof PROVIDER_CATALOG_STATES)[number];

export interface ProviderCatalogStatusRow {
  provider: string;
  isDefault: boolean;
  state: ProviderCatalogState;
  modelCount: number;
  catalogFetchedAt: number | null;
  lastCheckedAt: number | null;
  lastError: string | null;
  nextRetryAt: number | null;
}

function readTimestamp(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readRow(value: unknown): ProviderCatalogStatusRow | null {
  if (!isRecord(value)) return null;
  const { provider, state } = value;
  if (typeof provider !== "string" || provider.length === 0) return null;
  if (!(PROVIDER_CATALOG_STATES as readonly unknown[]).includes(state)) return null;
  return {
    provider,
    isDefault: value.isDefault === true,
    state: state as ProviderCatalogState,
    modelCount:
      typeof value.modelCount === "number" && Number.isFinite(value.modelCount)
        ? value.modelCount
        : 0,
    catalogFetchedAt: readTimestamp(value.catalogFetchedAt),
    lastCheckedAt: readTimestamp(value.lastCheckedAt),
    lastError:
      typeof value.lastError === "string" && value.lastError.length > 0 ? value.lastError : null,
    nextRetryAt: readTimestamp(value.nextRetryAt)
  };
}

/** Tolerant decode of the snapshot field: absent or malformed → `[]`, bad rows dropped. */
export function readProviderCatalogStatus(value: unknown): ProviderCatalogStatusRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = readRow(entry);
    return row ? [row] : [];
  });
}

/** The default provider's row when its last attempt failed, else null. */
export function unreachableDefaultRow(
  rows: ReadonlyArray<ProviderCatalogStatusRow>
): ProviderCatalogStatusRow | null {
  return rows.find((row) => row.isDefault && row.state === "unreachable") ?? null;
}

/** The row for one provider id, if the runtime reported one. */
export function providerCatalogRow(
  rows: ReadonlyArray<ProviderCatalogStatusRow>,
  providerId: string
): ProviderCatalogStatusRow | undefined {
  return rows.find((row) => row.provider === providerId);
}
