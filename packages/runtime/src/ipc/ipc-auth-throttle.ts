import { isIPv4 } from "node:net";

/** Failed-auth throttle: after this many failures from one address within the
 *  window, further bad-token attempts are rejected with 429 until the lockout
 *  expires. */
export const AUTH_MAX_FAILURES = 10; // @provenance design
export const AUTH_FAILURE_WINDOW_MS = 60_000; // @provenance design
export const AUTH_LOCKOUT_MS = 5 * 60_000; // @provenance design

/** `admit` — valid token; `unauthorized` — 401 / 4401; `locked_out` — 429 / 4429. */
export type IpcAuthVerdict = "admit" | "unauthorized" | "locked_out";

export interface IpcAuthThrottleHooks {
  onFailure?: (remote: string) => void;
  onLockout?: (remote: string, failures: number) => void;
}

interface AuthFailureRecord {
  count: number;
  windowStartedAt: number;
  lockedUntil: number;
}

/**
 * True for a socket peer on this machine (`127.0.0.0/8`, `::1`, and their
 * IPv4-mapped forms). Every local process — a web page's no-cors fetch, the
 * agent's own browser pane — shares this address, so an address-keyed lockout
 * there only lets any of them lock out the real GUI.
 */
export function isLoopbackPeer(remote: string): boolean {
  const address = remote.toLowerCase().replace(/^::ffff:/, "");
  if (address === "::1") return true;
  return isIPv4(address) && address.startsWith("127.");
}

/**
 * Address-keyed brute-force throttle for the IPC token check.
 *
 * Two rules keep it from becoming a denial-of-service lever:
 * - a request carrying the valid token is always admitted — the lockout only
 *   ever refuses guesses, so a failure flood can't shut out a real client;
 * - loopback peers are never counted or locked: they all share one address.
 *   Guessing the token (a random UUID, 256 random bits for the companion) is
 *   out of reach either way; the throttle exists for LAN-exposed companion mode.
 */
export class IpcAuthThrottle {
  private readonly failures = new Map<string, AuthFailureRecord>();

  constructor(private readonly hooks: IpcAuthThrottleHooks = {}) {}

  check(remote: string, tokenValid: boolean, now = Date.now()): IpcAuthVerdict {
    if (tokenValid) return "admit";
    if (isLoopbackPeer(remote)) {
      this.hooks.onFailure?.(remote);
      return "unauthorized";
    }
    if (this.isLockedOut(remote, now)) return "locked_out";
    this.recordFailure(remote, now);
    return "unauthorized";
  }

  /** Number of addresses currently tracked (tests: the map must stay bounded). */
  trackedAddressCount(): number {
    return this.failures.size;
  }

  /** Whether `remote` is locked out right now, without counting an attempt. */
  isLockedOut(remote: string, now = Date.now()): boolean {
    const record = this.failures.get(remote);
    return record !== undefined && record.lockedUntil > now;
  }

  private recordFailure(remote: string, now: number): void {
    this.hooks.onFailure?.(remote);
    this.prune(now);
    const record = this.failures.get(remote);
    if (!record || now - record.windowStartedAt > AUTH_FAILURE_WINDOW_MS) {
      this.failures.set(remote, { count: 1, windowStartedAt: now, lockedUntil: 0 });
      return;
    }
    record.count += 1;
    if (record.count >= AUTH_MAX_FAILURES) {
      record.lockedUntil = now + AUTH_LOCKOUT_MS;
      this.hooks.onLockout?.(remote, record.count);
    }
  }

  /**
   * Drop records whose failure window has expired and that are not locked out.
   * Without this the map grows once per distinct peer address for the life of
   * the process — unbounded on a LAN-exposed companion port.
   */
  private prune(now: number): void {
    for (const [remote, record] of this.failures) {
      if (record.lockedUntil > now) continue;
      if (now - record.windowStartedAt > AUTH_FAILURE_WINDOW_MS) {
        this.failures.delete(remote);
      }
    }
  }
}
