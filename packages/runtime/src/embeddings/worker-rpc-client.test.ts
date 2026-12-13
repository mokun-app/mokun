import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SHARE_ENV } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  WorkerRemoteError,
  WorkerReplyTimeoutError,
  WorkerRpcClient,
  type WorkerRpcClientOptions
} from "./worker-rpc-client.js";

function workerScript(source: string): URL {
  const file = path.join(makeTempDirSync("mokun-worker-rpc-"), "worker.mjs");
  writeFileSync(file, `import { parentPort } from "node:worker_threads";\n${source}\n`);
  return pathToFileURL(file);
}

const SILENT = workerScript(`parentPort.on("message", () => {});`);
const ECHO = workerScript(
  `parentPort.on("message", (msg) => parentPort.postMessage({ type: "ok", id: msg.id, echo: msg.value }));`
);

const QUITS = workerScript(`parentPort.on("message", () => process.exit(0));`);
const DELAYED = workerScript(
  `parentPort.on("message", (msg) => setTimeout(() => parentPort.postMessage({ type: "ok", id: msg.id }), 100));`
);

const clients: WorkerRpcClient[] = [];
function client(
  url: URL,
  replyTimeoutMs?: number,
  options: WorkerRpcClientOptions = {}
): WorkerRpcClient {
  const rpc = new WorkerRpcClient(
    url,
    "test",
    replyTimeoutMs === undefined ? options : { ...options, replyTimeoutMs }
  );
  clients.push(rpc);
  return rpc;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(clients.splice(0).map((rpc) => rpc.terminate()));
});

describe("WorkerRpcClient reply timeout", () => {
  it("rejects a call a live worker never answers and drops that worker", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rpc = client(SILENT, 50);
    const worker = rpc.ensureWorker();
    expect(worker).not.toBeNull();

    await expect(rpc.call(worker!, { type: "score" })).rejects.toBeInstanceOf(
      WorkerReplyTimeoutError
    );
    expect(rpc.isRunning()).toBe(false);
    expect(log).toHaveBeenCalledWith("[test] worker sent no reply within 50ms — terminating it");

    const fresh = rpc.ensureWorker();
    expect(fresh).not.toBeNull();
    expect(fresh).not.toBe(worker);
  });

  it("resolves answered calls and leaves the worker running", async () => {
    const rpc = client(ECHO, 5_000);
    const worker = rpc.ensureWorker()!;

    await expect(rpc.call(worker, { value: 7 })).resolves.toMatchObject({ type: "ok", echo: 7 });
    expect(rpc.isRunning()).toBe(true);
  });

  it("keeps waiting without a reply timeout", async () => {
    const rpc = client(SILENT);
    const worker = rpc.ensureWorker()!;

    const outcome = await Promise.race([
      rpc.call(worker, { type: "score" }).then(
        () => "settled",
        () => "settled"
      ),
      new Promise((resolve) => setTimeout(() => resolve("pending"), 100))
    ]);
    expect(outcome).toBe("pending");
    expect(rpc.isRunning()).toBe(true);
  });
});

describe("WorkerRpcClient entry", () => {
  it("spawns nothing when the entry file is not built (a source run)", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const missing = pathToFileURL(
      path.join(makeTempDirSync("mokun-worker-rpc-"), "reranker-worker.js")
    );
    const rpc = client(missing);

    expect(rpc.ensureWorker()).toBeNull();
    expect(rpc.ensureWorker()).toBeNull();
    expect(rpc.isRunning()).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      "[test] worker entry not built in this runtime — running in-process"
    );
  });
});

describe("WorkerRpcClient worker lifecycle", () => {
  it("rejects a pending call when the worker exits cleanly without answering", async () => {
    const rpc = client(QUITS);
    const worker = rpc.ensureWorker()!;

    await expect(rpc.call(worker, { type: "score" })).rejects.toThrow(/exited with code 0/);
    expect(rpc.isRunning()).toBe(false);
  });

  it("leaves no pending entry or timer behind when the message cannot be posted", async () => {
    const rpc = client(SILENT, 60);
    const worker = rpc.ensureWorker()!;

    await expect(rpc.call(worker, { notCloneable: () => undefined })).rejects.toThrow();
    // A leaked reply timer would terminate the worker once it fires.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(rpc.isRunning()).toBe(true);
  });

  it("a late failure of a replaced worker does not fail the current worker's call", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rpc = client(DELAYED, 5_000);
    const stale = rpc.ensureWorker()!;
    stale.emit("exit", 1);
    expect(rpc.isRunning()).toBe(false);

    const current = rpc.ensureWorker()!;
    expect(current).not.toBe(stale);
    const call = rpc.call(current, { type: "score" });
    stale.emit("error", new Error("late failure of the old worker"));
    stale.emit("exit", 1);

    await expect(call).resolves.toMatchObject({ type: "ok" });
    expect(rpc.isRunning()).toBe(true);
    await stale.terminate();
  });
});

describe("WorkerRpcClient two-way messages", () => {
  it("starts the worker with the options of the spawn that happens", async () => {
    const reports = workerScript(
      `import { workerData } from "node:worker_threads";
       parentPort.on("message", (msg) => parentPort.postMessage({ type: "ok", id: msg.id, seen: workerData.n, home: process.env.MOKUN_RPC_TEST }));`
    );
    process.env.MOKUN_RPC_TEST = "shared";
    try {
      let spawns = 0;
      const rpc = client(reports, undefined, {
        worker: () => ({ workerData: { n: ++spawns }, env: SHARE_ENV })
      });
      const first = rpc.ensureWorker()!;
      await expect(rpc.call(first, {})).resolves.toMatchObject({ seen: 1, home: "shared" });
      await rpc.terminate();
      await expect(rpc.call(rpc.ensureWorker()!, {})).resolves.toMatchObject({ seen: 2 });
    } finally {
      delete process.env.MOKUN_RPC_TEST;
    }
  });

  it("moves a transferred buffer instead of copying it", async () => {
    const sizes = workerScript(
      `parentPort.on("message", (msg) => parentPort.postMessage({ type: "ok", id: msg.id, bytes: msg.data.byteLength }));`
    );
    const rpc = client(sizes);
    const data = new Float32Array([1, 2, 3]);

    const reply = await rpc.call(rpc.ensureWorker()!, { data }, { transfer: [data.buffer] });

    expect(reply.bytes).toBe(12);
    expect(data.byteLength).toBe(0);
  });

  it("hands events to the owner and answers the worker's own requests", async () => {
    const chatty = workerScript(
      `let asked = 0;
       parentPort.on("message", (msg) => {
         if (msg.type === "reply") {
           parentPort.postMessage({ type: "event", event: "answer", data: msg.error ? { error: msg.error, name: msg.errorInfo.name } : msg.result });
           return;
         }
         parentPort.postMessage({ type: "event", event: "hello", data: { n: 1 } });
         parentPort.postMessage({ type: "request", id: ++asked, method: msg.method, args: msg.args });
         parentPort.postMessage({ type: "ok", id: msg.id });
       });`
    );
    const events: Array<[string, unknown]> = [];
    const rpc = client(chatty, undefined, {
      onEvent: (event) => events.push([event.event, event.data]),
      onRequest: async (method, args) => {
        if (method === "double") return { result: Number(args) * 2 };
        throw Object.assign(new TypeError("no such method"), { code: "E_NOPE" });
      }
    });
    const worker = rpc.ensureWorker()!;

    await rpc.call(worker, { method: "double", args: 21 });
    await rpc.call(worker, { method: "triple", args: 1 });
    await vi.waitFor(() => expect(events.filter(([name]) => name === "answer")).toHaveLength(2));

    expect(events).toContainEqual(["hello", { n: 1 }]);
    expect(events).toContainEqual(["answer", 42]);
    expect(events).toContainEqual(["answer", { error: "no such method", name: "TypeError" }]);
  });

  it("rejects with the remote error's name and code, and with a plain Error for a string-only reply", async () => {
    const failing = workerScript(
      `parentPort.on("message", (msg) => parentPort.postMessage(msg.plain
         ? { type: "error", id: msg.id, error: "plain failure" }
         : { type: "error", id: msg.id, error: "disk full", errorInfo: { name: "SqliteError", message: "disk full", code: "ERR_SQLITE_ERROR" } }));`
    );
    const rpc = client(failing);
    const worker = rpc.ensureWorker()!;

    const typed = await rpc.call(worker, {}).catch((error: unknown) => error);
    expect(typed).toBeInstanceOf(WorkerRemoteError);
    expect(typed).toMatchObject({
      name: "SqliteError",
      message: "disk full",
      code: "ERR_SQLITE_ERROR"
    });

    const plain = await rpc.call(worker, { plain: true }).catch((error: unknown) => error);
    expect(plain).not.toBeInstanceOf(WorkerRemoteError);
    expect(plain).toMatchObject({ message: "plain failure" });
  });

  it("lets the owner replace the error of calls a dying worker leaves behind, once per worker", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const exits: string[] = [];
    const rpc = client(SILENT, undefined, {
      onExit: (_worker, error) => {
        exits.push(error.message);
        return new RangeError("replaced");
      }
    });
    const worker = rpc.ensureWorker()!;
    const waiting = rpc.call(worker, {});

    worker.emit("error", new Error("first"));
    worker.emit("exit", 1);

    await expect(waiting).rejects.toBeInstanceOf(RangeError);
    expect(exits).toEqual(["first"]);
    await worker.terminate();
  });

  it("posts a cancel for a call whose signal aborts, and stops listening once it settled", async () => {
    const cancels = workerScript(
      `const open = new Map();
       parentPort.on("message", (msg) => {
         if (msg.type === "cancel") { parentPort.postMessage({ type: "error", id: msg.id, error: "cancelled" }); return; }
         if (msg.value === "now") parentPort.postMessage({ type: "ok", id: msg.id });
       });`
    );
    const rpc = client(cancels);
    const worker = rpc.ensureWorker()!;
    const controller = new AbortController();

    const slow = rpc.call(worker, { value: "never" }, { signal: controller.signal });
    controller.abort();
    await expect(slow).rejects.toThrow("cancelled");

    const quick = new AbortController();
    await rpc.call(worker, { value: "now" }, { signal: quick.signal });
    quick.abort();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(rpc.isRunning()).toBe(true);
  });

  it("fails every waiting call on demand", async () => {
    const rpc = client(SILENT);
    const worker = rpc.ensureWorker()!;
    const waiting = rpc.call(worker, {});

    rpc.rejectPending(new Error("closed"));

    await expect(waiting).rejects.toThrow("closed");
  });
});

describe("WorkerRpcClient terminate", () => {
  it("rejects a call still waiting when the peer reports no exit", async () => {
    const peer = Object.assign(new EventEmitter(), {
      postMessage: () => undefined,
      terminate: async () => undefined
    });
    const rpc = client(SILENT, undefined, { spawn: () => peer });
    const waiting = rpc.call(rpc.ensureWorker()!, { type: "score" });
    const rejected = expect(waiting).rejects.toThrow(/terminated/);
    await rpc.terminate();
    await rejected;
  });
});
