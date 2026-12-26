import type { Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { BrowserPaneAgentActivity } from "./browser-pane-activity.js";
import {
  BrowserPaneAgentSurface,
  type BrowserPaneAgentSurfaceHost
} from "./browser-pane-agent-surface.js";
import { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { waitBudgetMs } from "./browser-pane-wait.js";

const answered = { ok: true, url: "https://shop.example.test/", title: "Shop" };

function surfaceOf(overrides: Partial<BrowserPaneAgentSurfaceHost> = {}) {
  const activity = new BrowserPaneAgentActivity(() => undefined);
  const actingWhileRead: boolean[] = [];
  const session = {
    page: {} as Page,
    title: "Shop",
    activeCrashed: false,
    prompts: { blocking: () => null },
    untilBlocked: async (work: Promise<unknown>) => ({ settled: true, value: await work }),
    refreshTitle: vi.fn(async () => {
      actingWhileRead.push(activity.acting);
    }),
    consoleEntries: () => ["console line"],
    networkEntries: () => ["network line"],
    evaluate: vi.fn(async (expression: string) => ({ ok: true, value: expression }))
  };
  const act = vi.fn<BrowserPaneAgentSurfaceHost["act"]>(async () => answered);
  const host = {
    act,
    session: () => session as unknown as BrowserPanePageSession,
    shownUrl: () => "https://shop.example.test/",
    lane: new BrowserPaneInputLane(),
    activity,
    ...overrides
  };
  return { surface: new BrowserPaneAgentSurface(host), act, host, session, actingWhileRead };
}

describe("BrowserPaneAgentSurface", () => {
  it("runs every gesture as the pane's action, giving only a wait its own budget", async () => {
    const { surface, act } = surfaceOf();

    await surface.click({ ref: "e1" });
    await surface.type(undefined, "hello");
    await surface.press("Enter");
    await surface.scroll({ deltaY: 100 });
    expect(await surface.waitFor({ ms: 5_000 })).toBe(answered);

    expect(act.mock.calls.map((call) => call[1])).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      waitBudgetMs({ ms: 5_000 })
    ]);
  });

  it("hands the action runner the gesture that was asked for", async () => {
    const { surface, act, session } = surfaceOf();

    await surface.press(" ");

    const run = act.mock.calls[0]![0];
    expect(await run(session.page, session as unknown as BrowserPanePageSession)).toMatchObject({
      ok: false,
      error: expect.stringContaining("A key is required")
    });
  });

  it("counts a read of the tab's logs as the agent acting, and only while it runs", async () => {
    const { surface, host, actingWhileRead } = surfaceOf();

    expect(await surface.consoleLog()).toEqual({
      url: "https://shop.example.test/",
      title: "Shop",
      entries: ["console line"]
    });
    expect((await surface.networkLog()).entries).toEqual(["network line"]);

    expect(actingWhileRead).toEqual([true, true]);
    expect(host.activity.acting).toBe(false);
  });

  it("runs a script after the agent's actions queued before it", async () => {
    const { surface, host, session } = surfaceOf();
    let finish: () => void = () => undefined;
    const queued = host.lane.inOrder(() => new Promise<void>((resolve) => (finish = resolve)));

    const evaluated = surface.evaluate("1 + 1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(session.evaluate).not.toHaveBeenCalled();
    expect(host.activity.acting).toBe(true);

    finish();
    await queued;
    expect(await evaluated).toEqual({ ok: true, value: "1 + 1" });
  });

  it("refuses a read without a page and stops counting it", async () => {
    const { surface, host } = surfaceOf({
      session: () => {
        throw new Error("No page is open in the browser.");
      }
    });

    for (const read of [surface.snapshot(), surface.readText(), surface.screenshot()]) {
      await expect(read).rejects.toThrow(/No page is open/);
    }
    expect(host.activity.acting).toBe(false);
  });
});
