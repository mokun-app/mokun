import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { BrowserPaneDrive } from "./browser-pane-drive.js";
import { paneStateOf } from "./browser-pane-host-state.js";
import { BrowserPaneIntentTracker } from "./browser-pane-intent.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";

const page = {} as unknown as Page;

function session(active: Page = page): BrowserPanePageSession {
  return {
    page: active,
    title: "Shop",
    loading: false,
    canGoBack: false,
    canGoForward: false,
    emulation: undefined,
    zoom: 1,
    tabs: () => [
      { id: "tab-1", title: "Other", url: "http://a.test/", active: false },
      { id: "tab-2", title: "Shop", url: "http://shop.test/", active: true }
    ],
    prompts: { current: () => undefined },
    loadErrors: { of: () => undefined },
    logsOf: () => undefined
  } as unknown as BrowserPanePageSession;
}

function build(options: {
  acting: boolean;
  intent?: BrowserPaneIntentTracker;
  drive?: BrowserPaneDrive;
}) {
  return paneStateOf(session(), {
    url: "http://shop.test/",
    viewport: { width: 800, height: 600 },
    picking: false,
    revealSeq: 0,
    lastAction: undefined,
    cookies: undefined,
    certificate: undefined,
    downloads: [],
    agentActing: options.acting,
    intent: options.intent ?? new BrowserPaneIntentTracker(() => undefined),
    drive: options.drive ?? new BrowserPaneDrive(() => undefined),
    faviconOf: (url) => (url === "http://shop.test/" ? "data:image/png;base64,AAAA" : undefined)
  });
}

describe("pane state of the visible agent", () => {
  it("names the tab the agent works in only while it acts", () => {
    expect(build({ acting: true }).agentTabId).toBe("tab-2");
    expect(build({ acting: false })).not.toHaveProperty("agentTabId");
  });

  it("offers a tab's icon only where one is known", () => {
    const { tabs } = build({ acting: false });
    expect(tabs[1]?.favicon).toBe("data:image/png;base64,AAAA");
    expect(tabs[0]).not.toHaveProperty("favicon");
  });

  it("carries the active tab's intent with its age and drops it for another tab", () => {
    const intent = new BrowserPaneIntentTracker(() => undefined);
    intent.publish({ verb: "click", rect: { x: 5, y: 6, width: 7, height: 8 } }, page, "tab-2");
    const state = build({ acting: true, intent });
    expect(state.agentIntent).toMatchObject({
      seq: 1,
      verb: "click",
      rect: { x: 5, y: 6, width: 7, height: 8 },
      tabId: "tab-2"
    });
    expect(state.agentIntent?.ageMs).toBeGreaterThanOrEqual(0);
    const other = {} as unknown as Page;
    expect(
      paneStateOf(session(other), {
        url: "",
        viewport: { width: 1, height: 1 },
        picking: false,
        revealSeq: 0,
        lastAction: undefined,
        cookies: undefined,
        certificate: undefined,
        downloads: [],
        agentActing: true,
        intent,
        drive: new BrowserPaneDrive(() => undefined),
        faviconOf: () => undefined
      })
    ).not.toHaveProperty("agentIntent");
  });

  it("shows who drives, with the agent no longer acting while it waits", () => {
    const drive = new BrowserPaneDrive(() => undefined);
    expect(build({ acting: false, drive })).not.toHaveProperty("userDriving");
    drive.take();
    const state = build({ acting: false, drive });
    expect(state.userDriving).toBe(true);
    expect(state).not.toHaveProperty("agentActing");
  });
});
