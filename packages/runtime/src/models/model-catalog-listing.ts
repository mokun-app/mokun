/** What one attempt to list a provider's models asks of its gateway. */

import type { ProviderModel } from "../provider/openai-compatible-gateway.js";
import { fetchLmStudioServingCatalog } from "./lmstudio-native-listing.js";
import type { CatalogEntry } from "./model-catalog-entry.js";
import { isAuthRejection } from "./provider-catalog-status.js";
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
