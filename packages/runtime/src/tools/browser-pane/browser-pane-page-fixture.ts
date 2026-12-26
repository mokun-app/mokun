/**
 * Playwright pages, contexts and DevTools sessions for tests of what the pane
 * does with its tabs: events are emitted by hand, calls are spies.
 */

import { EventEmitter } from "node:events";
import type { BrowserContext, CDPSession, Page } from "playwright";
import { vi } from "vitest";

export function fakeCdpSession(): CDPSession {
  return {
    send: vi.fn(async (method: string) =>
      method === "Page.getNavigationHistory" ? { currentIndex: 0, entries: [{}] } : {}
    ),
    on: vi.fn(),
    off: vi.fn(),
    detach: vi.fn(async () => undefined)
  } as unknown as CDPSession;
}

/** A page with no viewport of its own; `overrides` give it an address, an opener or a behavior. */
export function fakePage(context: BrowserContext, overrides: object = {}): Page {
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
    ),
    ...overrides
  });
  return page as unknown as Page;
}
