import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright";

import type { BrowserPaneEngine } from "./browser-pane-engine.js";
import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { createChromeEngine } from "./chrome-extension/extension-engine.js";
import {
  MOKUN_DEV_EXTENSION_ID,
  type ExtensionProfile
} from "./chrome-extension/extension-profiles.js";
import { FakeExtension } from "./chrome-extension/extension-fixture.js";

const connectOverCDP = vi.fn();
vi.mock("../browser-verify/playwright.js", () => ({
  loadPlaywrightModule: async () => ({ chromium: { connectOverCDP } })
}));

beforeEach(() => {
  connectOverCDP.mockReset();
});

const PROFILE: ExtensionProfile = {
  id: "chrome:Default",
  browser: "chrome",
  browserName: "Google Chrome",
  profileName: "",
  userDataDir: "/invented/chrome",
  profileDir: "Default",
  extensionId: MOKUN_DEV_EXTENSION_ID,
  executablePath: "/invented/chrome/bin"
};

/** A page of the user's Chrome as Playwright shows it over the extension: no viewport of its own. */
function fakePage(context: BrowserContext): Page {
  const page = Object.assign(new EventEmitter(), {
    url: () => "https://garden.example/beds",
    title: async () => "Raised beds",
    isClosed: () => false,
    opener: async () => null,
    mainFrame: () => ({}),
    frames: () => [],
    context: () => context,
    viewportSize: () => null,
    setViewportSize: vi.fn(async () => undefined),
    evaluate: vi.fn(async (expression: string) =>
      expression.includes("innerWidth") ? [901, 702, 2] : "complete"
    )
  });
  return page as unknown as Page;
}

function fakeBrowser(): {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  newContext: ReturnType<typeof vi.fn>;
} {
  const newContext = vi.fn();
  const cdp = {
    send: vi.fn(async () => ({})),
    on: vi.fn(),
    off: vi.fn(),
    detach: vi.fn(async () => undefined)
  };
  const context = Object.assign(new EventEmitter(), {
    newCDPSession: vi.fn(async () => cdp),
    newPage: vi.fn(),
    route: vi.fn(async () => undefined),
    pages: () => [] as Page[],
    addCookies: vi.fn(),
    exposeBinding: vi.fn(),
    addInitScript: vi.fn()
  }) as unknown as BrowserContext;
  const page = fakePage(context);
  (context as unknown as { pages: () => Page[] }).pages = () => [page];
  const browser = Object.assign(new EventEmitter(), {
    contexts: () => [context],
    newContext,
    close: vi.fn(async () => undefined),
    version: () => "150.0.0.0"
  }) as unknown as Browser;
  return { browser, context, page, newContext };
}

async function openedChrome() {
  const fake = fakeBrowser();
  connectOverCDP.mockResolvedValueOnce(fake.browser);
  const engine = createChromeEngine({
    profiles: async () => [PROFILE],
    waitMs: { paired: 1_000, asking: 1_000 },
    open: async ({ url }) => {
      const relayUrl = new URL(url).searchParams.get("mcpRelayUrl") ?? "";
      const extension = await new FakeExtension().connect(relayUrl);
      extension.handshake([1]);
    }
  });
  return { ...fake, engine };
}

describe("the chrome engine", () => {
  it("declares what differs from the pane in one place", () => {
    const engine = createChromeEngine({ profiles: async () => [] });
    expect(engine.kind).toBe("chrome");
    expect(engine.capabilities).toEqual({
      sizesViewport: false,
      answersCertificateErrors: false,
      drawsPageUi: false,
      borrowsTabs: true
    });
    expect(engine.connection?.state).toBe("not_connected");
  });

  it("connects to the relay, takes the default context and never makes a context of its own", async () => {
    const { engine, browser, context, page, newContext } = await openedChrome();
    const guard = new BrowserPaneNetworkGuard(undefined, undefined, undefined, false);
    const opened = await engine.open(
      { viewport: { width: 1, height: 1 }, deviceScaleFactor: 1 },
      { guard }
    );
    expect(connectOverCDP).toHaveBeenLastCalledWith(
      expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+\/cdp\//)
    );
    expect(opened.context).toBe(context);
    expect(opened.pages).toEqual([page]);
    // The network guard routes the user's tabs like the pane's.
    expect(context.route).toHaveBeenCalledTimes(1);
    expect(newContext).not.toHaveBeenCalled();
    // Closing only disconnects.
    await opened.close();
    expect(browser.close).toHaveBeenCalledTimes(1);
    engine.dispose?.();
  });

  it("gives a session that follows the window, with no resize, no jar and no page prompts", async () => {
    const { engine, context, page, newContext } = await openedChrome();
    const session = await BrowserPanePageSession.launch(
      engine,
      { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
      { onChange: vi.fn(), onFrame: vi.fn(), onPage: vi.fn(), onClosed: vi.fn() }
    );
    expect(newContext).not.toHaveBeenCalled();
    expect(page.setViewportSize).not.toHaveBeenCalled();
    expect(context.exposeBinding).not.toHaveBeenCalled();
    expect(context.addInitScript).not.toHaveBeenCalled();
    expect(context.addCookies).not.toHaveBeenCalled();
    expect(session.viewport).toEqual({ width: 901, height: 702 });
    // The tab it found is the user's, and the engine says where it stands.
    expect(session.activeIsBorrowed).toBe(true);
    expect(engine.connection).toMatchObject({ state: "connected", browser: "Google Chrome" });
    await expect(session.setZoom(1.5)).rejects.toThrow(/sizes its pages with its window/);
    await expect(
      session.setEmulation({ device: "mobile", width: 390, height: 844 })
    ).rejects.toThrow(/sizes its pages with its window/);
    expect(page.setViewportSize).not.toHaveBeenCalled();
    await session.close();
    engine.dispose?.();
  });
});

describe("the pane engine", () => {
  it("keeps today's behavior: it sizes the page and draws the page's own prompts", async () => {
    const { PANE_ENGINE } = await import("./browser-pane-engine.js");
    const engine: BrowserPaneEngine = PANE_ENGINE;
    expect(engine.capabilities).toEqual({
      sizesViewport: true,
      answersCertificateErrors: true,
      drawsPageUi: true,
      borrowsTabs: false
    });
    expect(engine.connection).toBeUndefined();
  });
});
