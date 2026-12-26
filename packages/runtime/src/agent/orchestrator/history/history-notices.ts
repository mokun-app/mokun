import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { prepareControlInjection } from "../../../utils/control-injection.js";
import type { HistoryNoticeOrigin } from "../../context-breakdown.js";

/** The identical notice is already in history (the newest system message only with `latestOnly`). */
export function hasSystemNotice(
  messages: readonly ProviderMessage[],
  content: string,
  options?: { latestOnly?: boolean }
): boolean {
  const prepared = prepareControlInjection(content);
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (msg.role !== "system") continue;
    if (msg.content === prepared) return true;
    if (options?.latestOnly) break;
  }
  return false;
}

/** Which writer a notice in history came from (served content → origin); read by the context breakdown. */
export class NoticeOrigins {
  private readonly origins = new Map<string, HistoryNoticeOrigin>();

  /** The writer of a notice as served, when it named itself. */
  of(content: string): HistoryNoticeOrigin | undefined {
    return this.origins.get(content);
  }

  /** Keep only the origins of notices the given history carries. */
  keepOnly(messages: readonly ProviderMessage[]): void {
    const kept = new Set(messages.map((message) => message.content));
    for (const content of this.origins.keys()) {
      if (!kept.has(content)) this.origins.delete(content);
    }
  }

  /**
   * The harness notice to append, or `undefined` when the identical text is
   * already in history.
   *
   * The post-write notices (write ledger, auto-verify report,
   * contract map) are CUMULATIVE SNAPSHOTS: each one restates the full current
   * state. Re-appending an unchanged snapshot tells the model nothing it cannot
   * already see and permanently occupies context (a repeated contract map
   * dominates).
   *
   * Deliberately exact-match and append-only: a CHANGED snapshot still appends
   * (the older one stays where the provider already cached it), so the KV prefix
   * is never rewritten. Notices that are meant to repeat, such as recovery
   * nudges that re-fire after a repeated failure, are plain messages.
   *
   * `latestOnly` is for state deltas ("folder F attached"): a value that comes
   * back after another one was announced is news again, so only the newest
   * system message counts as "already stated".
   */
  noticeToAppend(
    messages: readonly ProviderMessage[],
    content: string,
    options?: { latestOnly?: boolean; origin?: HistoryNoticeOrigin }
  ): ProviderMessage | undefined {
    // Durable history: wrap as control audience, but no per-submit canary —
    // canaries would break exact-match dedup and rewrite the KV prefix.
    const prepared = prepareControlInjection(content);
    if (options?.origin) this.origins.set(prepared, options.origin);
    if (hasSystemNotice(messages, content, options)) return undefined;
    return { role: "system", content: prepared };
  }
}
