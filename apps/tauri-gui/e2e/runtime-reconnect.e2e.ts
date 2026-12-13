/**
 * Runtime lifecycle: killing the sidecar must degrade honestly, then recover
 * with the transcript preserved, and quitting must not orphan descendants.
 */

import {
  SELECTORS,
  runtimeLeaseProcesses,
  waitForRuntimeReady,
  type RuntimeLeaseProcess
} from "./fixtures/runtime-fixture.js";

let ownedRuntimeProcesses: RuntimeLeaseProcess[] = [];

async function killOwnedRuntime(): Promise<void> {
  for (const processInfo of ownedRuntimeProcesses) {
    try {
      process.kill(process.platform === "win32" ? processInfo.pid : -processInfo.pgid, "SIGKILL");
    } catch {
      // The runtime may already have exited as part of the failure under test.
    }
  }
}

describe("runtime reconnect and cleanup (desktop)", () => {
  it("degrades to a reconnect notice instead of blanking the transcript", async () => {
    await waitForRuntimeReady();
    ownedRuntimeProcesses = runtimeLeaseProcesses();
    expect(ownedRuntimeProcesses.length).toBeGreaterThan(0);
    const before = await (await $(SELECTORS.transcript)).getText();

    await killOwnedRuntime();

    await browser.waitUntil(async () => (await browser.getPageSource()).includes("Reconnecting"), {
      timeout: 30_000,
      timeoutMsg: "no reconnect notice after the runtime was killed"
    });
    const after = await (await $(SELECTORS.transcript)).getText();
    expect(after).toEqual(before);
  });

  it("reports readiness again after the sidecar is restarted", async () => {
    await waitForRuntimeReady(90_000);
    const restarted = runtimeLeaseProcesses();
    expect(restarted.length).toBeGreaterThan(0);
    ownedRuntimeProcesses = restarted;
  });

  it("leaves no orphaned runtime after the app quits", async () => {
    await browser.deleteSession();
    await browser.waitUntil(
      async () => {
        const ownedPids = new Set(ownedRuntimeProcesses.map((processInfo) => processInfo.pid));
        return runtimeLeaseProcesses().every((processInfo) => !ownedPids.has(processInfo.pid));
      },
      {
        timeout: 30_000,
        timeoutMsg: "runtime descendant survived app quit"
      }
    );
  });
});
