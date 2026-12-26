import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { USER_DROVE_MESSAGE } from "../../browser-pane/browser-pane-agent-guard.js";
import { fakeAgent } from "./browser-pane-agent-fixture.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";

const ok = { ok: true, url: "http://shop.test/", title: "Shop" };

function pane() {
  const drive = new BrowserPaneDrive(() => undefined);
  const host = {
    drive,
    state: vi.fn(() => ({ url: ok.url, title: ok.title })),
    blockingPrompt: () => null,
    isOpen: () => true,
    engine: {},
    recorder: { noteSnapshot: vi.fn(), isActive: () => false, add: vi.fn() },
    agent: fakeAgent({
      click: vi.fn(async () => ok),
      snapshot: vi.fn(async () => ({ url: ok.url, title: ok.title, snapshot: '- button "Pay"' }))
    })
  };
  return { host: host as unknown as BrowserPaneHost & typeof host, drive };
}

const head = (answer: string | undefined) =>
  JSON.parse((answer ?? "").split("\n")[0] ?? "null") as Record<string, unknown>;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("browser tool while the user drives", () => {
  it("holds the page call until the hand-back and then tells the model the page changed", async () => {
    const { host, drive } = pane();
    drive.take();
    const answer = handleBrowserPaneTool("browser", { action: "click", ref: "e1" }, host);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(host.agent.click).not.toHaveBeenCalled();
    drive.release();
    const json = head(await answer);
    expect(host.agent.click).toHaveBeenCalledTimes(1);
    expect(json).toMatchObject({ success: true, userChangedPage: USER_DROVE_MESSAGE });
  });

  it("answers that the user is still driving when the deadline runs out, without touching the page", async () => {
    const { host, drive } = pane();
    drive.take();
    const answer = handleBrowserPaneTool("browser", { action: "snapshot" }, host);
    await vi.advanceTimersByTimeAsync(400_000);
    const json = head(await answer);
    expect(json).toMatchObject({ success: false });
    expect(String(json.error)).toMatch(/still driving/);
    expect(host.agent.snapshot).not.toHaveBeenCalled();
  });

  it("stops a batch at the step that waited, naming it in the step line", async () => {
    const { host, drive } = pane();
    const answer = handleBrowserPaneTool(
      "browser",
      {
        action: "batch",
        steps: [
          { action: "click", ref: "e1" },
          { action: "click", ref: "e2" }
        ]
      },
      host
    );
    // The first step runs synchronously up to the click; the user takes the page right after it.
    host.agent.click.mockImplementationOnce(async () => {
      drive.take();
      return ok;
    });
    await vi.advanceTimersByTimeAsync(0);
    drive.release();
    const json = head(await answer);
    expect(host.agent.click).toHaveBeenCalledTimes(1);
    expect(json).toMatchObject({ success: false, failed_step: 2 });
  });
});
