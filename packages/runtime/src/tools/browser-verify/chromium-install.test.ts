import { describe, expect, it } from "vitest";

import {
  chromiumInstallActivity,
  classifyChromiumInstallFailure,
  decideEnsureStep,
  describeChromiumInstallFailure,
  launchChromiumEnsured
} from "./chromium-install.js";

// Output of `playwright install chromium` (1.63) against fault-injecting hosts.
const OFFLINE = `Downloading Chrome for Testing 153.0.8010.12 (playwright chromium v1243) from https://cdn.playwright.dev/builds/cft/153.0.8010.12/linux64/chrome-linux64.zip
Error: getaddrinfo ENOTFOUND cdn.playwright.dev
    at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:internal/dns/promises:100:17) {
  errno: -3008,
  code: 'ENOTFOUND',
Failed to install browsers
Error: Failed to download Chrome for Testing 153.0.8010.12 (playwright chromium v1243), caused by
Error: Download failure, code=1`;
const STALLED = `Error: Request to https://cdn.playwright.dev/builds/cft/153.0.8010.12/linux64/chrome-linux64.zip timed out after 30000ms
Failed to install browsers
Error: Download failure, code=1`;
const READ_ONLY = `Failed to install browsers
Error: EACCES: permission denied, mkdir '/opt/Mokun/resources/ms-playwright'`;

describe("classifyChromiumInstallFailure", () => {
  it("reads the measured failure modes from their error codes", () => {
    expect(classifyChromiumInstallFailure(OFFLINE)).toBe("offline");
    expect(classifyChromiumInstallFailure(STALLED)).toBe("offline");
    expect(classifyChromiumInstallFailure(READ_ONLY)).toBe("permission");
    expect(classifyChromiumInstallFailure("Error: ENOSPC: no space left on device, write")).toBe(
      "disk_full"
    );
    expect(
      classifyChromiumInstallFailure(
        "An active lockfile is found at: /home/a/.cache/ms-playwright/__dirlock"
      )
    ).toBe("busy");
    expect(
      classifyChromiumInstallFailure(
        "Download failed: server returned code 403 body 'denied'. URL: https://cdn.playwright.dev/x"
      )
    ).toBe("offline");
    expect(classifyChromiumInstallFailure("Error: something else broke")).toBe("failed");
  });
});

describe("describeChromiumInstallFailure", () => {
  it("names size, target folder and the way out instead of a raw command line", () => {
    const line = describeChromiumInstallFailure({
      kind: "offline",
      browsersPath: "/home/a/.cache/ms-playwright",
      excerpt: "Error: getaddrinfo ENOTFOUND cdn.playwright.dev"
    });
    expect(line).toContain("about 320 MB");
    expect(line).toContain("/home/a/.cache/ms-playwright");
    expect(line).toContain("cdn.playwright.dev could not be reached");
    expect(line).not.toContain("Command failed");
  });

  it("keeps the installer's own error only when the cause is unknown", () => {
    const unknown = describeChromiumInstallFailure({
      kind: "failed",
      browsersPath: undefined,
      excerpt: "Error: something else broke"
    });
    expect(unknown).toContain("(Error: something else broke)");
    expect(
      describeChromiumInstallFailure({ kind: "permission", browsersPath: "/x", excerpt: "EACCES" })
    ).not.toContain("(EACCES)");
  });
});

describe("chromiumInstallActivity", () => {
  it("turns Playwright's lines into a live progress line", () => {
    expect(
      chromiumInstallActivity(
        "Downloading Chrome Headless Shell 153.0.8010.12 (playwright chromium-headless-shell v1243) from https://cdn.playwright.dev/x.zip"
      )
    ).toBe("Downloading Chrome Headless Shell 153.0.8010.12");
    expect(chromiumInstallActivity("|■■■■■■■■■■■■■■■■                |  40% of 186.8 MiB")).toBe(
      "40% of 186.8 MiB"
    );
    expect(chromiumInstallActivity("    at ChildProcess.emit (node:events:509:20)")).toBeNull();
  });
});

describe("decideEnsureStep", () => {
  const finished = (ok: boolean, finishedAt: number, durationMs: number) => ({
    running: false,
    ok,
    finishedAt,
    durationMs
  });

  it("starts the first attempt", () => {
    expect(decideEnsureStep({ previous: null, force: false, now: 0 })).toBe("start");
  });

  it("joins a running install even when forced — never a second installer", () => {
    const running = { running: true, ok: false, finishedAt: 0, durationMs: 0 };
    expect(decideEnsureStep({ previous: running, force: true, now: 5 })).toBe("join");
    expect(decideEnsureStep({ previous: running, force: false, now: 5 })).toBe("join");
  });

  it("reuses a finished attempt unless forced", () => {
    expect(decideEnsureStep({ previous: finished(false, 10, 5), force: false, now: 1e9 })).toBe(
      "reuse"
    );
    expect(decideEnsureStep({ previous: finished(true, 10, 5), force: true, now: 11 })).toBe(
      "start"
    );
  });

  it("retries a failure only after as long as the failed attempt took", () => {
    // Stalled CDN: 151.5 s per attempt — the next tool call must not pay it again at once.
    const stalled = finished(false, 1_000_000, 151_500);
    expect(decideEnsureStep({ previous: stalled, force: true, now: 1_000_000 + 30_000 })).toBe(
      "reuse"
    );
    expect(decideEnsureStep({ previous: stalled, force: true, now: 1_000_000 + 151_500 })).toBe(
      "start"
    );
    // Offline DNS fails in ~1.5 s, so a retry is cheap and allowed soon.
    const offline = finished(false, 1_000_000, 1_500);
    expect(decideEnsureStep({ previous: offline, force: true, now: 1_000_000 + 2_000 })).toBe(
      "start"
    );
  });
});

describe("launchChromiumEnsured", () => {
  const fake = (launch: () => Promise<unknown>) =>
    ({ chromium: { launch } }) as unknown as Parameters<typeof launchChromiumEnsured>[0];

  it("returns the first launch and never installs when it works", async () => {
    const browser = { id: "b" };
    let calls = 0;
    const result = await launchChromiumEnsured(
      fake(async () => {
        calls += 1;
        return browser;
      }),
      { headless: true }
    );
    expect(result).toBe(browser);
    expect(calls).toBe(1);
  });

  it.each([
    ["darwin", ["--mute-audio", "--use-angle=metal"]],
    ["linux", ["--mute-audio"]]
  ])("draws with the graphics card where one is certain (%s)", async (platform, expected) => {
    const original = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: platform });
    let args: unknown;
    const launch = async (options?: { args?: string[] }) => {
      args = options?.args;
      return {};
    };
    try {
      await launchChromiumEnsured(fake(launch), { headless: true, args: ["--mute-audio"] });
    } finally {
      Object.defineProperty(process, "platform", original);
    }
    expect(args).toEqual(expected);
  });

  it("rethrows a failure the caller does not read as a missing browser, without a second launch", async () => {
    let calls = 0;
    const failure = new Error("Target page crashed");
    await expect(
      launchChromiumEnsured(
        fake(async () => {
          calls += 1;
          throw failure;
        }),
        { headless: true },
        () => false
      )
    ).rejects.toBe(failure);
    expect(calls).toBe(1);
  });
});
