import { EventEmitter } from "node:events";
import type { Browser, BrowserContext, Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { BrowserPaneActiveView } from "./browser-pane-active-view.js";
import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import { BrowserPaneLoadErrors } from "./browser-pane-load-errors.js";
import { BrowserPaneOpenTabs } from "./browser-pane-open-tabs.js";
import { fakeCdpSession, fakePage } from "./browser-pane-page-fixture.js";
import { BrowserPanePrompts } from "./browser-pane-prompts.js";

function openTabs() {
  const newCDPSession = vi.fn(async (_page: Page) => fakeCdpSession());
  const newPage = vi.fn<() => Promise<Page>>();
  const context = Object.assign(new EventEmitter(), {
    newCDPSession,
    newPage
  }) as unknown as BrowserContext;

  /** A tab at `https://example.test/<name>` that closes like Playwright's. */
  function page(name: string, opener: Page | null = null): Page & EventEmitter {
    let closed = false;
    const made = fakePage(context, {
      url: () => `https://example.test/${name}`,
      title: async () => name,
      opener: async () => opener,
      isClosed: () => closed,
      emulateMedia: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        closed = true;
        made.emit("close", made);
      })
    }) as Page & EventEmitter;
    return made;
  }

  const first = page("first");
  const spies = {
    onPage: vi.fn(),
    onChange: vi.fn(),
    onGone: vi.fn(),
    isClosed: vi.fn(() => false)
  };
  const prompts = new BrowserPanePrompts(() => undefined);
  const view: BrowserPaneActiveView = new BrowserPaneActiveView(
    {
      engine: { capabilities: { sizesViewport: true } } as unknown as BrowserPaneEngine,
      browser: { version: () => "150.0.0.0" } as unknown as Browser,
      context,
      display: { viewport: { width: 800, height: 600 }, deviceScaleFactor: 2 },
      onFrame: () => undefined,
      onChange: () => undefined,
      isCrashed: (tab) => tabs.isCrashed(tab),
      isBlocked: (tab) => Boolean(prompts.blocking(tab)),
      onTitle: (tab, title) => tabs.noteTitle(tab, title)
    },
    first
  );
  const tabs = new BrowserPaneOpenTabs({
    context,
    view,
    prompts,
    loadErrors: new BrowserPaneLoadErrors(),
    borrowsTabs: false,
    ...spies
  });
  const adopt = async (...pages: Page[]): Promise<void> => {
    for (const tab of pages) await tabs.adopt(tab);
  };
  /** The close and crash handlers switch on their own: wait for that. */
  const close = async (tab: Page): Promise<void> => {
    await tab.close();
    await tabs.whenAdopted();
  };
  const listed = () =>
    tabs.list().map(({ title, active, crashed }) => ({ title, active, crashed }));
  return { tabs, view, page, adopt, close, listed, newCDPSession, newPage, ...spies };
}

describe("BrowserPaneOpenTabs switching", () => {
  it("shows the page asked for last when several switches are queued", async () => {
    const { tabs, view, page, newCDPSession, onChange } = openTabs();
    const [a, b, c] = [page("a"), page("b"), page("c")];

    await Promise.all([tabs.adopt(a), tabs.adopt(b), tabs.adopt(c)]);

    expect(view.page).toBe(c);
    expect(newCDPSession.mock.calls.map(([tab]) => tab)).toEqual([c]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("switches again after a switch failed", async () => {
    const { tabs, view, page, onPage } = openTabs();
    const [a, b] = [page("a"), page("b")];
    onPage.mockImplementationOnce(() => {
      throw new Error("the listener broke");
    });

    const failed = tabs.adopt(a);
    const next = tabs.adopt(b);

    await expect(failed).rejects.toThrow("the listener broke");
    await next;
    expect(view.page).toBe(b);
  });

  it("registers a page once", async () => {
    const { tabs, page, adopt, listed, onPage } = openTabs();
    const a = page("a");

    await tabs.register(a);
    await tabs.register(a);
    await adopt(a);

    expect(onPage).toHaveBeenCalledTimes(1);
    expect(listed()).toHaveLength(1);
  });

  it("switches nothing once the session is closed", async () => {
    const { view, page, adopt, close, isClosed, newCDPSession, onPage, onGone } = openTabs();
    const [a, b] = [page("a"), page("b")];
    await adopt(a);
    isClosed.mockReturnValue(true);
    newCDPSession.mockClear();
    onPage.mockClear();

    await adopt(b);
    await close(a);

    expect(view.page).toBe(a);
    expect(newCDPSession).not.toHaveBeenCalled();
    expect(onPage).not.toHaveBeenCalled();
    expect(onGone).not.toHaveBeenCalled();
  });
});

describe("BrowserPaneOpenTabs closing", () => {
  it("falls back from the shown tab to its opener", async () => {
    const { view, page, adopt, close } = openTabs();
    const a = page("a");
    const [b, c] = [page("b"), page("c", a)];
    await adopt(a, b, c);

    await close(c);

    expect(view.page).toBe(a);
  });

  it("falls back to the neighbour of a tab without an opener", async () => {
    const { view, page, adopt, close } = openTabs();
    const [a, b, c] = [page("a"), page("b"), page("c")];
    await adopt(a, b, c, b);

    await close(b);

    expect(view.page).toBe(c);
  });

  it("reports the session gone once the last tab closed", async () => {
    const { page, adopt, close, onGone } = openTabs();
    const [a, b] = [page("a"), page("b")];
    await adopt(a, b);

    await close(b);
    expect(onGone).not.toHaveBeenCalled();
    await close(a);

    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it("only tells of the change when a background tab closes", async () => {
    const { view, page, adopt, close, newCDPSession, onChange, onGone } = openTabs();
    const [a, b] = [page("a"), page("b")];
    await adopt(a, b);
    onChange.mockClear();
    newCDPSession.mockClear();

    await close(a);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(view.page).toBe(b);
    expect(newCDPSession).not.toHaveBeenCalled();
    expect(onGone).not.toHaveBeenCalled();
  });
});

describe("BrowserPaneOpenTabs crashes", () => {
  it("drops the view's session when the shown tab crashes and marks it", async () => {
    const { view, page, adopt, listed, onChange } = openTabs();
    const a = page("a");
    await adopt(a);
    onChange.mockClear();

    a.emit("crash", a);

    expect(view.pickScope).toBeUndefined();
    expect(view.shows(a)).toBe(false);
    expect(listed()).toEqual([{ title: "a", active: true, crashed: true }]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("leaves the view alone when a background tab crashes", async () => {
    const { view, page, adopt, listed } = openTabs();
    const [a, b] = [page("a"), page("b")];
    await adopt(a, b);

    a.emit("crash", a);

    expect(view.shows(b)).toBe(true);
    expect(view.pickScope?.page).toBe(b);
    expect(listed()).toEqual([
      { title: "a", active: false, crashed: true },
      { title: "b", active: true, crashed: undefined }
    ]);
  });

  it("replaces the crashed shown tab by one emulated like it and returns the dead address", async () => {
    const { tabs, view, page, adopt, listed, newPage } = openTabs();
    const [dead, fresh] = [page("dead"), page("fresh")];
    await adopt(dead);
    const emulation = { device: "mobile" as const, width: 390, height: 844 };
    await view.setEmulation(emulation);
    dead.emit("crash", dead);
    newPage.mockResolvedValueOnce(fresh);

    const address = await tabs.replaceCrashedActive();

    expect(address).toBe("https://example.test/dead");
    expect(view.page).toBe(fresh);
    expect(view.emulation).toEqual(emulation);
    expect(dead.close).toHaveBeenCalledTimes(1);
    expect(listed()).toEqual([{ title: "fresh", active: true, crashed: undefined }]);
  });
});
