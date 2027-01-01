// What the server does with a shared runtime's lifetime owner, over real sockets.
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { classifyExecuteResult, decodeIpcResponse } from "./browser.js";
import { IpcServer } from "./ipc-server.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { RuntimeLifecyclePort, RuntimeWork } from "./runtime-lifecycle-port.js";

let server: IpcServer | undefined;

afterEach(() => {
  server?.stop();
  server = undefined;
});

async function serve(state: { work: RuntimeWork; ending: boolean; tasks?: boolean }) {
  const lifecycle = {
    requestStarted: vi.fn(() => () => {}),
    work: () => state.work,
    tasks: () => state.tasks ?? false,
    ending: () => state.ending,
    identity: () => ({
      instanceId: "i-1",
      lifetime: "clients" as const,
      sandboxFloor: null,
      features: []
    }),
    release: () => true
  } satisfies RuntimeLifecyclePort;
  const deps = {
    store: {
      getState: () => ({ sessionId: "chat-1", generating: false, generationPhase: "idle" }),
      subscribe: () => () => {}
    },
    runtimeLifecycle: lifecycle
  } as unknown as IpcServerDeps;
  server = new IpcServer(deps, 0, { authToken: "lifetime-secret" });
  const base = `http://127.0.0.1:${await server.start()}`;
  const call = (route: string, init: RequestInit = {}) =>
    fetch(`${base}${route}`, { ...init, headers: { "X-Mokun-Token": "lifetime-secret" } });
  return { lifecycle, call };
}

describe("observing routes", () => {
  it("are not use of the runtime, however often they are polled", async () => {
    const { lifecycle, call } = await serve({ work: "idle", ending: false });
    for (let poll = 0; poll < 3; poll++) {
      await (await call("/health")).text();
      await (await call("/api/activity")).text();
      await sleep(5);
    }
    expect(lifecycle.requestStarted).not.toHaveBeenCalled();
    await (await call("/api/models")).text();
    expect(lifecycle.requestStarted).toHaveBeenCalledTimes(1);
  });
});

describe("/api/activity", () => {
  it("reports the lifetime owner's work as busy, a waiting question included", async () => {
    const state = { work: "idle" as RuntimeWork, ending: false };
    const { call } = await serve(state);
    const activity = async () => (await call("/api/activity")).json();
    expect(await activity()).toEqual({
      busy: false,
      tasks: false,
      downloading: false,
      work: "idle",
      running: []
    });
    for (const work of ["working", "waiting"] as const) {
      state.work = work;
      expect(await activity()).toMatchObject({
        busy: true,
        tasks: false,
        downloading: false,
        work
      });
    }
  });

  it("says apart from busy whether someone's task is going", async () => {
    const state = { work: "working" as RuntimeWork, ending: false, tasks: false };
    const { call } = await serve(state);
    const tasks = async () =>
      ((await (await call("/api/activity")).json()) as { tasks: boolean }).tasks;
    expect(await tasks()).toBe(false);
    state.tasks = true;
    expect(await tasks()).toBe(true);
  });
});

describe("a runtime that is ending", () => {
  it("refuses every request with a reason the client keeps", async () => {
    const { lifecycle, call } = await serve({ work: "idle", ending: true });
    const response = await call("/api/action", {
      method: "POST",
      body: JSON.stringify({ id: "a1", method: "listSessions" })
    });
    expect(response.status).toBe(503);
    const decoded = decodeIpcResponse(await response.json())!;
    expect(classifyExecuteResult(decoded)).toEqual({
      kind: "envelopeError",
      id: "unknown",
      code: 503,
      message: "This runtime is shutting down",
      reason: "runtime_ending"
    });
    expect((await call("/health")).status).toBe(503);
    expect(lifecycle.requestStarted).not.toHaveBeenCalled();
  });

  it("answers on its open listener after its sockets are gone", async () => {
    const state = { work: "idle" as RuntimeWork, ending: false };
    const { call } = await serve(state);
    state.ending = true;
    server!.quiesce();
    expect((await call("/api/state")).status).toBe(503);
  });
});

describe("an error's reason", () => {
  it("is on the wire for an unknown method", async () => {
    const { call } = await serve({ work: "idle", ending: false });
    const response = await call("/api/action", {
      method: "POST",
      body: JSON.stringify({ id: "a2", method: "noSuchMethod" })
    });
    expect(response.status).toBe(404);
    expect(decodeIpcResponse(await response.json())?.error).toEqual({
      code: 404,
      message: "Unknown action: noSuchMethod",
      reason: "unknown_action"
    });
  });
});
