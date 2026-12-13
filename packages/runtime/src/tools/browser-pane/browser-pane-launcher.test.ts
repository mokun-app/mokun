import { afterEach, describe, expect, it, vi } from "vitest";
import { PANE_ENGINE } from "./browser-pane-engine.js";
import { BrowserPaneLauncher } from "./browser-pane-launcher.js";
import { BrowserPanePageSession } from "./browser-pane-page-session.js";

interface FakeSession {
  isClosed: boolean;
  close: () => Promise<void>;
}

function fake(closed = false): FakeSession & BrowserPanePageSession {
  return { isClosed: closed, close: vi.fn(async () => undefined) } as unknown as FakeSession &
    BrowserPanePageSession;
}

function launcherFor(onGone = vi.fn()) {
  return new BrowserPaneLauncher({
    engine: PANE_ENGINE,
    display: () => ({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 }),
    guard: {} as never,
    cookies: undefined,
    onChange: vi.fn(),
    onFrame: vi.fn(),
    onPage: vi.fn(),
    onGone,
    onStarted: vi.fn(async () => undefined)
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BrowserPaneLauncher", () => {
  it("never keeps a session whose browser disconnected during the launch", async () => {
    const onGone = vi.fn();
    const launcher = launcherFor(onGone);
    vi.spyOn(BrowserPanePageSession, "launch").mockImplementationOnce(
      async (_engine, _display, callbacks) => {
        // The disconnect lands while `launch` is still running: `onClosed` fires before it resolves.
        callbacks.onClosed();
        return fake(true);
      }
    );
    await expect(launcher.ensure()).rejects.toThrow(/stopped while starting/);
    expect(launcher.live()).toBeNull();
    expect(launcher.isLaunching).toBe(false);

    const next = fake();
    vi.spyOn(BrowserPanePageSession, "launch").mockResolvedValueOnce(next);
    expect(await launcher.ensure()).toBe(next);
    expect(launcher.live()).toBe(next);
  });

  it("reports a session that dies after it started, once, and relaunches on the next call", async () => {
    const onGone = vi.fn();
    const launcher = launcherFor(onGone);
    let closed: (() => void) | undefined;
    vi.spyOn(BrowserPanePageSession, "launch").mockImplementationOnce(
      async (_engine, _display, callbacks) => {
        closed = callbacks.onClosed;
        return fake();
      }
    );
    const first = await launcher.ensure();
    (first as FakeSession).isClosed = true;
    closed?.();
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(launcher.live()).toBeNull();
    const second = fake();
    vi.spyOn(BrowserPanePageSession, "launch").mockResolvedValueOnce(second);
    expect(await launcher.ensure()).toBe(second);
  });

  it("closes a session that finished launching after the pane was released", async () => {
    const launcher = launcherFor();
    const late = fake();
    let finish: (() => void) | undefined;
    vi.spyOn(BrowserPanePageSession, "launch").mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve(late)))
    );
    const pending = launcher.ensure();
    launcher.release();
    finish?.();
    await expect(pending).rejects.toThrow(/closed while starting/);
    expect(late.close).toHaveBeenCalled();
    expect(launcher.live()).toBeNull();
  });
});
