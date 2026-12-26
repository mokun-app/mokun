/**
 * USD for a turn the provider did not price.
 *
 * The provider's own `usage.cost` always wins. Without it, a hosted
 * endpoint's tokens are priced from the models.dev list price and the result
 * is marked `costEstimated` — clients show it as an estimate. A local or
 * loopback endpoint has no price: tokens only, never a fake cost.
 */

import type { ProviderUsageReport } from "../contracts/provider-usage.js";
import { isLocalServingProviderUrl } from "./provider-url-utils.js";
import { cachedModelsDevModel } from "./models-dev-catalog.js";
import { type ModelsDevCost } from "./models-dev-record.js";

// @provenance derived models.dev prices are USD per 1M tokens
const PER_TOKEN = 1 / 1_000_000;

/**
 * USD for the reported tokens at `price`; undefined when tokens or prices are
 * missing. `promptTokens` is the whole prompt on every wire (normalized in
 * `provider/provider-usage.ts`), so cache reads and writes are carved out of
 * it and priced at their own rates — the input rate when the catalog has none.
 */
export function estimateUsageCostUsd(
  usage: ProviderUsageReport,
  price: ModelsDevCost | undefined
): number | undefined {
  if (!price || price.input === undefined || price.output === undefined) return undefined;
  if (usage.promptTokens === undefined || usage.completionTokens === undefined) return undefined;
  const cacheRead = Math.min(usage.cachedTokens ?? 0, usage.promptTokens);
  const cacheWrite = Math.min(usage.cacheWriteTokens ?? 0, usage.promptTokens - cacheRead);
  const uncached = usage.promptTokens - cacheRead - cacheWrite;
  return (
    (uncached * price.input +
      cacheRead * (price.cacheRead ?? price.input) +
      cacheWrite * (price.cacheWrite ?? price.input) +
      usage.completionTokens * price.output) *
    PER_TOKEN
  );
}

export function withEstimatedCost(
  usage: ProviderUsageReport,
  serving: { model: string; provider?: string; endpointUrl?: string }
): ProviderUsageReport {
  if (usage.costUsd !== undefined) return usage;
  const endpoint = serving.endpointUrl ?? "";
  if (!endpoint || isLocalServingProviderUrl(endpoint, serving.provider)) return usage;
  const price = cachedModelsDevModel(serving.model, serving.provider)?.cost;
  const costUsd = estimateUsageCostUsd(usage, price);
  return costUsd === undefined ? usage : { ...usage, costUsd, costEstimated: true };
}
