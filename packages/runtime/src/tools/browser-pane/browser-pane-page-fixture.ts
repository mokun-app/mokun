/**
 * Playwright pages, contexts and DevTools sessions for tests of what the pane
 * does with its tabs: events are emitted by hand, calls are spies.
 */

import { EventEmitter } from "node:events";
import type { BrowserContext, CDPSession, Page } from "playwright";
import { vi } from "vitest";

export function fakeCdpSession(): CDPSession {
  return {
    send: vi.fn((method: string) =>
      Promise.resolve(
        method === "Page.getNavigationHistory" ? { currentIndex: 0, entries: [{}] } : {}
      )
    ),
    on: vi.fn(),
    off: vi.fn(),
    detach: vi.fn(() => Promise.resolve())
  } as unknown as CDPSession;
}

/** A page with no viewport of its own; `overrides` give it an address, an opener or a behavior. */
export function fakePage(context: BrowserContext, overrides: object = {}): Page {
  const page = Object.assign(new EventEmitter(), {
    url: () => "https://garden.example/beds",
    title: () => Promise.resolve("Raised beds"),
    isClosed: () => false,
    opener: () => Promise.resolve(null),
    mainFrame: () => ({}),
    frames: () => [],
    context: () => context,
    viewportSize: () => null,
    setViewportSize: vi.fn(() => Promise.resolve()),
    evaluate: vi.fn((expression: string) =>
      Promise.resolve(expression.includes("innerWidth") ? [901, 702, 2] : "complete")
    ),
    ...overrides
  });
  return page as unknown as Page;
}
