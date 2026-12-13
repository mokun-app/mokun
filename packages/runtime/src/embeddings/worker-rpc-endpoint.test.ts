/** The serving half and the thread-less peer, driven through a real `WorkerRpcClient`. */
import { afterEach, describe, expect, it } from "vitest";

import { WorkerEndpoint, type CallHandler } from "./worker-rpc-endpoint.js";
import { WorkerRemoteError, WorkerRpcClient } from "./worker-rpc-client.js";
import { spawnLoopbackWorker } from "./worker-rpc-loopback.js";

const clients: WorkerRpcClient[] = [];

function loopback(
  handlers: (endpoint: WorkerEndpoint) => Record<string, CallHandler>,
  options: ConstructorParameters<typeof WorkerRpcClient>[2] = {}
) {
  const notes: Array<[string, unknown]> = [];
  const rpc = new WorkerRpcClient(new URL("file:///unused.js"), "test", {
    ...options,
    spawn: () =>
      spawnLoopbackWorker((port) => {
        const endpoint = new WorkerEndpoint(port);
        endpoint.serve(handlers(endpoint), (method, args) => notes.push([method, args]));
      })
  });
  clients.push(rpc);
  const worker = rpc.ensureWorker()!;
  return { rpc, worker, notes };
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((rpc) => rpc.terminate()));
});

describe("WorkerEndpoint over a loopback peer", () => {
  it("answers calls in the order they were sent, with notifications between them", async () => {
    const seen: string[] = [];
    const { rpc, worker, notes } = loopback(() => ({
      note: async (args) => {
        seen.push(String(args));
        return `ack ${String(args)}`;
      }
    }));

    const first = rpc.call(worker, { type: "call", method: "note", args: "a" });
    rpc.post(worker, { type: "notify", method: "mode", args: { on: true } });
    const second = rpc.call(worker, { type: "call", method: "note", args: "b" });

    await expect(first).resolves.toMatchObject({ result: "ack a" });
    await expect(second).resolves.toMatchObject({ result: "ack b" });
    expect(seen).toEqual(["a", "b"]);
    expect(notes).toEqual([["mode", { on: true }]]);
  });

  it("rebuilds a handler's failure with its name and code, and refuses an unknown method", async () => {
    const { rpc, worker } = loopback(() => ({
      broken: async () => {
        throw Object.assign(new RangeError("page 9 out of range"), { code: "E_PAGE" });
      }
    }));

    await expect(rpc.call(worker, { type: "call", method: "broken" })).rejects.toMatchObject({
      name: "RangeError",
      message: "page 9 out of range",
      code: "E_PAGE"
    });
    await expect(rpc.call(worker, { type: "call", method: "missing" })).rejects.toBeInstanceOf(
      WorkerRemoteError
    );
  });

  it("cancels the handler of a call whose signal aborts", async () => {
    const { rpc, worker } = loopback(() => ({
      slow: (_args, { signal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("stopped")))
        )
    }));
    const controller = new AbortController();

    const call = rpc.call(worker, { type: "call", method: "slow" }, { signal: controller.signal });
    controller.abort();

    await expect(call).rejects.toThrow("stopped");
  });

  it("clones every message: a function in the arguments fails like it would for a real worker, and the other side never shares objects", async () => {
    const received: unknown[] = [];
    const { rpc, worker } = loopback(() => ({
      keep: async (args) => {
        received.push(args);
        return args;
      }
    }));
    const payload = { rows: [1, 2, 3] };

    const reply = await rpc.call(worker, { type: "call", method: "keep", args: payload });
    await expect(
      rpc.call(worker, { type: "call", method: "keep", args: { later: () => 1 } })
    ).rejects.toThrow();

    expect(received[0]).toEqual(payload);
    expect(received[0]).not.toBe(payload);
    expect(reply.result).not.toBe(received[0]);
  });

  it("emits events and makes reverse calls the owner answers, buffers moving", async () => {
    const events: Array<[string, unknown]> = [];
    const { rpc, worker } = loopback(
      (peer) => ({
        embed: async () => {
          const rows = (await peer.call("embed", { texts: ["x"] })) as { data: Float32Array };
          peer.emit("embedded", rows.data.length);
          return rows.data.length;
        }
      }),
      {
        onEvent: (event) => events.push([event.event, event.data]),
        onRequest: async () => {
          const data = new Float32Array([0.5, 1.5]);
          return { result: { data }, transfer: [data.buffer] };
        }
      }
    );

    await expect(rpc.call(worker, { type: "call", method: "embed" })).resolves.toMatchObject({
      result: 2
    });

    expect(events).toEqual([["embedded", 2]]);
  });

  it("reports the peer's end as an exit and disposes it", async () => {
    let disposed = false;
    const rpc = new WorkerRpcClient(new URL("file:///unused.js"), "test", {
      spawn: () =>
        spawnLoopbackWorker((port) => {
          new WorkerEndpoint(port).serve({ hang: () => new Promise(() => undefined) });
          return { dispose: () => void (disposed = true) };
        })
    });
    clients.push(rpc);
    const worker = rpc.ensureWorker()!;
    const hanging = rpc.call(worker, { type: "call", method: "hang" });

    await worker.terminate();

    await expect(hanging).rejects.toThrow(/exited with code 1/);
    expect(disposed).toBe(true);
    expect(rpc.isRunning()).toBe(false);
  });
});
