// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BrowserDevtoolsAnswer, DevtoolsLogs } from "../../domain/browser-devtools.js";
import { useBrowserDevtools } from "./use-browser-devtools.js";

function logs(cursor: string, tabId = "t1"): DevtoolsLogs {
  return {
    tabId,
    cursor,
    console: {
      rows: [],
      counts: { error: 0, warning: 0, info: 0, debug: 0, total: 0 },
      omitted: 0
    },
    network: { rows: [], counts: { total: 0, failed: 0, pending: 0 }, omitted: 0 }
  };
}

function portReturning(...answers: BrowserDevtoolsAnswer[]) {
  const devtools = vi.fn(async (): Promise<BrowserDevtoolsAnswer> => {
    return answers[Math.min(devtools.mock.calls.length - 1, answers.length - 1)]!;
  });
  return { devtools };
}

describe("useBrowserDevtools", () => {
  it("reads once, then hands the cursor back when the log revision moves", async () => {
    const port = portReturning(
      { kind: "logs", logs: logs("c1") },
      { kind: "unchanged", tabId: "t1", cursor: "c1" }
    );
    const { result, rerender } = renderHook(
      ({ revision }) => useBrowserDevtools(port, "s1", "t1", revision),
      { initialProps: { revision: 1 } }
    );
    await waitFor(() => expect(result.current.logs?.cursor).toBe("c1"));
    expect(port.devtools).toHaveBeenLastCalledWith({ tabId: "t1" });
    rerender({ revision: 2 });
    await waitFor(() => expect(port.devtools).toHaveBeenCalledTimes(2));
    expect(port.devtools).toHaveBeenLastCalledWith({ tabId: "t1", cursor: "c1" });
    // `unchanged` keeps what is shown.
    expect(result.current.logs?.cursor).toBe("c1");
  });

  it("does not ask again while nothing changed", async () => {
    const port = portReturning({ kind: "logs", logs: logs("c1") });
    const { result, rerender } = renderHook(() => useBrowserDevtools(port, "s1", "t1", 1));
    await waitFor(() => expect(result.current.logs).not.toBeNull());
    rerender();
    expect(port.devtools).toHaveBeenCalledTimes(1);
  });

  it("forgets the log and the cursor when the tab changes", async () => {
    const port = portReturning(
      { kind: "logs", logs: logs("c1") },
      { kind: "logs", logs: logs("d1", "t2") }
    );
    const { result, rerender } = renderHook(
      ({ tabId }) => useBrowserDevtools(port, "s1", tabId, 1),
      { initialProps: { tabId: "t1" } }
    );
    await waitFor(() => expect(result.current.logs?.tabId).toBe("t1"));
    rerender({ tabId: "t2" });
    await waitFor(() => expect(result.current.logs?.tabId).toBe("t2"));
    expect(port.devtools).toHaveBeenLastCalledWith({ tabId: "t2" });
  });

  it("keeps the log shown when a later read fails and reports the reason", async () => {
    const port = portReturning(
      { kind: "logs", logs: logs("c1") },
      { kind: "failed", reason: "gone" }
    );
    const { result, rerender } = renderHook(
      ({ revision }) => useBrowserDevtools(port, "s1", "t1", revision),
      { initialProps: { revision: 1 } }
    );
    await waitFor(() => expect(result.current.logs).not.toBeNull());
    rerender({ revision: 2 });
    await waitFor(() => expect(result.current.error).toBe("gone"));
    expect(result.current.logs?.cursor).toBe("c1");
  });
});
