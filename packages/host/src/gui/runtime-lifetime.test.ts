import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";

import { cleanupOnParentDeathOrSignal } from "./boot-log.js";
import { runtimeTasks, runtimeWork } from "./runtime-lifecycle.js";
import { createRuntimeLifetime, type LifetimeHost, type RuntimeWork } from "./runtime-lifetime.js";

afterEach(() => vi.useRealTimers());

function host(state: { clients: number; work: RuntimeWork }) {
  return {
    clients: () => state.clients,
    work: () => state.work,
    shared: vi.fn(),
    end: vi.fn<LifetimeHost["end"]>()
  };
}

const options = { graceMs: 1_000, askLimitMs: 4_000 };

describe("createRuntimeLifetime", () => {
  it("stays owned when nobody else is connected", () => {
    const owner = host({ clients: 0, work: "idle" });
    const control = createRuntimeLifetime(owner, options);
    expect(control.handOver()).toBe(false);
    expect(control.lifetime()).toBe("owned");
    expect(owner.shared).not.toHaveBeenCalled();
  });

  it("is shared once another client is there and ends one grace after the last left", async () => {
    vi.useFakeTimers();
    const state = { clients: 2, work: "idle" as RuntimeWork };
    const owner = host(state);
    const control = createRuntimeLifetime(owner, options);
    expect(control.handOver()).toBe(true);
    expect(owner.shared).toHaveBeenCalledTimes(1);
    state.clients = 1;
    await vi.advanceTimersByTimeAsync(5_000);
    state.clients = 0;
    await vi.advanceTimersByTimeAsync(700);
    expect(owner.end).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(owner.end).toHaveBeenCalledExactlyOnceWith("idle");
  });

  it("never ends while a run or a background command is going", async () => {
    vi.useFakeTimers();
    const owner = host({ clients: 0, work: "working" });
    createRuntimeLifetime(owner, { ...options, initial: "clients" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(owner.end).not.toHaveBeenCalled();
  });

  it("does not end while a request is being answered and restarts the grace after it", async () => {
    vi.useFakeTimers();
    const owner = host({ clients: 0, work: "idle" });
    const control = createRuntimeLifetime(owner, { ...options, initial: "clients" });
    await vi.advanceTimersByTimeAsync(700);
    const answered = control.request();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(owner.end).not.toHaveBeenCalled();
    answered();
    answered();
    await vi.advanceTimersByTimeAsync(800);
    control.request()();
    await vi.advanceTimersByTimeAsync(800);
    expect(owner.end).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect(owner.end).toHaveBeenCalledExactlyOnceWith("idle");
  });

  it("names a running action as work for /api/activity, a request that only reads not", () => {
    const owner = host({ clients: 3, work: "idle" });
    const control = createRuntimeLifetime(owner, options);
    const read = control.request();
    expect(control.work()).toBe("idle");
    const action = control.request("action");
    expect(control.work()).toBe("working");
    action();
    read();
    expect(control.work()).toBe("idle");
  });

  it("keeps an unanswered question past the grace, up to the unattended limit", async () => {
    vi.useFakeTimers();
    const owner = host({ clients: 0, work: "waiting" });
    createRuntimeLifetime(owner, { ...options, initial: "clients" });
    await vi.advanceTimersByTimeAsync(3_500);
    expect(owner.end).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(owner.end).toHaveBeenCalledExactlyOnceWith("unattended");
  });

  it("does not count time the machine slept", async () => {
    vi.useFakeTimers();
    const owner = host({ clients: 0, work: "idle" });
    createRuntimeLifetime(owner, { ...options, initial: "clients" });
    vi.setSystemTime(Date.now() + 3_600_000);
    await vi.advanceTimersByTimeAsync(250);
    expect(owner.end).not.toHaveBeenCalled();
  });
});

describe("a runtime whose starter dies with clients connected", () => {
  it("outlives the starter and ends a grace after the last socket closed", async () => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    const open = () => [...server.clients].filter((ws) => ws.readyState === ws.OPEN).length;
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as { port: number };
    const connect = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      await new Promise((resolve) => ws.once("open", resolve));
      return ws;
    };
    const close = async (ws: WebSocket) => {
      const closed = new Promise((resolve) => ws.once("close", resolve));
      ws.close();
      await closed;
    };
    const first = await connect();
    const second = await connect();
    await vi.waitFor(() => expect(open()).toBe(2));

    const cleanup = vi.fn(async () => {});
    const control = createRuntimeLifetime(
      {
        clients: open,
        work: () => "idle",
        shared: () => {},
        end: () => void cleanup()
      },
      { graceMs: 400 }
    );
    const stdin = Object.assign(new EventEmitter(), { resume: () => {} });
    const stopWatching = cleanupOnParentDeathOrSignal(cleanup, undefined, {
      stdin,
      env: { MOKUN_STOP_ON_STDIN_EOF: "1" },
      keepsRunning: () => control.handOver()
    });
    stdin.emit("end");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await close(first);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(cleanup).not.toHaveBeenCalled();
    const lastClosedAt = Date.now();
    await close(second);
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(1), { timeout: 3_000 });
    expect(Date.now() - lastClosedAt).toBeGreaterThanOrEqual(390);
    stopWatching();
    control.stop();
    server.close();
  });
});

describe("runtimeWork", () => {
  const work = (...chats: Array<Record<string, unknown>>) =>
    runtimeWork({
      sessionHost: {
        liveScopes: () =>
          chats.map((chat, index) => ({
            store: {
              getState: () => ({
                sessionId: `chat-${index}`,
                generating: false,
                isLoading: false,
                generationPhase: "idle",
                ...chat
              })
            }
          }))
      } as never
    });

  it("reads busy from the chats' status", () => {
    expect(work()).toBe("idle");
    expect(work({ generationPhase: "failed" })).toBe("idle");
    expect(work({ generating: true, pendingUserInput: {} })).toBe("waiting");
    expect(work({ pendingPermission: {} })).toBe("waiting");
    expect(work({ pendingUserInput: {} }, { generating: true })).toBe("working");
  });
});

describe("runtimeWork without a chat turn", () => {
  const chat = (state: Record<string, unknown> = {}) => ({
    sessionId: "chat-0",
    store: {
      getState: () => ({
        sessionId: "chat-0",
        generating: false,
        isLoading: false,
        generationPhase: "idle",
        activeSubAgents: [],
        ...state
      })
    }
  });
  const ctx = (extra: Record<string, unknown> = {}, state?: Record<string, unknown>) =>
    ({
      sessionHost: { liveScopes: () => [chat(state)], get: () => undefined },
      ...extra
    }) as never;

  it("counts a background sub-agent", () => {
    const running = { activeSubAgents: [{ status: "running" }] };
    expect(runtimeWork(ctx({}, running))).toBe("working");
    expect(runtimeWork(ctx({}, { activeSubAgents: [{ status: "completed" }] }))).toBe("idle");
  });

  it("counts an index pass, a documentation sync and a model download", () => {
    const freshness = { indexing: () => true };
    expect(runtimeWork(ctx({ projectKnowledgeFreshness: freshness }))).toBe("working");
    expect(runtimeWork(ctx({ docsyncController: { state: { state: "syncing" } } }))).toBe(
      "working"
    );
    expect(runtimeWork(ctx({ docsyncController: { state: { state: "ready" } } }))).toBe("idle");
    const localLibrary = { status: () => ({ downloads: [{ phase: "running" }] }) };
    expect(runtimeWork(ctx({ localLibrary }))).toBe("working");
    expect(runtimeWork(ctx({ designSourceSync: { syncing: () => true } }))).toBe("working");
  });
  it("names a chat, its open question and a sub-agent as tasks, housekeeping not", () => {
    expect(runtimeTasks(ctx())).toBe(false);
    expect(runtimeTasks(ctx({}, { generating: true }))).toBe(true);
    expect(runtimeTasks(ctx({}, { pendingPermission: {} }))).toBe(true);
    expect(runtimeTasks(ctx({}, { activeSubAgents: [{ status: "running" }] }))).toBe(true);
    const housekeeping = {
      projectKnowledgeFreshness: { indexing: () => true },
      docsyncController: { state: { state: "syncing" } },
      designSourceSync: { syncing: () => true },
      localLibrary: { status: () => ({ downloads: [{ phase: "running" }] }) }
    };
    expect(runtimeWork(ctx(housekeeping))).toBe("working");
    expect(runtimeTasks(ctx(housekeeping))).toBe(false);
  });
});
