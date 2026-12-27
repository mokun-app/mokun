// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { TrayPayload } from "../domain/tray-menu.js";
import { agentRunId, runOpenId } from "../domain/tray-menu.js";
import type { TrayBridge } from "../infrastructure/tauri/tray-bridge.js";
import { backgroundChatExecute } from "../infrastructure/tauri/desktop-bridge.js";
import { useTraySync, type TraySyncInput } from "./use-tray-sync.js";

const bridge = vi.hoisted(() => ({
  current: null as unknown,
  available: true
}));
vi.mock("../infrastructure/tauri/tray-bridge.js", () => ({
  trayBridgeAvailable: () => bridge.available,
  createTrayBridge: () => bridge.current
}));

vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  backgroundChatExecute: vi.fn(() =>
    Promise.resolve({ kind: "ok", id: "bg", result: { success: true, sessionId: "bg-run" } })
  )
}));

const STATUS = {
  keepAlive: true,
  waiting: [{ sessionId: "s1", agent: "digest", title: "Digest", projectId: "p1" }],
  tray: {
    waiting: [{ sessionId: "s1", title: "Digest", projectId: "p1", label: "Digest: open chat" }],
    agents: [{ name: "digest", title: "Digest", projectId: "p1", paused: false }],
    pausedAll: false
  }
};

function fakeBridge() {
  const updates: TrayPayload[] = [];
  let actionHandler: (id: string) => void = () => {};
  let quitHandler: () => void = () => {};
  const quit = vi.fn(() => Promise.resolve());
  const cancelQuit = vi.fn(() => Promise.resolve());
  const update = vi.fn((payload: TrayPayload) => {
    updates.push(payload);
    return Promise.resolve({ mode: "tray" as const, flatpak: false });
  });
  const value: TrayBridge = {
    update,
    status: vi.fn(),
    onAction: (handler) => {
      actionHandler = handler;
      return Promise.resolve(() => {});
    },
    onQuitRequest: (handler) => {
      quitHandler = handler;
      return Promise.resolve(() => {});
    },
    quit,
    cancelQuit,
    autostart: vi.fn(),
    setAutostart: vi.fn()
  };
  return {
    value,
    update,
    updates,
    quit,
    cancelQuit,
    ask: () => quitHandler(),
    act: (id: string) => actionHandler(id)
  };
}

function input(
  overrides: Partial<TraySyncInput> = {},
  connection = "ready",
  status: unknown = STATUS
) {
  const executeRaw = vi.fn((method: string) =>
    Promise.resolve({
      kind: "ok" as const,
      id: "1",
      result:
        method === "listAgents"
          ? { success: true, projectId: "p1", agents: [{ name: "digest", source: "user" }] }
          : method === "runAgent"
            ? { success: true, sessionId: "run1" }
            : { success: true }
    })
  );
  const value: TraySyncInput = {
    enabled: true,
    chatStore: { executeRaw } as unknown as ChatStore,
    view: {
      connection,
      stream: { scalars: { agentsStatus: status } }
    } as unknown as ShellChatView,
    projects: [
      { id: "p1", name: "Alpha", workspaceRoot: "/a" },
      { id: "shared", name: "Chat", workspaceRoot: "/c", isSharedChatSpace: true }
    ],
    activeProjectId: "p1",
    codeInFront: false,
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    leave: vi.fn(),
    ...overrides
  };
  return { value, executeRaw };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useTraySync", () => {
  it("sends the status once the runtime is ready, and keeps it while the runtime is away", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const { rerender } = renderHook((props: TraySyncInput) => useTraySync(props), {
      initialProps: input({}, "connecting").value
    });
    // Nothing before the first real status: an autostarted launch would misread it.
    expect(fake.update).not.toHaveBeenCalled();
    rerender(input().value);
    await act(async () => {});
    expect(fake.updates.at(-1)).toMatchObject({ keepAlive: true, attention: true });
    const before = fake.update.mock.calls.length;
    // A connection that is not ready says nothing about the agents: no keep-alive loss, however long.
    for (const connection of ["connecting", "disconnected"]) {
      rerender(input({}, connection).value);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
    }
    expect(fake.update.mock.calls.length).toBe(before);
    rerender(input({}, "ready", { keepAlive: false, tray: { waiting: [], agents: [] } }).value);
    await act(async () => {});
    expect(fake.updates.at(-1)).toMatchObject({ keepAlive: false, attention: false, items: [] });
  });

  it("lists the waiting runs of the background chat runtime next to the foreground ones", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    renderHook(() =>
      useTraySync(
        input({
          backgroundTray: {
            waiting: [{ sessionId: "c1", title: "Notes", projectId: "", label: "" }],
            agents: [],
            pausedAll: false
          }
        }).value
      )
    );
    await act(async () => {});
    const texts = fake.updates.at(-1)?.items.map((item) => ("text" in item ? item.text : ""));
    expect(texts?.some((entry) => entry.includes("Digest") && entry.includes("open chat"))).toBe(
      true
    );
    expect(texts?.some((entry) => entry.includes("Notes"))).toBe(true);
  });

  it("keeps the shell alive for a background code runtime even when the main runtime is away", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const { rerender } = renderHook((props: TraySyncInput) => useTraySync(props), {
      initialProps: input({ extraKeepAlive: true }).value
    });
    await act(async () => {});
    rerender(input({ extraKeepAlive: true }, "disconnected").value);
    await act(async () => {});
    expect(fake.updates.at(-1)?.keepAlive).toBe(true);
  });

  it("sends the same state again, backing off, until the shell takes it", async () => {
    const fake = fakeBridge();
    fake.update.mockRejectedValueOnce(new Error("busy")).mockRejectedValueOnce(new Error("busy"));
    bridge.current = fake.value;
    renderHook(() => useTraySync(input().value));
    await act(async () => {});
    expect(fake.update).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fake.update).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(fake.update).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fake.update).toHaveBeenCalledTimes(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fake.update).toHaveBeenCalledTimes(3);
  });

  it("Run now opens the run in the project the runtime keeps it in, and only once per click burst", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const { value, executeRaw } = input({ activeProjectId: "p1" });
    renderHook(() => useTraySync(value));
    await act(async () => {});
    const id = agentRunId("p1", "digest");
    await act(async () => {
      fake.act(id);
      fake.act(id);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(executeRaw.mock.calls.filter(([method]) => method === "runAgent")).toHaveLength(1);
    // The listed agent is app-wide, so its run lives in the shared chat space, not in "p1".
    expect(executeRaw).toHaveBeenCalledWith("openChatProject", {
      projectId: "shared",
      sessionId: "run1"
    });
  });

  it("Run now and Pause all on background rows go to the background runtime", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const { value, executeRaw } = input();
    renderHook(() =>
      useTraySync({
        ...value,
        backgroundTray: {
          waiting: [],
          agents: [{ name: "mail", title: "Mail", projectId: "", paused: false }],
          pausedAll: false
        }
      })
    );
    await act(async () => {});
    await act(async () => {
      fake.act(agentRunId("", "mail"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(backgroundChatExecute).toHaveBeenCalledWith("runAgent", expect.anything());
    expect(executeRaw.mock.calls.some(([method]) => method === "runAgent")).toBe(false);
    await act(async () => {
      fake.act("agents-pause");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(backgroundChatExecute).toHaveBeenCalledWith("setAgentsPaused", { paused: true });
    expect(executeRaw).toHaveBeenCalledWith("setAgentsPaused", { paused: true }, undefined);
  });

  it("does not open a waiting run of the background runtime: that would end the run", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const notify = vi.fn();
    const { value, executeRaw } = input({ notify });
    renderHook(() =>
      useTraySync({
        ...value,
        backgroundTray: {
          waiting: [{ sessionId: "bg1", title: "Mail", projectId: "p1", label: "Mail: ask" }],
          agents: [],
          pausedAll: false
        }
      })
    );
    await act(async () => {});
    await act(async () => {
      fake.act(runOpenId("bg1"));
    });
    expect(value.openChatProject).not.toHaveBeenCalled();
    expect(executeRaw.mock.calls.some(([method]) => method === "openChatProject")).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("background"));
  });

  it("says why Run now failed instead of staying silent", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const notify = vi.fn();
    const { value, executeRaw } = input({ notify });
    executeRaw.mockImplementation((method: string) =>
      Promise.resolve({
        kind: "ok" as const,
        id: "1",
        result:
          method === "runAgent"
            ? {
                success: false,
                error: "blocked: needs_trust:digest",
                blocked: {
                  problems: [
                    { code: "needs_trust", subject: "digest", text: "It has not been trusted." }
                  ]
                }
              }
            : { success: true }
      })
    );
    renderHook(() => useTraySync(value));
    await act(async () => {});
    await act(async () => {
      fake.act(agentRunId("p1", "digest"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("not been trusted"));
  });

  it("holds a quit question until the person answers it, then quits or keeps running", async () => {
    const fake = fakeBridge();
    bridge.current = fake.value;
    const { result } = renderHook((props: TraySyncInput) => useTraySync(props), {
      initialProps: input().value
    });
    await act(async () => {});
    expect(result.current).toBeNull();
    act(() => fake.ask());
    expect(result.current).not.toBeNull();
    act(() => result.current?.keepRunning());
    expect(fake.cancelQuit).toHaveBeenCalledTimes(1);
    expect(fake.quit).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
    act(() => fake.ask());
    act(() => result.current?.confirm());
    expect(fake.quit).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();
  });
});
