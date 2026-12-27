// What a shared runtime's lifetime owner hears: every admitted request until its response
// closed, and an action until it settled.
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createClientActionExecutor } from "./client-action-executor.js";
import { IpcAuthThrottle } from "./ipc-auth-throttle.js";
import { admitIpcRequest } from "./ipc-request-admission.js";
import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";

let server: Server | undefined;

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

function port() {
  const open = { count: 0, started: 0 };
  const lifecycle = {
    requestStarted: () => {
      open.count += 1;
      open.started += 1;
      return () => void (open.count -= 1);
    },
    ending: () => false
  } as unknown as RuntimeLifecyclePort;
  return { open, lifecycle };
}

describe("admitIpcRequest", () => {
  async function serve(lifecycle: RuntimeLifecyclePort) {
    server = createServer((req, res) => {
      const gate = {
        companionAccess: undefined,
        authThrottle: new IpcAuthThrottle({ onFailure: () => {}, onLockout: () => {} }),
        lifecycle,
        identify: (token: unknown) => (token === "t" ? { kind: "shared" as const } : null)
      };
      const admission = admitIpcRequest(gate, req, res);
      if (admission.admitted && admission.url.pathname === "/quick") res.end("ok");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("holds a request until it is answered or its caller gave up", async () => {
    const { open, lifecycle } = port();
    const url = await serve(lifecycle);
    const headers = { "x-mokun-token": "t" };
    await (await fetch(`${url}/quick`, { headers })).text();
    await vi.waitFor(() => expect(open).toEqual({ count: 0, started: 1 }));

    const caller = new AbortController();
    const slow = fetch(`${url}/slow`, { headers, signal: caller.signal }).catch(() => "gone");
    await vi.waitFor(() => expect(open.count).toBe(1));
    await sleep(20);
    expect(open.count).toBe(1);
    caller.abort();
    await slow;
    await vi.waitFor(() => expect(open.count).toBe(0));
  });

  it("does not count a caller that is turned away", async () => {
    const { open, lifecycle } = port();
    const url = await serve(lifecycle);
    const response = await fetch(`${url}/quick`, { headers: { "x-mokun-token": "no" } });
    expect(response.status).toBe(401);
    expect(open.started).toBe(0);
  });
});

describe("createClientActionExecutor", () => {
  it("holds an action until it settled, whatever became of the response", async () => {
    const { open, lifecycle } = port();
    let finish!: () => void;
    let fail = false;
    const execute = createClientActionExecutor(
      {
        deps: { runtimeLifecycle: lifecycle } as never,
        actionRouter: {
          execute: () =>
            fail
              ? Promise.reject(new Error("refused"))
              : new Promise((resolve) => (finish = () => resolve({ ok: true })))
        } as never,
        clientAuthTier: "local",
        companionAccess: undefined,
        deviceSockets: {} as never,
        emitAudit: () => {}
      },
      { headers: {}, socket: {} } as never,
      { kind: "shared" }
    );
    const pending = execute("exportBackup", {}, undefined, AbortSignal.abort());
    expect(open.count).toBe(1);
    finish();
    await pending;
    expect(open.count).toBe(0);
    fail = true;
    await expect(execute("exportBackup", {}, undefined)).rejects.toThrow("refused");
    expect(open.count).toBe(0);
  });
});
