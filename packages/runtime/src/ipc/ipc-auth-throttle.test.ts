import { describe, expect, it, vi } from "vitest";
import {
  AUTH_FAILURE_WINDOW_MS,
  AUTH_LOCKOUT_MS,
  AUTH_MAX_FAILURES,
  IpcAuthThrottle,
  isLoopbackPeer
} from "./ipc-auth-throttle.js";

const LAN_PEER = "192.168.1.50";

function fail(throttle: IpcAuthThrottle, remote: string, times: number, now: number): void {
  for (let i = 0; i < times; i++) throttle.check(remote, false, now);
}

describe("isLoopbackPeer", () => {
  it("recognizes loopback in IPv4, IPv6 and IPv4-mapped form", () => {
    for (const remote of [
      "127.0.0.1",
      "127.8.9.10",
      "::1",
      "::ffff:127.0.0.1",
      "::FFFF:127.0.0.1"
    ]) {
      expect(isLoopbackPeer(remote)).toBe(true);
    }
    for (const remote of [
      LAN_PEER,
      "::ffff:10.0.0.2",
      "fe80::1",
      "127.0.0.1.evil",
      "unknown",
      ""
    ]) {
      expect(isLoopbackPeer(remote)).toBe(false);
    }
  });
});

describe("IpcAuthThrottle", () => {
  it("locks a LAN peer out after repeated failures — but only its bad guesses", () => {
    const onLockout = vi.fn();
    const throttle = new IpcAuthThrottle({ onLockout });
    const now = 1_000_000;
    fail(throttle, LAN_PEER, AUTH_MAX_FAILURES, now);
    expect(onLockout).toHaveBeenCalledOnce();
    expect(onLockout).toHaveBeenCalledWith(LAN_PEER, AUTH_MAX_FAILURES);

    expect(throttle.check(LAN_PEER, false, now + 1)).toBe("locked_out");
    // A request carrying the valid token is never refused.
    expect(throttle.check(LAN_PEER, true, now + 1)).toBe("admit");
    // Other addresses are unaffected.
    expect(throttle.check("192.168.1.51", false, now + 1)).toBe("unauthorized");
  });

  it("does not let a valid request reset the counter for the address", () => {
    const throttle = new IpcAuthThrottle();
    const now = 1_000_000;
    fail(throttle, LAN_PEER, AUTH_MAX_FAILURES - 1, now);
    expect(throttle.check(LAN_PEER, true, now)).toBe("admit");
    expect(throttle.check(LAN_PEER, false, now)).toBe("unauthorized"); // 10th → locks
    expect(throttle.check(LAN_PEER, false, now)).toBe("locked_out");
  });

  it("releases the lockout after it expires and starts a fresh window", () => {
    const throttle = new IpcAuthThrottle();
    const now = 1_000_000;
    fail(throttle, LAN_PEER, AUTH_MAX_FAILURES, now);
    expect(throttle.check(LAN_PEER, false, now + AUTH_LOCKOUT_MS - 1)).toBe("locked_out");
    expect(throttle.check(LAN_PEER, false, now + AUTH_LOCKOUT_MS + 1)).toBe("unauthorized");
    expect(throttle.check(LAN_PEER, false, now + AUTH_LOCKOUT_MS + 2)).toBe("unauthorized");
  });

  it("never counts or locks loopback peers, yet reports their failures", () => {
    const onFailure = vi.fn();
    const onLockout = vi.fn();
    const throttle = new IpcAuthThrottle({ onFailure, onLockout });
    const now = 1_000_000;
    for (const remote of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      fail(throttle, remote, AUTH_MAX_FAILURES * 3, now);
      expect(throttle.check(remote, false, now)).toBe("unauthorized");
      expect(throttle.check(remote, true, now)).toBe("admit");
    }
    expect(onLockout).not.toHaveBeenCalled();
    expect(onFailure).toHaveBeenCalledTimes(3 * (AUTH_MAX_FAILURES * 3 + 1));
    expect(throttle.trackedAddressCount()).toBe(0);
  });

  it("prunes expired, unlocked records so the map stays bounded", () => {
    const throttle = new IpcAuthThrottle();
    const now = 1_000_000;
    for (let i = 0; i < 50; i++) throttle.check(`10.0.0.${i}`, false, now);
    expect(throttle.trackedAddressCount()).toBe(50);
    throttle.check(LAN_PEER, false, now + AUTH_FAILURE_WINDOW_MS + 1);
    expect(throttle.trackedAddressCount()).toBe(1);
  });
});
