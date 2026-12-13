import { describe, expect, it, vi } from "vitest";

import { ComposerAdmissionLedger } from "./composer-admission-ledger.js";

const admitted = (result: { success: boolean }) => result.success;

describe("ComposerAdmissionLedger", () => {
  it("a retried id answers with the first admission and never admits twice", async () => {
    const ledger = new ComposerAdmissionLedger();
    const admit = vi.fn(async () => ({ success: true, queued: false }));
    const first = await ledger.admitOnce("send-1", admit, admitted);
    const retry = await ledger.admitOnce("send-1", admit, admitted);
    expect(admit).toHaveBeenCalledOnce();
    expect(first).toEqual({ result: { success: true, queued: false }, duplicate: false });
    expect(retry).toEqual({ result: { success: true, queued: false }, duplicate: true });
  });

  it("a retry racing the first admission waits for it instead of sending again", async () => {
    const ledger = new ComposerAdmissionLedger();
    let finish!: () => void;
    const admit = vi.fn(
      () =>
        new Promise<{ success: boolean }>((resolve) => {
          finish = () => resolve({ success: true });
        })
    );
    const first = ledger.admitOnce("send-1", admit, admitted);
    const retry = ledger.admitOnce("send-1", admit, admitted);
    finish();
    expect((await first).duplicate).toBe(false);
    expect((await retry).duplicate).toBe(true);
    expect(admit).toHaveBeenCalledOnce();
  });

  it("forgets a refused or failed admission so a retry is a fresh attempt", async () => {
    const ledger = new ComposerAdmissionLedger();
    const refused = vi.fn(async () => ({ success: false }));
    await ledger.admitOnce("send-1", refused, admitted);
    await ledger.admitOnce("send-1", refused, admitted);
    expect(refused).toHaveBeenCalledTimes(2);

    const failing = vi.fn(async (): Promise<{ success: boolean }> => {
      throw new Error("caller gave up");
    });
    await expect(ledger.admitOnce("send-2", failing, admitted)).rejects.toThrow("caller gave up");
    const ok = vi.fn(async () => ({ success: true }));
    expect((await ledger.admitOnce("send-2", ok, admitted)).duplicate).toBe(false);
  });

  it("a retry that waited on a refused or failed first attempt makes a fresh attempt", async () => {
    const ledger = new ComposerAdmissionLedger();
    let refuse!: () => void;
    const first = vi.fn(
      () =>
        new Promise<{ success: boolean }>((resolve) => {
          refuse = () => resolve({ success: false });
        })
    );
    const second = vi.fn(async () => ({ success: true }));
    const firstCall = ledger.admitOnce("send-1", first, admitted);
    const retry = ledger.admitOnce("send-1", second, admitted);
    refuse();
    expect((await firstCall).result).toEqual({ success: false });
    expect(await retry).toEqual({ result: { success: true }, duplicate: false });

    let fail!: () => void;
    const crashing = vi.fn(
      () =>
        new Promise<{ success: boolean }>((_, reject) => {
          fail = () => reject(new Error("gave up"));
        })
    );
    const crashed = ledger.admitOnce("send-2", crashing, admitted);
    const fresh = vi.fn(async () => ({ success: true }));
    const retried = ledger.admitOnce("send-2", fresh, admitted);
    fail();
    await expect(crashed).rejects.toThrow("gave up");
    expect(await retried).toEqual({ result: { success: true }, duplicate: false });
    expect(fresh).toHaveBeenCalledOnce();
  });

  it("without an id every send runs (legacy clients)", async () => {
    const ledger = new ComposerAdmissionLedger();
    const admit = vi.fn(async () => ({ success: true }));
    await ledger.admitOnce(undefined, admit, admitted);
    await ledger.admitOnce(undefined, admit, admitted);
    expect(admit).toHaveBeenCalledTimes(2);
  });

  it("stays bounded: the oldest ids fall out first", async () => {
    const ledger = new ComposerAdmissionLedger(2);
    const admit = vi.fn(async () => ({ success: true }));
    for (const id of ["a", "b", "c"]) await ledger.admitOnce(id, admit, admitted);
    expect((await ledger.admitOnce("c", admit, admitted)).duplicate).toBe(true);
    expect((await ledger.admitOnce("a", admit, admitted)).duplicate).toBe(false);
  });
});
