import { afterEach, describe, expect, it, vi } from "vitest";

const launches: Array<{ close: ReturnType<typeof vi.fn>; connected: boolean }> = [];

vi.mock("./playwright.js", () => ({
  loadPlaywrightModule: async () => ({
    chromium: {
      launch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        const browser = {
          connected: true,
          isConnected: () => browser.connected,
          close: vi.fn(async () => {})
        };
        launches.push(browser);
        return browser;
      }
    }
  })
}));

const { acquireWarmBrowser, disposeAllWarmBrowsers, releaseWarmBrowser } =
  await import("./warm-session.js");

afterEach(async () => {
  vi.useRealTimers();
  await disposeAllWarmBrowsers();
  launches.length = 0;
});

describe("warm browser pool", () => {
  it("shares one launch between concurrent first acquires", async () => {
    const [a, b] = await Promise.all([acquireWarmBrowser("k"), acquireWarmBrowser("k")]);
    expect(launches).toHaveLength(1);
    expect(a.browser).toBe(b.browser);
    releaseWarmBrowser("k");
    releaseWarmBrowser("k");
  });

  it("never idle-closes while another holder still uses the browser", async () => {
    const long = await acquireWarmBrowser("k");
    await acquireWarmBrowser("k");
    vi.useFakeTimers();
    releaseWarmBrowser("k"); // the short job ends; the long one still holds
    await vi.advanceTimersByTimeAsync(120_000);
    expect(long.browser.close).not.toHaveBeenCalled();
    releaseWarmBrowser("k"); // last holder: the idle timer starts
    await vi.advanceTimersByTimeAsync(46_000);
    expect(long.browser.close).toHaveBeenCalledTimes(1);
  });

  it("replaces a browser that died and keeps counting the dead one's holders", async () => {
    const first = await acquireWarmBrowser("k");
    launches[0]!.connected = false;
    const second = await acquireWarmBrowser("k");
    expect(second.fromPool).toBe(false);
    expect(second.browser).not.toBe(first.browser);
    expect(launches).toHaveLength(2);
    vi.useFakeTimers();
    releaseWarmBrowser("k"); // the first holder leaves; the second still holds
    await vi.advanceTimersByTimeAsync(120_000);
    expect(second.browser.close).not.toHaveBeenCalled();
  });
});
