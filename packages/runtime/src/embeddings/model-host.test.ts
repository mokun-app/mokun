import { writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { startModelHost, type RunningModelHost } from "./model-host.js";
import { connectModelHost, modelHostAddressFor } from "./model-host-connection.js";
import {
  encodeModelHostMessage,
  modelHostAddress,
  modelHostMessageReader
} from "./model-host-wire.js";
import type { RpcWorker } from "./worker-rpc-client.js";

/**
 * A stand-in model worker: answers every request with the thread it ran on and
 * its place in the order served. `holdUntil` keeps a request running until that file exists.
 */
const FAKE_WORKER = `
import { existsSync } from "node:fs";
import { parentPort, threadId } from "node:worker_threads";
let served = 0;
parentPort.on("message", async (m) => {
  const place = served++;
  while (m.holdUntil && !existsSync(m.holdUntil)) await new Promise((r) => setTimeout(r, 5));
  parentPort.postMessage({ type: "ok", id: m.id, value: m.value, device: m.device, threadId, place });
});
`;

function fakeWorkerUrl(): URL {
  const file = path.join(makeTempDirSync("mokun-model-host-"), "fake-worker.mjs");
  writeFileSync(file, FAKE_WORKER);
  return pathToFileURL(file);
}

function address(): { address: string; dir: string } {
  const dir = makeTempDirSync("mokun-mh-");
  return { address: path.join(dir, "h.sock"), dir };
}

const hosts: RunningModelHost[] = [];
const sockets: net.Socket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await Promise.all(hosts.splice(0).map((host) => host.close()));
  vi.restoreAllMocks();
});

async function host(where: { address: string; dir: string }, graceMs = 60_000) {
  const running = await startModelHost({
    ...where,
    workerEntry: fakeWorkerUrl(),
    graceMs,
    replyTimeoutMs: 10_000
  });
  if (running) hosts.push(running);
  return running;
}

/** A client that sends raw messages and collects replies in arrival order. */
async function client(where: { address: string }) {
  const socket = net.connect(where.address);
  sockets.push(socket);
  await new Promise((resolve) => socket.once("connect", resolve));
  const replies: Record<string, unknown>[] = [];
  const waiters: Array<() => void> = [];
  socket.on(
    "data",
    modelHostMessageReader(
      (message) => {
        replies.push(message);
        waiters.splice(0).forEach((wake) => wake());
      },
      () => undefined
    )
  );
  const send = (message: Record<string, unknown>) => socket.write(encodeModelHostMessage(message));
  const until = async (count: number) => {
    while (replies.length < count) await new Promise<void>((wake) => waiters.push(wake));
    return replies;
  };
  return { socket, send, until, replies };
}

describe("startModelHost", () => {
  it("serves several clients from one model worker and answers each with its own ids", async () => {
    const where = address();
    await host(where);
    const a = await client(where);
    const b = await client(where);

    a.send({ type: "embed", id: 1, value: "a1" });
    b.send({ type: "embed", id: 1, value: "b1" });
    a.send({ type: "embed", id: 2, value: "a2" });

    const fromA = await a.until(2);
    const fromB = await b.until(1);
    expect(fromA.map((r) => [r.id, r.value])).toEqual([
      [1, "a1"],
      [2, "a2"]
    ]);
    expect(fromB.map((r) => [r.id, r.value])).toEqual([[1, "b1"]]);
    expect(new Set([...fromA, ...fromB].map((r) => r.threadId)).size).toBe(1);
  });

  it("answers a client's dispose itself and keeps the model for the others", async () => {
    const where = address();
    await host(where);
    const a = await client(where);
    const b = await client(where);
    a.send({ type: "embed", id: 1, value: "warm" });
    const [warm] = await a.until(1);

    b.send({ type: "dispose", id: 7 });
    expect((await b.until(1))[0]).toEqual({ type: "ok", id: 7 });
    a.send({ type: "embed", id: 2, value: "still" });
    const [, still] = await a.until(2);
    expect(still!.threadId).toBe(warm!.threadId);
  });

  it("lets an interactive request overtake a bulk backlog", async () => {
    const where = address();
    await host(where);
    const indexer = await client(where);
    const chat = await client(where);
    const release = path.join(where.dir, "release");

    indexer.send({ type: "embed", id: 1, value: "bulk-running", lane: "bulk", holdUntil: release });
    indexer.send({ type: "embed", id: 2, value: "bulk-queued-1", lane: "bulk" });
    indexer.send({ type: "embed", id: 3, value: "bulk-queued-2", lane: "bulk" });
    // The host answers a dispose itself, in the order a client sent it: the requests before it are queued.
    indexer.send({ type: "dispose", id: 4 });
    await indexer.until(1);
    chat.send({ type: "embed", id: 1, value: "interactive", lane: "interactive" });
    chat.send({ type: "dispose", id: 2 });
    await chat.until(1);
    writeFileSync(release, "");

    // The order the worker served them in; replies on two sockets arrive in any order.
    const replies = [...(await indexer.until(4)), ...(await chat.until(2))];
    const served = replies.filter((reply) => "place" in reply);
    served.sort((a, b) => Number(a.place) - Number(b.place));
    expect(served.map((reply) => reply.value)).toEqual([
      "bulk-running",
      "interactive",
      "bulk-queued-1",
      "bulk-queued-2"
    ]);
  });

  it("keeps the model on CPU once any runtime asked for CPU", async () => {
    const where = address();
    await host(where);
    const a = await client(where);
    a.send({ type: "embed", id: 1, device: "webgpu" });
    a.send({ type: "embed", id: 2, device: "cpu" });
    a.send({ type: "embed", id: 3, device: "webgpu" });
    expect((await a.until(3)).map((r) => r.device)).toEqual(["webgpu", "cpu", "cpu"]);
  });

  it("stops after the grace once its last client left", async () => {
    const where = address();
    const running = await host(where, 50);
    const a = await client(where);
    a.socket.destroy();
    await expect(running!.closed).resolves.toBeUndefined();
  });

  it("takes over a socket file its dead predecessor left, but not a live host's", async () => {
    const where = address();
    writeFileSync(where.address, "");
    const first = await host(where);
    expect(first).not.toBeNull();
    expect(await host(where)).toBeNull();
  });
});

describe("modelHostAddress", () => {
  it("is a per-user socket on Unix and a pipe on Windows, different per identity", () => {
    const mac = modelHostAddress({
      kind: "embeddings",
      identity: ["a"],
      platform: "darwin",
      tempRoot: "/t",
      uid: 501
    });
    const other = modelHostAddress({
      kind: "embeddings",
      identity: ["b"],
      platform: "darwin",
      tempRoot: "/t",
      uid: 501
    });
    const win = modelHostAddress({ kind: "reranker", identity: ["a"], platform: "win32" });
    expect(mac.dir).toBe("/t/mokun-models-501");
    expect(mac.address.startsWith("/t/mokun-models-501/mokun-embeddings-")).toBe(true);
    expect(other.address).not.toBe(mac.address);
    expect(win.address.startsWith("\\\\.\\pipe\\mokun-reranker-")).toBe(true);
  });

  it("prefers XDG_RUNTIME_DIR on Linux", () => {
    const linux = modelHostAddress({
      kind: "embeddings",
      identity: ["a"],
      platform: "linux",
      env: { XDG_RUNTIME_DIR: "/run/user/1000" },
      uid: 1000
    });
    expect(linux.dir).toBe("/run/user/1000/mokun-models-1000");
  });
});

function call(
  worker: RpcWorker,
  message: Record<string, unknown>
): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    worker.once("message", (reply) => resolve(reply as Record<string, unknown>));
    worker.postMessage(message);
  });
}

describe("connectModelHost", () => {
  it("joins the running host of its install", async () => {
    const workerUrl = fakeWorkerUrl();
    const hostFile = path.join(makeTempDirSync("mokun-mh-entry-"), "model-host.js");
    writeFileSync(hostFile, "process.exit(1);\n");
    const options = {
      kind: "embeddings" as const,
      workerUrl,
      hostUrl: pathToFileURL(hostFile),
      graceMs: 1_000,
      replyTimeoutMs: 5_000
    };
    const where = modelHostAddressFor(options);
    const running = await startModelHost({
      ...where,
      workerEntry: workerUrl,
      graceMs: 60_000,
      replyTimeoutMs: 5_000
    });
    hosts.push(running!);

    const first = connectModelHost(options);
    const second = connectModelHost(options);
    const a = await call(first, { type: "embed", id: 1, value: "x" });
    const b = await call(second, { type: "embed", id: 1, value: "y" });
    expect(a.threadId).toBe(b.threadId);
    await first.terminate();
    await second.terminate();
  });

  it("runs the model as its own thread when no host comes up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const hostFile = path.join(makeTempDirSync("mokun-mh-entry-"), "model-host.js");
    writeFileSync(hostFile, "process.exit(1);\n");
    const worker = connectModelHost({
      kind: "reranker",
      workerUrl: fakeWorkerUrl(),
      hostUrl: pathToFileURL(hostFile),
      graceMs: 1_000,
      replyTimeoutMs: 5_000,
      listenDeadlineMs: 300
    });
    const reply = await call(worker, { type: "score", id: 4, value: "local" });
    expect(reply).toMatchObject({ type: "ok", id: 4, value: "local" });
    await worker.terminate();
  });

  it("is the plain worker thread where no host entry is built", async () => {
    const missingHost = pathToFileURL(
      path.join(makeTempDirSync("mokun-mh-entry-"), "model-host.js")
    );
    const worker = connectModelHost({
      kind: "embeddings",
      workerUrl: fakeWorkerUrl(),
      hostUrl: missingHost,
      graceMs: 1_000,
      replyTimeoutMs: 5_000
    });
    expect(await call(worker, { type: "embed", id: 1, value: "t" })).toMatchObject({ value: "t" });
    await worker.terminate();
  });
});
