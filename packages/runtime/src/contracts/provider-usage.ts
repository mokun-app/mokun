/** Host-reported fields for one provider response. Absent keys were not sent. */
export interface ProviderUsageReport {
  /** Total prompt tokens (cache reads + writes included — `provider/provider-usage.ts`). */
  promptTokens?: number;
  completionTokens?: number;
  /** Prompt-cache reads (subset of `promptTokens`). */
  cachedTokens?: number;
  /** Prompt-cache writes (subset of `promptTokens`). */
  cacheWriteTokens?: number;
  /** Reasoning tokens (subset of `completionTokens`). */
  reasoningTokens?: number;
  /** Finite host `usage.cost`, or a list-price estimate when `costEstimated`. */
  costUsd?: number;
  /** `costUsd` was priced from models.dev, not reported by the provider. */
  costEstimated?: boolean;
}
