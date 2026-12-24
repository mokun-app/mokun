/**
 * Ownership of a llama.cpp KV slot, shared by every conversation that serves
 * through the same endpoint.
 *
 * The model server often has a single slot. Several chats in one runtime can
 * run at once, so the slot is owned per ENDPOINT, not per controller: one
 * process-wide {@link KvSlotLease} per server root knows which chat's KV is in
 * the slot and transitions it —
 *   save(owner) → restore(entering) when a `--slot-save-path` file exists,
 *   otherwise erase so the next turn does not pay LCP work for the wrong chat.
 *
 * A transition only happens while no OTHER chat is mid-submit on the endpoint —
 * in this process or, for a self-hosted server, in another Mokun runtime
 * (`kv-slot-endpoint-presence.ts`): swapping the slot under a running turn
 * would erase or overwrite its state.
 * Concurrent submits on one slot therefore share it (`"shared"`): the server
 * queues them and each turn re-prefills — correct, just slower.
 *
 * Mokun's own engine is left alone: it puts chats aside in memory by itself, and
 * its host writes the last one to disk when it stops (`local-engine/saved-states.ts`).
 * All it is told here is that a chat may be kept.
 *
 * A chat entered with `persist: false` (incognito) is never saved to the
 * server's slot-save path: leaving it erases its KV instead of storing it.
 */

import {
  isKvSlotFlushEnabled,
  isKvSlotPersistEnabled,
  isKvSlotAuthorizationError,
  logKvSlotFailure,
  saveLlamaCppKvSlot,
  transitionLlamaCppKvSlot,
  type KvSlotTransitionOutcome
} from "../provider/kv-slot-flush.js";
import { localEngine } from "../local-engine/local-engine.js";
import { providerServerRoot } from "../models/provider-url-utils.js";
import {
  closeEndpointSubmit,
  endpointBusyInOtherProcess,
  openEndpointSubmit
} from "../provider/kv-slot-endpoint-presence.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type KvSlotSessionState = "healthy" | "auth_degraded";

/** What a submit found when it took the slot. */
export type KvSlotAcquireOutcome = KvSlotTransitionOutcome | "shared";

export interface KvSlotEntryOptions {
  /** `false`: never write this chat's KV to the server's slot-save path (incognito). */
  persist?: boolean;
}

/** One submit's hold on an endpoint's slot; release exactly once, success or not. */
export interface KvSlotTicket {
  readonly outcome: KvSlotAcquireOutcome;
  /** Drop the hold; `save` persists this chat's slot first (successful turn). */
  release(options?: { save?: boolean }): void;
}

export class KvSlotLease {
  private ownerSessionId: string | null = null;
  /** Chats with an open submit on this endpoint. */
  private readonly busy = new Map<string, number>();
  private pendingFlush: Promise<void> = Promise.resolve();
  private readonly lastOutcomes = new Map<string, KvSlotTransitionOutcome>();
  private kvAuthDegraded = false;
  /** Chats whose KV never reaches a slot-save file. */
  private readonly neverSaved = new Set<string>();

  constructor(private readonly baseUrl: string) {}

  /**
   * A chat came into focus: load its KV ahead of the first submit — unless
   * another chat is mid-submit here, whose slot must not be swapped away.
   */
  prefetch(sessionId: string, apiKey?: string, options: KvSlotEntryOptions = {}): void {
    if (options.persist === false) this.neverSaved.add(sessionId);
    if (this.busyOtherThan(sessionId)) return;
    this.transitionTo(sessionId, apiKey);
  }

  /** Submit start: take the slot for `sessionId` (or share it while another chat runs). */
  async acquire(
    sessionId: string,
    apiKey?: string,
    options: KvSlotEntryOptions = {}
  ): Promise<KvSlotTicket> {
    if (options.persist === false) this.neverSaved.add(sessionId);
    const holds = this.busy.get(sessionId) ?? 0;
    this.busy.set(sessionId, holds + 1);
    if (holds === 0) openEndpointSubmit(this.baseUrl, sessionId);
    const shared = this.busyOtherThan(sessionId);
    if (!shared) this.transitionTo(sessionId, apiKey);
    await this.pendingFlush;
    // A transition's outcome is reported ONCE (to the first submit after it,
    // possibly prefetched on focus). Re-reporting a stale "erased" on every
    // later submit re-ran warmup each time and cut the slot back to
    // system+tools — a full prefill per submit on a recurrent hybrid.
    const outcome: KvSlotAcquireOutcome = shared ? "shared" : this.takeOutcome(sessionId);
    let released = false;
    return {
      outcome,
      release: (options = {}) => {
        if (released) return;
        released = true;
        const holds = (this.busy.get(sessionId) ?? 1) - 1;
        if (holds > 0) this.busy.set(sessionId, holds);
        else {
          this.busy.delete(sessionId);
          closeEndpointSubmit(this.baseUrl, sessionId);
        }
        if (options.save) this.save(sessionId, apiKey);
      }
    };
  }

  /** Await any in-flight transition/save. */
  async awaitIdle(): Promise<void> {
    await this.pendingFlush;
  }

  /** Observable operational state for the existing provider telemetry plane. */
  state(): KvSlotSessionState {
    return this.kvAuthDegraded ? "auth_degraded" : "healthy";
  }

  private isOwnEngine(): boolean {
    return providerServerRoot(this.baseUrl) === providerServerRoot(localEngine().baseUrl());
  }

  private takeOutcome(sessionId: string): KvSlotTransitionOutcome {
    const outcome = this.lastOutcomes.get(sessionId) ?? "noop";
    this.lastOutcomes.delete(sessionId);
    return outcome;
  }

  /** Another chat — of this runtime or another one on this machine — has an open submit here. */
  busyOtherThan(sessionId: string): boolean {
    for (const id of this.busy.keys()) if (id !== sessionId) return true;
    return endpointBusyInOtherProcess(this.baseUrl);
  }

  private transitionTo(sessionId: string, apiKey?: string): void {
    if (this.isOwnEngine() || !isKvSlotFlushEnabled() || this.kvAuthDegraded) return;
    const owner = this.ownerSessionId;
    if (owner === sessionId) return;
    this.ownerSessionId = sessionId;
    // An incognito owner leaves nothing behind: its KV is dropped, not saved.
    const previous = owner !== null && this.neverSaved.delete(owner) ? null : owner;
    const targetBaseUrl = this.baseUrl;
    this.pendingFlush = this.pendingFlush
      .then(() =>
        apiKey
          ? transitionLlamaCppKvSlot(
              targetBaseUrl,
              { fromSessionId: previous, toSessionId: sessionId },
              { apiKey }
            )
          : transitionLlamaCppKvSlot(targetBaseUrl, {
              fromSessionId: previous,
              toSessionId: sessionId
            })
      )
      .then((result) => {
        this.lastOutcomes.set(sessionId, result.outcome);
        if (result.ok) return;
        if (isKvSlotAuthorizationError(result.error)) {
          if (!this.kvAuthDegraded) {
            this.kvAuthDegraded = true;
            logKvSlotFailure(`session ${sessionId.slice(0, 8)} (degraded: auth)`, result.error);
          }
        } else {
          logKvSlotFailure(`session ${sessionId.slice(0, 8)}`, result.error);
        }
      })
      .catch((error: unknown) => {
        noteSuppressedError("kv-slot-session-guard.transitionTo", error, "best-effort");
        this.lastOutcomes.set(sessionId, "noop");
      });
  }

  /** Persist the owner's slot after a successful turn (restore on a later switch/restart). */
  private save(sessionId: string, apiKey?: string): void {
    if (!isKvSlotPersistEnabled() || this.kvAuthDegraded || this.neverSaved.has(sessionId)) return;
    if (this.isOwnEngine()) {
      void localEngine().keepChat(sessionId);
      return;
    }
    // A chat that only shared the slot does not own what is in it.
    if (this.ownerSessionId !== sessionId || this.busyOtherThan(sessionId)) return;
    const targetBaseUrl = this.baseUrl;
    this.pendingFlush = this.pendingFlush
      .then(() => {
        if (this.kvAuthDegraded || this.ownerSessionId !== sessionId) return null;
        return saveLlamaCppKvSlot(targetBaseUrl, sessionId, {
          waitForIdle: true,
          ...(apiKey ? { apiKey } : {})
        });
      })
      .then((result) => {
        if (!result || result.ok) return;
        if (isKvSlotAuthorizationError(result.error)) {
          if (!this.kvAuthDegraded) {
            this.kvAuthDegraded = true;
            logKvSlotFailure(
              `post-turn save ${sessionId.slice(0, 8)} (degraded: auth)`,
              result.error
            );
          }
          return;
        }
        logKvSlotFailure(`post-turn save ${sessionId.slice(0, 8)}`, result.error);
      })
      .catch((error: unknown) => {
        noteSuppressedError("kv-slot-session-guard.save", error, "best-effort");
      });
  }
}

const leases = new Map<string, KvSlotLease>();

/** The one lease of an endpoint (keyed by server root: `/v1` and bare root share a slot). */
export function kvSlotLeaseFor(baseUrl: string): KvSlotLease {
  const key = providerServerRoot(baseUrl.trim());
  let lease = leases.get(key);
  if (!lease) {
    lease = new KvSlotLease(baseUrl.trim());
    leases.set(key, lease);
  }
  return lease;
}

/** Test hook — forget every lease between cases. */
export function resetKvSlotLeasesForTests(): void {
  leases.clear();
}
