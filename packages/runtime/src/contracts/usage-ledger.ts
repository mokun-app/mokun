export interface UsageScopeTotals {
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  /** Present only when every event in the scope has a finite costUsd. */
  costUsd?: number;
  /** Some of `costUsd` is a list-price estimate. */
  costEstimated?: boolean;
}

export interface UsageLedgerView {
  thisSubmit: UsageScopeTotals;
  session: UsageScopeTotals & {
    incomplete: boolean;
    /** Set when a session total is omitted because some turns lack usage. */
    incompleteReason?: string;
    eventCount: number;
  };
}
