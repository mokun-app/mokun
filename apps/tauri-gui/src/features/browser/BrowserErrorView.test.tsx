// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserLoadErrorView } from "../../domain/browser-pane.js";
import { BrowserErrorView } from "./BrowserErrorView.js";
import { fakePort } from "./browser-test-support.js";
import { useBrowserTaskRestart } from "./use-browser-task-restart.js";
import { START_RECHECK_DELAYS_MS } from "./use-browser-launchpad.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const loadError: BrowserLoadErrorView = {
  url: "http://localhost:5173/",
  message: "Connection refused",
  code: "ERR_CONNECTION_REFUSED",
  task: {
    taskId: "t9",
    command: "npm run dev",
    status: "exited",
    exitCode: 1,
    log: ["error: port in use", "exit 1"]
  }
};

describe("BrowserErrorView with a task", () => {
  it("shows command, exit state and the last log lines, and restarts the task", () => {
    const restart = vi.fn();
    const { container, getByText } = render(
      <BrowserErrorView
        mode="light"
        loadError={loadError}
        onRetry={() => {}}
        taskRestart={{ restarting: false, error: null, restart }}
      />
    );
    const panel = container.querySelector('[data-role="dev-task"]');
    expect(panel?.textContent).toContain("npm run dev");
    expect(panel?.textContent).toContain("Exited with code 1");
    expect(panel?.querySelector("pre")?.textContent).toBe("error: port in use\nexit 1");
    fireEvent.click(getByText("Restart"));
    expect(restart).toHaveBeenCalledWith("t9");
  });

  it("shows the restart error inline and nothing task-related without a task", () => {
    const { container, rerender } = render(
      <BrowserErrorView
        mode="light"
        loadError={loadError}
        onRetry={() => {}}
        taskRestart={{
          restarting: false,
          error: "Tasks restart from this computer only.",
          restart: () => {}
        }}
      />
    );
    expect(container.textContent).toContain("Tasks restart from this computer only.");
    rerender(
      <BrowserErrorView
        mode="light"
        loadError={{ url: loadError.url, message: loadError.message, code: loadError.code }}
        onRetry={() => {}}
      />
    );
    expect(container.querySelector('[data-role="dev-task"]')).toBeNull();
    expect(container.textContent).not.toContain("Restart");
  });
});

describe("useBrowserTaskRestart", () => {
  it("restarts, then reloads with growing pauses until the error is gone", async () => {
    vi.useFakeTimers();
    const port = fakePort();
    const reload = vi.fn();
    const { result, rerender } = renderHook(
      ({ failed }) => useBrowserTaskRestart(port, failed, reload),
      { initialProps: { failed: true } }
    );
    act(() => result.current.restart("t9"));
    expect(result.current.restarting).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_RECHECK_DELAYS_MS[0]!);
    });
    expect(port.restartTask).toHaveBeenCalledWith("t9");
    expect(reload).toHaveBeenCalledTimes(1);
    rerender({ failed: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_RECHECK_DELAYS_MS[1]!);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(result.current.restarting).toBe(false);
  });

  it("gives up after the last pause and reports a refused restart", async () => {
    vi.useFakeTimers();
    const port = fakePort();
    const reload = vi.fn();
    const { result } = renderHook(() => useBrowserTaskRestart(port, true, reload));
    act(() => result.current.restart("t9"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_RECHECK_DELAYS_MS.reduce((a, b) => a + b, 0) + 10);
    });
    expect(reload).toHaveBeenCalledTimes(START_RECHECK_DELAYS_MS.length);
    expect(result.current.restarting).toBe(false);
    vi.mocked(port.restartTask).mockResolvedValueOnce({ ok: false, reason: "refused" });
    act(() => result.current.restart("t9"));
    await vi.waitFor(() => expect(result.current.error).toBe("refused"));
    expect(result.current.restarting).toBe(false);
  });
});
