/**
 * The agent surface of a faked pane host for the handler tests. It is a separate
 * object, so a handler that calls the host itself for one of these finds nothing.
 */

import { vi, type Mock } from "vitest";
import type { BrowserPaneAgentSurface } from "../../browser-pane/browser-pane-agent-surface.js";

/** Every operation as a spy; `answers` gives the ones a test reads a result from. */
export function fakeAgent<T extends Partial<Record<keyof BrowserPaneAgentSurface, unknown>>>(
  answers: T
): Record<keyof BrowserPaneAgentSurface, Mock> & T {
  const silent = {
    snapshot: vi.fn(),
    click: vi.fn(),
    type: vi.fn(),
    press: vi.fn(),
    scroll: vi.fn(),
    readText: vi.fn(),
    screenshot: vi.fn(),
    waitFor: vi.fn(),
    consoleLog: vi.fn(),
    networkLog: vi.fn(),
    evaluate: vi.fn()
  } satisfies Record<keyof BrowserPaneAgentSurface, Mock>;
  return { ...silent, ...answers };
}
