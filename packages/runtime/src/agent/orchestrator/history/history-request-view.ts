import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ManagedCompactionHost } from "./history-compaction-host.js";
import type { RequestAssemblyCache } from "./history-request-assembler.js";

/**
 * The provider request view of one history: what the assembler may reuse and
 * the last view it built, with the raw-history boundary that view represented.
 */
export class HistoryRequestView {
  private cachedVersion = -1;
  private cachedSystemPrompt = "";
  private lastBuilt: ProviderMessage[] | undefined;
  private lastBuiltRawLength = 0;

  cache(host: ManagedCompactionHost): RequestAssemblyCache {
    return {
      cachedRequestMessages: host.cachedRequestMessages,
      cachedRequestMessagesVersion: this.cachedVersion,
      cachedRequestSystemPrompt: this.cachedSystemPrompt,
      cachedRequestContextIdentity: host.cachedRequestContextIdentity
    };
  }

  /** Keep what an assemble produced: its cache and a copy of the view it served. */
  store(host: ManagedCompactionHost, cache: RequestAssemblyCache, built: ProviderMessage[]): void {
    host.cachedRequestMessages = cache.cachedRequestMessages;
    this.cachedVersion = cache.cachedRequestMessagesVersion;
    this.cachedSystemPrompt = cache.cachedRequestSystemPrompt;
    host.cachedRequestContextIdentity = cache.cachedRequestContextIdentity;
    this.lastBuilt = built.map((message) => ({ ...message }));
    this.lastBuiltRawLength = host.messages.length;
  }

  /**
   * Last fully assembled history prefix plus what was appended since, without
   * rebuilding any cache state. Idle prompt forks run after `run_finish`; they
   * must snapshot the bytes already served rather than re-entering request
   * assembly on a closed submit.
   */
  lastBuiltMessages(messages: readonly ProviderMessage[]): ProviderMessage[] {
    if (!this.lastBuilt) return [];
    return [
      ...this.lastBuilt.map((message) => ({ ...message })),
      ...messages.slice(this.lastBuiltRawLength).map((message) => ({ ...message }))
    ];
  }

  forgetBuilt(): void {
    this.lastBuilt = undefined;
    this.lastBuiltRawLength = 0;
  }

  /** Invalidate the view at a model/provider/template boundary; false when the identity is unchanged. */
  setContextIdentity(host: ManagedCompactionHost, identity: string): boolean {
    if (identity === host.cachedRequestContextIdentity) return false;
    host.cachedRequestContextIdentity = identity;
    host.cachedRequestMessages = undefined;
    this.cachedVersion = -1;
    return true;
  }
}
