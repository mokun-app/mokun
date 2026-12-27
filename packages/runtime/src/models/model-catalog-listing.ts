/** What one attempt to list a provider's models asks of its gateway. */

import type { ProviderModel } from "../provider/openai-compatible-gateway.js";
import { fetchLmStudioServingCatalog } from "./lmstudio-native-listing.js";
import type { CatalogEntry } from "./model-catalog-entry.js";
import {
  catalogStatusRow,
  catalogTtlMs,
  isAuthRejection,
  type ProviderCatalogStatusRow
} from "./provider-catalog-status.js";
import { factsOf } from "./model-catalog-entry.js";
import { isCustomProviderId } from "./custom-provider-id.js";
import { ProviderNotSetUpError } from "./unselected-provider-gateway.js";
import type { ProviderGateway } from "./provider-types.js";
import type { FetchLike } from "./serving-metadata-probe.js";
import { recordServingModelDescriptor } from "./serving-model-registry.js";

export type CatalogGateway = Pick<ProviderGateway, "listModels"> &
  Partial<
    Pick<
      ProviderGateway,
      | "getEndpointUrl"
      | "knownModelCatalog"
      | "seedModelCatalog"
      | "modelListFailure"
      | "sendsApiKey"
      | "modelListFailureStatus"
      | "getProbeHeaders"
    >
  >;

/** Gives a gateway the held catalog, once. */
export function seedCatalog(
  seeded: WeakSet<object>,
  gateway: CatalogGateway,
  entry: CatalogEntry
): void {
  if (seeded.has(gateway) || entry.fetchedAt === null || entry.models.length === 0) return;
  seeded.add(gateway);
  gateway.seedModelCatalog?.({
    models: entry.models,
    fetchedAt: entry.fetchedAt,
    ...(entry.etag ? { etag: entry.etag } : {})
  });
}

export async function askListing(
  gateway: CatalogGateway
): Promise<{ listed: ProviderModel[]; failure: unknown }> {
  let listed: ProviderModel[] = [];
  let failure: unknown;
  try {
    listed = await gateway.listModels(true);
  } catch (error) {
    failure = error;
  }
  return { listed, failure };
}

/** Whether a failed listing means the key that was sent is refused. */
export function rejectedKey(gateway: CatalogGateway, failure: unknown): boolean {
  return (
    gateway.sendsApiKey?.() !== false &&
    isAuthRejection(
      (failure as { status?: number } | null)?.status ?? gateway.modelListFailureStatus?.()
    )
  );
}

/** LM Studio's own listing knows what is loaded; its rows become the serving evidence of each model. */
export async function recordNativeListing(
  gateway: CatalogGateway,
  baseUrl: string,
  fetchImpl: FetchLike | undefined
): Promise<void> {
  const headers = gateway.getProbeHeaders?.();
  const descriptors = await fetchLmStudioServingCatalog(baseUrl, {
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    ...(fetchImpl ? { fetchImpl } : {})
  });
  for (const descriptor of descriptors) recordServingModelDescriptor(baseUrl, descriptor);
}

/** A custom server slot without a base URL: there is no address to list models from. */
export function isUnaddressed(provider: string, gateway: CatalogGateway | null): boolean {
  return isCustomProviderId(provider) && gateway !== null && !gateway.getEndpointUrl?.()?.trim();
}

/** The outcome for an unaddressed provider: no attempt was made, so none is recorded. */
export function notSetUpOutcome(): { catalog: null; error: string; failure: unknown } {
  const failure = new ProviderNotSetUpError();
  return { catalog: null, error: failure.message, failure };
}

/** One provider's status row from what is held for it and the gateway it has now. */
export function statusRowFor(input: {
  provider: string;
  isDefault: boolean;
  entry: CatalogEntry | undefined;
  gateway: CatalogGateway | null;
  now: number;
}): ProviderCatalogStatusRow {
  const { provider, entry, gateway } = input;
  const baseUrl = entry?.baseUrl ?? gateway?.getEndpointUrl?.() ?? "";
  return catalogStatusRow(
    provider,
    input.isDefault,
    { ...factsOf(entry), unaddressed: isUnaddressed(provider, gateway) },
    catalogTtlMs(provider, baseUrl),
    input.now
  );
}
