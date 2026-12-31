/**
 * Keeps a host's prompt cache alive while a run sends nothing: a permission
 * question is open, a command runs, or one answer takes longer than the cache
 * lives. A refresh reads the cached prompt at the cache-read price; a lapsed
 * cache is written again at more than ten times that. Only a gateway that
 * offers `promptCache` is refreshed.
 */

import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ProviderUsageReport } from "../../../contracts/provider-usage.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

/** Share of the cache's lifetime that passes before a refresh; the rest covers a slow upload. @provenance design */
const REFRESH_AT_LIFETIME_SHARE = 0.8;

/**
 * How long after the last real request the cache is kept. Beyond it the refreshes
 * near the price of the one write they save, and nobody may be coming back.
 * @provenance design
 */
const KEEP_FOR_MS = 60 * 60_000;

export interface PromptCacheRefresh {
  durationMs: number;
  usage?: ProviderUsageReport;
  error?: string;
}

type PromptCacheRequest = Parameters<ProviderGateway["streamChatCompletion"]>[0];

export class PromptCacheKeeper {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: AbortController | undefined;

  /** The request just sent: its prompt is the one to keep, until the next request or `stop`. */
  keep(
    gateway: Pick<ProviderGateway, "promptCache">,
    request: PromptCacheRequest,
    onRefresh: (refresh: PromptCacheRefresh) => void
  ): void {
    this.stop();
    const cache = gateway.promptCache;
    if (!cache) return;
    const everyMs = cache.lifetimeMs * REFRESH_AT_LIFETIME_SHARE;
    const until = Date.now() + KEEP_FOR_MS;
    let warmAt = Date.now();
    const schedule = (): void => {
      if (Date.now() + everyMs > until) return;
      this.timer = setTimeout(() => void refresh(), everyMs);
      this.timer.unref();
    };
    const refresh = async (): Promise<void> => {
      const startedAt = Date.now();
      // The computer slept past the lifetime: a refresh would write the prompt anew.
      if (startedAt - warmAt >= cache.lifetimeMs) return;
      const flight = new AbortController();
      this.inFlight = flight;
      try {
        const usage = await cache.refresh(request, flight.signal);
        if (flight.signal.aborted || !usage) return;
        onRefresh({ durationMs: Date.now() - startedAt, usage });
        // Mostly written, not read: this host does not hold the prompt, so stop paying for it.
        if ((usage.cacheWriteTokens ?? 0) > (usage.cachedTokens ?? 0)) return;
        warmAt = startedAt;
        schedule();
      } catch (error) {
        if (flight.signal.aborted) return;
        onRefresh({ durationMs: Date.now() - startedAt, error: unknownErrorMessage(error) });
      }
    };
    schedule();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.inFlight?.abort();
    this.inFlight = undefined;
  }
}
