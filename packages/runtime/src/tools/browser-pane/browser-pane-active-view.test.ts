import type { Browser, BrowserContext, Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import {
  BrowserPaneActiveView,
  type BrowserPaneActiveViewParts
} from "./browser-pane-active-view.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";

function fakePage(url: string, title: string): Page {
  return {
    url: () => url,
    title: () => Promise.resolve(title),
    viewportSize: () => ({ width: 800, height: 600 }),
    setViewportSize: () => Promise.resolve()
  } as unknown as Page;
}

function viewOf(first: Page, overrides: Partial<BrowserPaneActiveViewParts> = {}) {
  const newCDPSession = vi.fn(() => Promise.reject(new Error("no session")));
  const parts: BrowserPaneActiveViewParts = {
    engine: { capabilities: { sizesViewport: true } } as unknown as BrowserPaneEngine,
    browser: {} as Browser,
    context: { newCDPSession } as unknown as BrowserContext,
    display: { viewport: { width: 800, height: 600 }, deviceScaleFactor: 2 },
    onFrame: vi.fn(),
    onChange: vi.fn(),
    isCrashed: () => false,
    isBlocked: () => false,
    onTitle: vi.fn(),
    ...overrides
  };
  return { view: new BrowserPaneActiveView(parts, first), parts, newCDPSession };
}

describe("BrowserPaneActiveView", () => {
  it("reads the address and title of the tab brought into view", async () => {
    const next = fakePage("https://example.test/next", "Next");
    const { view, parts } = viewOf(fakePage("about:blank", ""));

    await view.show(next);

    expect(view.page).toBe(next);
    expect(view.url).toBe("https://example.test/next");
    expect(view.title).toBe("Next");
    expect(parts.onTitle).toHaveBeenCalledWith(next, "Next");
  });

  it("neither attaches to a crashed tab nor reads its title", async () => {
    const dead = fakePage("https://example.test/dead", "Dead");
    const { view, parts, newCDPSession } = viewOf(fakePage("about:blank", ""), {
      isCrashed: (page) => page === dead
    });

    await view.show(dead);

    expect(newCDPSession).not.toHaveBeenCalled();
    expect(view.title).toBe("");
    expect(parts.onTitle).not.toHaveBeenCalled();
    expect(view.url).toBe("https://example.test/dead");
  });

  it("stops loading when the tab in view crashes", () => {
    const { view, parts } = viewOf(fakePage("about:blank", ""));
    view.markLoading();

    view.dropCrashed();

    expect(view.loading).toBe(false);
    expect(parts.onChange).toHaveBeenCalledTimes(1);
  });

  it("has nothing to wait for when a tab inherits no emulation", () => {
    const first = fakePage("about:blank", "");
    const { view } = viewOf(first);

    expect(view.inheritEmulation(fakePage("about:blank", ""), first)).toBeUndefined();
    expect(view.inheritEmulation(first, undefined)).toBeUndefined();
  });
});
