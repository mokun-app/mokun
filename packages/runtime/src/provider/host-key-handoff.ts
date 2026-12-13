/**
 * Provider keys a host hands this runtime after it starts. The Mac app keeps
 * them only in the Keychain and passes them through `updateSettings` once the
 * runtime is ready (`RuntimeKeySeed`); it says so at spawn with
 * `MOKUN_PROVIDER_KEYS_FROM_HOST=1`. Until they arrive a model call goes out
 * without its key: a scheduled run caught up at launch, a phone's message or a
 * script can race the hand-over, most of all while macOS asks the user to
 * allow Keychain access to a new build. Submits wait for it as a readiness
 * gate (`agent/submit-readiness.ts`).
 */
import type { SubmitReadinessGate } from "../agent/submit-readiness.js";

/**
 * How long a submit waits for the keys before it goes ahead and the provider
 * reports them missing: long enough for the user to answer the Keychain dialog,
 * short enough that a host that never sends them does not hold a run for good.
 * @provenance cap
 */
export const HOST_KEY_WAIT_CAP_MS = 120_000;

export class HostKeyHandoff {
  private pending: boolean;
  /** A submit waited the whole cap: the host is not sending, later submits no longer wait. */
  private waitedOut = false;
  private readonly arrived: Promise<void>;
  private release: () => void = () => undefined;

  constructor(expected: boolean) {
    this.pending = expected;
    this.arrived = expected
      ? new Promise<void>((resolve) => {
          this.release = resolve;
        })
      : Promise.resolve();
  }

  /** The host announced keys that have not arrived yet. */
  isPending(): boolean {
    return this.pending;
  }

  /** The host's settings hand-over was applied: every waiting submit goes on. */
  received(): void {
    if (!this.pending) return;
    this.pending = false;
    this.release();
  }

  /** Settles once the keys arrived or `capMs` passed; at once when none are expected any more. */
  async whenReceived(capMs: number = HOST_KEY_WAIT_CAP_MS): Promise<void> {
    if (!this.pending || this.waitedOut) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<"cap">((resolve) => {
      timer = setTimeout(() => resolve("cap"), capMs);
      timer.unref?.();
    });
    const outcome = await Promise.race([this.arrived, cap]);
    clearTimeout(timer);
    if (outcome === "cap" && this.pending) this.waitedOut = true;
  }
}

/** This process's hand-over. */
export const hostKeyHandoff = new HostKeyHandoff(process.env.MOKUN_PROVIDER_KEYS_FROM_HOST === "1");

/** What a rejected key tells the user: the keys never arrived while the host's hand-over is pending. */
export function authFailureDetail():
  | "error.detail.provider_keys_pending"
  | "error.detail.auth_failed" {
  return hostKeyHandoff.isPending()
    ? "error.detail.provider_keys_pending"
    : "error.detail.auth_failed";
}

/** The submit readiness gate for the hand-over; settles at once when no host announced keys. */
export const hostKeyReadinessGate: SubmitReadinessGate = {
  name: "provider-keys",
  wait: () => hostKeyHandoff.whenReceived(),
  budgetMs: HOST_KEY_WAIT_CAP_MS
};
