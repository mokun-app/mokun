import { afterEach, describe, expect, it, vi } from "vitest";

import { kvSlotLeaseFor, resetKvSlotLeasesForTests } from "./kv-slot-session-guard.js";
import { localEngine } from "../local-engine/local-engine.js";
import * as kvSlotFlush from "../provider/kv-slot-flush.js";

const URL = "http://127.0.0.1:1234/v1";

afterEach(() => {
  resetKvSlotLeasesForTests();
  vi.restoreAllMocks();
});

describe("KvSlotLease", () => {
  it("leaves Mokun's own engine alone and tells it which chats it may keep", async () => {
    const transition = vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot");
    const save = vi.spyOn(kvSlotFlush, "saveLlamaCppKvSlot");
    const keep = vi.spyOn(localEngine(), "keepChat").mockResolvedValue();
    const lease = kvSlotLeaseFor(localEngine().baseUrl());
    const ticket = await lease.acquire("session-a");
    expect(ticket.outcome).toBe("noop");
    ticket.release({ save: true });
    (await lease.acquire("session-b", undefined, { persist: false })).release({ save: true });
    (await lease.acquire("session-c")).release();
    expect(keep.mock.calls).toEqual([["session-a"]]);
    expect(transition).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("transitions on the first acquire (clear foreign slot / restore if saved)", async () => {
    const transition = vi
      .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
      .mockResolvedValue({ ok: true, outcome: "erased", saved: false });
    const ticket = await kvSlotLeaseFor(URL).acquire("session-a");
    expect(transition).toHaveBeenCalledWith(URL, { fromSessionId: null, toSessionId: "session-a" });
    expect(ticket.outcome).toBe("erased");
  });

  it("transitions from the previous owner and reports restore", async () => {
    const transition = vi
      .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
      .mockResolvedValueOnce({ ok: true, outcome: "erased", saved: false })
      .mockResolvedValueOnce({ ok: true, outcome: "restored", saved: true });
    const lease = kvSlotLeaseFor(URL);
    (await lease.acquire("session-a")).release();
    const ticket = await lease.acquire("session-b");
    expect(transition).toHaveBeenLastCalledWith(URL, {
      fromSessionId: "session-a",
      toSessionId: "session-b"
    });
    expect(ticket.outcome).toBe("restored");
  });

  it("does not transition when the owner submits again", async () => {
    const transition = vi
      .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
      .mockResolvedValue({ ok: true, outcome: "erased", saved: false });
    const lease = kvSlotLeaseFor(URL);
    (await lease.acquire("session-a")).release();
    transition.mockClear();
    (await lease.acquire("session-a")).release();
    expect(transition).not.toHaveBeenCalled();
  });

  it("reports a transition once, so warmup runs once per session (not per submit)", async () => {
    vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot").mockResolvedValue({
      ok: true,
      outcome: "erased",
      saved: false
    });
    const lease = kvSlotLeaseFor(URL);
    lease.prefetch("session-a");
    const first = await lease.acquire("session-a");
    first.release();
    const second = await lease.acquire("session-a");
    second.release();
    expect(first.outcome).toBe("erased");
    expect(second.outcome).toBe("noop");
  });

  it("saves the owner's slot when a successful submit releases", async () => {
    vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot").mockResolvedValue({
      ok: true,
      outcome: "erased",
      saved: false
    });
    const save = vi
      .spyOn(kvSlotFlush, "saveLlamaCppKvSlot")
      .mockResolvedValue({ ok: true, action: "save", nTokens: 12 });
    const lease = kvSlotLeaseFor(URL);
    (await lease.acquire("session-a")).release({ save: true });
    await lease.awaitIdle();
    expect(save).toHaveBeenCalledWith(URL, "session-a", { waitForIdle: true });
  });

  it("never saves an incognito chat's slot — not after a turn, not when leaving it", async () => {
    const transition = vi
      .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
      .mockResolvedValue({ ok: true, outcome: "erased", saved: false });
    const save = vi
      .spyOn(kvSlotFlush, "saveLlamaCppKvSlot")
      .mockResolvedValue({ ok: true, action: "save", nTokens: 12 });
    const lease = kvSlotLeaseFor(URL);
    (await lease.acquire("ghost", undefined, { persist: false })).release({ save: true });
    await lease.awaitIdle();
    expect(save).not.toHaveBeenCalled();
    (await lease.acquire("session-b")).release();
    // Leaving drops its KV (restore / erase for the next chat), it is not saved first.
    expect(transition).toHaveBeenLastCalledWith(URL, {
      fromSessionId: null,
      toSessionId: "session-b"
    });
  });

  it("enters observable auth-degraded state and suppresses repeated saves", async () => {
    vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot").mockResolvedValue({
      ok: false,
      outcome: "erased",
      saved: false,
      error: "unauthorized (401)"
    });
    const save = vi.spyOn(kvSlotFlush, "saveLlamaCppKvSlot").mockResolvedValue({
      ok: false,
      action: "save",
      error: "unauthorized (401)"
    });
    const lease = kvSlotLeaseFor(URL);
    (await lease.acquire("session-auth")).release({ save: true });
    await lease.awaitIdle();
    expect(lease.state()).toBe("auth_degraded");
    expect(save).not.toHaveBeenCalled();
  });

  it("501 unsupported is not a restore and does not warn (transition and save)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot").mockResolvedValue({
      ok: false,
      outcome: "erased",
      saved: false,
      error: "unsupported (501)"
    });
    vi.spyOn(kvSlotFlush, "saveLlamaCppKvSlot").mockResolvedValue({
      ok: false,
      action: "save",
      error: "unsupported (501)"
    });
    const lease = kvSlotLeaseFor(URL);
    const ticket = await lease.acquire("session-a");
    expect(ticket.outcome).toBe("erased");
    expect(() => ticket.release({ save: true })).not.toThrow();
    await lease.awaitIdle();
    expect(warn).not.toHaveBeenCalled();
  });

  describe("concurrent chats on one endpoint", () => {
    it("never swaps the slot under a running submit: the second chat shares it", async () => {
      const transition = vi
        .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
        .mockResolvedValue({ ok: true, outcome: "erased", saved: false });
      const save = vi
        .spyOn(kvSlotFlush, "saveLlamaCppKvSlot")
        .mockResolvedValue({ ok: true, action: "save" });
      const lease = kvSlotLeaseFor(URL);
      const a = await lease.acquire("session-a");
      transition.mockClear();

      const b = await lease.acquire("session-b");
      expect(b.outcome).toBe("shared");
      expect(transition).not.toHaveBeenCalled();
      // B never owned the slot: its successful turn must not save A's KV as B's.
      b.release({ save: true });
      // A finished while B... A still owns it, but saving under a shared run is skipped too.
      a.release({ save: true });
      await lease.awaitIdle();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith(URL, "session-a", { waitForIdle: true });

      // Once nobody else runs, B's next submit takes the slot normally.
      (await lease.acquire("session-b")).release();
      expect(transition).toHaveBeenCalledWith(URL, {
        fromSessionId: "session-a",
        toSessionId: "session-b"
      });
    });

    it("focus prefetch waits for the endpoint to be free", async () => {
      const transition = vi
        .spyOn(kvSlotFlush, "transitionLlamaCppKvSlot")
        .mockResolvedValue({ ok: true, outcome: "restored", saved: true });
      const lease = kvSlotLeaseFor(URL);
      const a = await lease.acquire("session-a");
      transition.mockClear();
      lease.prefetch("session-b");
      expect(transition).not.toHaveBeenCalled();
      a.release();
      lease.prefetch("session-b");
      await lease.awaitIdle();
      expect(transition).toHaveBeenCalledWith(URL, {
        fromSessionId: "session-a",
        toSessionId: "session-b"
      });
    });

    it("one lease per server root; a released ticket stays released", async () => {
      vi.spyOn(kvSlotFlush, "transitionLlamaCppKvSlot").mockResolvedValue({
        ok: true,
        outcome: "noop",
        saved: false
      });
      expect(kvSlotLeaseFor("http://127.0.0.1:1234/v1")).toBe(
        kvSlotLeaseFor("http://127.0.0.1:1234")
      );
      const lease = kvSlotLeaseFor(URL);
      const a = await lease.acquire("session-a");
      a.release();
      a.release();
      // A double release must not free someone else's hold.
      const a2 = await lease.acquire("session-a");
      const b = await lease.acquire("session-b");
      expect(b.outcome).toBe("shared");
      a2.release();
      b.release();
    });
  });
});
