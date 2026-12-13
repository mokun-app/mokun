import { describe, expect, it, vi } from "vitest";

import { ExtensionProbe } from "./extension-probe.js";
import type { ExtensionProfile } from "./extension-profiles.js";

const PROFILE = { id: "chrome:Default" } as ExtensionProfile;

describe("ExtensionProbe", () => {
  it("waits for the first scan, then answers from it and renews in the background", async () => {
    let now = 1_000_000;
    const scan = vi.fn(async () => [PROFILE]);
    const probe = new ExtensionProbe(scan, () => now);
    expect(await probe.settled()).toBe(true);
    for (let call = 0; call < 5; call += 1) expect(await probe.settled()).toBe(true);
    expect(scan).toHaveBeenCalledTimes(1);
    now += 10 * 60_000;
    expect(await probe.settled()).toBe(true);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it("warm reuses a fresh result instead of scanning per new session", async () => {
    const scan = vi.fn(async () => []);
    const probe = new ExtensionProbe(scan, () => 5);
    await probe.settled();
    probe.warm();
    probe.warm();
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it("scans a no again, so an extension installed meanwhile reaches the next chat", async () => {
    const scan = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([PROFILE]);
    const probe = new ExtensionProbe(scan, () => 5);
    expect(await probe.settled()).toBe(false);
    expect(await probe.settled()).toBe(true);
  });

  it("answers nothing, not false, while no scan succeeded", async () => {
    const scan = vi.fn().mockRejectedValueOnce(new Error("disk")).mockResolvedValue([PROFILE]);
    const probe = new ExtensionProbe(scan);
    expect(await probe.settled()).toBeUndefined();
    expect(await probe.settled()).toBe(true);
  });

  it("gives up waiting for a slow first scan and leaves the question open", async () => {
    let finish: (profiles: ExtensionProfile[]) => void = () => undefined;
    const scan = vi.fn(() => new Promise<ExtensionProfile[]>((resolve) => (finish = resolve)));
    const probe = new ExtensionProbe(scan);
    expect(await probe.settled(10)).toBeUndefined();
    finish([PROFILE]);
    expect(await probe.settled(50)).toBe(true);
  });
});
