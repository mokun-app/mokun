import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  paneDeadlineMs,
  stepPageHistory,
  waitOnPage,
  withPaneDeadline
} from "./browser-pane-actions.js";
import { opClass, recordDuration } from "../../utils/learned-deadline.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { waitDurationMs } from "./browser-pane-wait.js";

function makePage(
  options: {
    /** Whether the text the wait looks for is on screen (any frame answers true). */
    shows?: boolean;
    /** Frames the page has; each look at the page asks all of them. */
    frames?: () => Array<{ evaluate: (script: string) => Promise<boolean> }>;
    url?: string | (() => string);
    title?: string;
    readyState?: string;
    visibleText?: string;
    cdpFails?: boolean;
  } = {}
) {
  const calls: string[] = [];
  const page = {
    url: () => {
      if (typeof options.url === "function") return options.url();
      return options.url ?? "http://localhost:5173/";
    },
    title: async () => options.title ?? "Dashboard",
    evaluate: async (expression: string) =>
      expression.includes("innerText")
        ? (options.visibleText ?? "")
        : (options.readyState ?? "complete"),
    frames:
      options.frames ??
      (() => [
        {
          evaluate: async () => {
            calls.push("frame.evaluate");
            return options.shows ?? false;
          }
        }
      ]),
    waitForTimeout: async (ms: number) => {
      calls.push(`waitForTimeout:${ms}`);
    },
    on: () => undefined,
    off: () => undefined,
    waitForLoadState: async () => {
      calls.push("waitForLoadState");
    },
    reload: async (opts?: unknown) => {
      calls.push(`reload:${JSON.stringify(opts)}`);
    },
    goBack: async (opts?: unknown) => {
      calls.push(`goBack:${JSON.stringify(opts)}`);
    },
    goForward: async (opts?: unknown) => {
      calls.push(`goForward:${JSON.stringify(opts)}`);
    },
    context: () => ({
      newCDPSession: async () => {
        if (options.cdpFails) throw new Error("Target closed");
        return {
          send: async (method: string, params?: unknown) => {
            calls.push(`cdp.send:${method}${params ? JSON.stringify(params) : ""}`);
          },
          detach: async () => {
            calls.push("cdp.detach");
          }
        };
      }
    })
  };
  return { page: page as unknown as Page, calls };
}

describe("waitOnPage", () => {
  it("resolves when a frame shows the text", async () => {
    const { page, calls } = makePage({ shows: true });
    const result = await waitOnPage(page, { text: "Saved", ms: 2_000 });
    expect(result.ok).toBe(true);
    expect(result.label).toContain("Saved");
    expect(calls).toContain("frame.evaluate");
  });

  it("counts a frame that appears after the wait began and stops polling at the hit", async () => {
    let looks = 0;
    const late = { evaluate: async () => true };
    const early = {
      evaluate: async () => {
        looks += 1;
        return false;
      }
    };
    const { page } = makePage({ frames: () => (looks >= 3 ? [early, late] : [early]) });
    const started = Date.now();
    const result = await waitOnPage(page, { text: "Late", ms: 10_000 });
    expect(result.ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(3_000);
    const after = looks;
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(looks).toBe(after);
  });

  it("clamps a text wait to the 30 s ceiling and a pause to 10 s", () => {
    expect(waitDurationMs({ text: "Done", ms: 999_999 })).toBe(30_000);
    expect(waitDurationMs({ ms: 999_999 })).toBe(10_000);
    expect(waitDurationMs({ ms: 5 })).toBe(100);
  });

  it("pauses and settles the load state when no text is given", async () => {
    const { page, calls } = makePage();
    const result = await waitOnPage(page, { ms: 5 });
    expect(result).toMatchObject({ ok: true, label: "Waited 100 ms" });
    expect(calls).toContain("waitForLoadState");
  });

  it("ends at once when the turn is aborted", async () => {
    const { page } = makePage();
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const started = Date.now();
    const result = await runWithToolCallSignal(controller.signal, () =>
      waitOnPage(page, { text: "Never", ms: 30_000 })
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Stopped");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("reports the page location when the wait fails", async () => {
    const { page } = makePage({
      url: "http://localhost:5173/settings",
      title: "Settings",
      readyState: "interactive",
      visibleText: "Cloud  Gateway\n\nNetwork"
    });
    const result = await waitOnPage(page, { text: "Never appears", ms: 500 });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Timeout 500ms exceeded");
    expect(result.error).toContain("url=http://localhost:5173/settings");
    expect(result.error).toContain('title="Settings"');
    expect(result.error).toContain("readyState=interactive");
    expect(result.error).toContain('page text begins "Cloud Gateway Network"');
  });

  it("redacts token-bearing query values in the reported page location", async () => {
    const { page } = makePage({
      url: "https://app.example.test/cb?code=abc123&q=hi&access_token=zzz"
    });
    const result = await waitOnPage(page, { text: "Never appears", ms: 500 });
    expect(result.error).toContain("url=https://app.example.test/cb?code=redacted&q=hi");
    expect(result.error).not.toMatch(/abc123|zzz/);
  });

  it("never throws from the diagnostic when the page is already gone", async () => {
    const { page } = makePage({
      url: () => {
        throw new Error("Target closed");
      }
    });
    const result = await waitOnPage(page, { text: "x", ms: 500 });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Timeout");
    expect(result.error).not.toContain("url=");
  });
});

describe("stepPageHistory", () => {
  it("bypasses the page's HTTP cache across an agent reload, then restores and detaches", async () => {
    const { page, calls } = makePage();
    const step = await stepPageHistory(page, "reload", 5_000, { bypassCache: true });
    expect(step).toBe("moved");
    const off = calls.indexOf('cdp.send:Network.setCacheDisabled{"cacheDisabled":true}');
    const reloadAt = calls.findIndex((call) => call.startsWith("reload:"));
    const settleAt = calls.indexOf("waitForLoadState");
    const on = calls.indexOf('cdp.send:Network.setCacheDisabled{"cacheDisabled":false}');
    const detach = calls.indexOf("cdp.detach");
    // The cache stays off until the load settled, and the session is released last.
    expect(off).toBeGreaterThanOrEqual(0);
    expect(off).toBeLessThan(reloadAt);
    expect(settleAt).toBeLessThan(on);
    expect(on).toBeLessThan(detach);
    // Never the browser-wide wipe: other tabs and origins keep their cache.
    expect(calls.some((call) => call.includes("clearBrowserCache"))).toBe(false);
    const reload = calls[reloadAt]!;
    const opts = JSON.parse(reload.slice("reload:".length)) as Record<string, unknown>;
    expect(opts).toMatchObject({ waitUntil: "domcontentloaded", timeout: 5_000 });
  });

  it("leaves a user reload on the normal cache path", async () => {
    const { page, calls } = makePage();
    await stepPageHistory(page, "reload", 5_000);
    expect(calls.some((call) => call.startsWith("cdp."))).toBe(false);
    expect(calls.some((call) => call.startsWith("reload:"))).toBe(true);
  });

  it("degrades to a plain reload when the CDP session cannot be opened", async () => {
    const { page, calls } = makePage({ cdpFails: true });
    const step = await stepPageHistory(page, "reload", 5_000, { bypassCache: true });
    expect(step).toBe("moved");
    expect(calls.some((call) => call.startsWith("reload:"))).toBe(true);
    expect(calls.some((call) => call.includes("setCacheDisabled"))).toBe(false);
  });

  it("leaves back and forward as plain history steps", async () => {
    const { page, calls } = makePage();
    await stepPageHistory(page, "back", 5_000, { bypassCache: true });
    const back = calls.find((call) => call.startsWith("goBack:"));
    expect(back).toBeDefined();
    expect(calls.some((call) => call.startsWith("cdp."))).toBe(false);
  });
});

describe("withPaneDeadline", () => {
  it("starts at the former constants and hands the timeout to the call", async () => {
    const seen: number[] = [];
    await withPaneDeadline("navigate", async (timeout) => seen.push(timeout));
    await withPaneDeadline("action", async (timeout) => seen.push(timeout));
    expect(seen).toEqual([20_000, 5_000]);
  });

  it("backs off after a Playwright timeout and returns to the prior after a success", async () => {
    const timeout = Object.assign(new Error("Timeout 5000ms exceeded."), { name: "TimeoutError" });
    await expect(
      withPaneDeadline("read", async () => {
        throw timeout;
      })
    ).rejects.toBe(timeout);
    expect(paneDeadlineMs("read")).toBe(10_000);
    await withPaneDeadline("read", async () => undefined);
    expect(paneDeadlineMs("read")).toBe(5_000);
  });

  it("keeps a failure that is not a timeout out of the model", async () => {
    await expect(
      withPaneDeadline("read", async () => {
        throw new Error("Element is not attached");
      })
    ).rejects.toThrow("not attached");
    expect(paneDeadlineMs("read")).toBe(5_000);
  });

  it("grows with a slow machine, capped at three times the prior", async () => {
    const key = opClass("browser", "navigate");
    for (let i = 0; i < 20; i += 1) recordDuration(key, 40_000, "ok");
    expect(paneDeadlineMs("navigate")).toBe(60_000);
  });
});
