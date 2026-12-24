import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const mocks = vi.hoisted(() => ({
  killAllShellTasks: vi.fn(() => 0),
  stopAllWorkspaceChangeFeeds: vi.fn(),
  stopAllFileContextWatchers: vi.fn(),
  disposeAllWarmBrowsers: vi.fn(async () => undefined),
  shutdownAllLsp: vi.fn(async () => undefined),
  flushSymbolIndexes: vi.fn(async () => undefined)
}));

vi.mock("./definitions/handlers/shell/shell-task-manager.js", () => ({
  killAllShellTasks: mocks.killAllShellTasks
}));
vi.mock("./workspace/workspace-change-feed.js", () => ({
  stopAllWorkspaceChangeFeeds: mocks.stopAllWorkspaceChangeFeeds
}));
vi.mock("./file-context-watcher.js", () => ({
  stopAllFileContextWatchers: mocks.stopAllFileContextWatchers
}));
vi.mock("../lsp/server-session.js", () => ({
  shutdownAllLsp: mocks.shutdownAllLsp
}));
vi.mock("../symbols/symbol-index.js", () => ({
  flushSymbolIndexes: mocks.flushSymbolIndexes
}));
vi.mock("./browser-verify/warm-session.js", () => ({
  disposeAllWarmBrowsers: mocks.disposeAllWarmBrowsers
}));

import { disposeRuntimeProcessResources } from "./process-resources.js";

describe("disposeRuntimeProcessResources", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockClear();
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    vi.useRealTimers();
  });

  it("disposes every process-wide pool", async () => {
    await disposeRuntimeProcessResources();

    expect(mocks.killAllShellTasks).toHaveBeenCalledTimes(1);
    expect(mocks.stopAllWorkspaceChangeFeeds).toHaveBeenCalledTimes(1);
    expect(mocks.stopAllFileContextWatchers).toHaveBeenCalledTimes(1);
    expect(mocks.shutdownAllLsp).toHaveBeenCalledTimes(1);
    expect(mocks.flushSymbolIndexes).toHaveBeenCalledTimes(1);
    expect(mocks.disposeAllWarmBrowsers).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("is safe to call twice, sequentially and concurrently", async () => {
    await disposeRuntimeProcessResources();
    await disposeRuntimeProcessResources();
    await Promise.all([disposeRuntimeProcessResources(), disposeRuntimeProcessResources()]);

    expect(mocks.stopAllWorkspaceChangeFeeds).toHaveBeenCalledTimes(4);
    expect(mocks.disposeAllWarmBrowsers).toHaveBeenCalledTimes(4);
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs a failing pool with its name and still disposes the rest", async () => {
    mocks.stopAllWorkspaceChangeFeeds.mockImplementationOnce(() => {
      throw new Error("watcher close failed");
    });
    mocks.disposeAllWarmBrowsers.mockImplementationOnce(async () => {
      throw new Error("chromium gone");
    });

    await expect(disposeRuntimeProcessResources()).resolves.toBeUndefined();

    expect(mocks.killAllShellTasks).toHaveBeenCalledTimes(1);
    expect(mocks.stopAllFileContextWatchers).toHaveBeenCalledTimes(1);
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining("workspace change feeds failed: watcher close failed"),
        expect.stringContaining("warm browsers failed: chromium gone")
      ])
    );
  });

  it("does not let a wedged browser close hang the exit", async () => {
    vi.useFakeTimers();
    mocks.disposeAllWarmBrowsers.mockImplementationOnce(() => new Promise<undefined>(() => {}));

    const done = disposeRuntimeProcessResources({ warmBrowserTimeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(done).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("warm browsers did not close within 1000ms")
    );
  });

  it("does not let a stuck symbol index write hang the exit", async () => {
    vi.useFakeTimers();
    mocks.flushSymbolIndexes.mockImplementationOnce(() => new Promise<undefined>(() => {}));

    const done = disposeRuntimeProcessResources();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(done).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("symbol indexes did not close within 2000ms")
    );
  });
});
