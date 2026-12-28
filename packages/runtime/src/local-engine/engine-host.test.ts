import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { resolveSandboxSecretDenyPaths } from "../workspace/sandbox-deny-paths.js";
import { isPidRunning } from "../utils/process-identity.js";
import { connectHost, encodeHostMessage, sharedHostDir } from "../platform/shared-host.js";
import { EngineClient } from "./engine-client.js";
import { EngineHome } from "./engine-home.js";
import { startEngineHost, type RunningEngineHost } from "./engine-host.js";
import { EngineProcess, endLeftoverEngine, idleTime } from "./engine-process.js";
import type { EngineLaunch, EngineState } from "./engine-types.js";
import { SavedStates } from "./saved-states.js";

/**
 * A stand-in engine with the server's contract: `/health` answers 200 once
 * loaded, everything else wants the key. `--say <line>` prints a line and ends.
 */
const FAKE_ENGINE = `
import http from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
if (args.includes("--hang")) setInterval(() => undefined, 1_000);
if (args.includes("--say")) {
  console.error(value("--say"));
  process.exit(1);
}
const key = readFileSync(value("--api-key-file"), "utf8").trim();
http.createServer((request, response) => {
  if (args.includes("--hang")) return;
  const open = request.url === "/health" || request.headers.authorization === "Bearer " + key;
  if (request.url === "/crash") process.exit(3);
  response.writeHead(open ? 200 : 401);
  if (request.url === "/slots/0?action=save") {
    request.on("data", (chunk) => {
      const { filename } = JSON.parse(String(chunk));
      writeFileSync(value("--slot-save-path") + "/" + filename, "state");
    });
    request.on("end", () => response.end(JSON.stringify({ n_saved: 5 })));
    return;
  }
  response.end(JSON.stringify({ default_generation_settings: { n_ctx: 4096 } }));
}).listen(Number(value("--port")), value("--host"));
`;

interface World {
  dir: string;
  address: { address: string; dir: string };
  home: EngineHome;
  launch(
    model: string,
    extra?: { args?: string[]; idleMs?: number; needMiB?: number }
  ): EngineLaunch;
}

function world(): World {
  const dir = makeTempDirSync("mokun-eh-");
  const script = path.join(dir, "engine.mjs");
  writeFileSync(script, FAKE_ENGINE);
  return {
    dir,
    address: { address: path.join(dir, "e.sock"), dir },
    home: new EngineHome(path.join(dir, "home")),
    launch: (model, { args = [], idleMs = 0, needMiB = 0 } = {}) => ({
      key: model,
      model,
      command: process.execPath,
      args: [script, ...args],
      idleMs,
      needMiB
    })
  };
}

const hosts: RunningEngineHost[] = [];
const clients: EngineClient[] = [];
const processes: EngineProcess[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(hosts.splice(0).map((host) => host.close()));
  await Promise.all(processes.splice(0).map((process) => process.stop()));
});

/** Short enough to wait for, long enough for a client to connect on a busy computer. */
const LEAVES_SOON_MS = 1_000;

async function host(
  where: World,
  graceMs = 60_000,
  availableMiB = () => 8_000
): Promise<RunningEngineHost> {
  const running = await startEngineHost({
    ...where.address,
    home: where.home,
    graceMs,
    availableMiB
  });
  if (!running) throw new Error("another host already listens");
  hosts.push(running);
  return running;
}

function client(where: World): EngineClient {
  const made = new EngineClient({
    home: where.home,
    address: where.address,
    connect: () => connectHost(where.address.address)
  });
  clients.push(made);
  return made;
}

function phase(of: EngineClient, wanted: EngineState["phase"]): Promise<EngineState> {
  if (of.state().phase === wanted) return Promise.resolve(of.state());
  return new Promise((resolve) => {
    const stop = of.onState((state) => {
      if (state.phase !== wanted) return;
      stop();
      resolve(state);
    });
  });
}

const OWNER = { modelFile: "/models/quill.gguf", made: "engine 1" };
const withStates = (launch: EngineLaunch): EngineLaunch => ({
  ...launch,
  states: { owner: OWNER, bytesPerToken: 1, mostBytes: 10 }
});

const enginePid = (where: World) => where.home.recordedProcess()?.pid;

describe("engine host", () => {
  it("lets two runtimes share one loaded model", async () => {
    const where = world();
    await host(where);
    const [first, second] = await Promise.all([
      client(where).acquire(where.launch("quill-4b")),
      client(where).acquire(where.launch("quill-4b"))
    ]);
    expect(first.baseUrl).toBe(second.baseUrl);
    expect(first.baseUrl).toBe(where.home.baseUrl());
    expect(first.contextTokens).toBe(4096);
    const open = await fetch(`${first.baseUrl}/models`);
    const keyed = await fetch(`${first.baseUrl}/models`, {
      headers: { authorization: `Bearer ${where.home.apiKey()}` }
    });
    expect([open.status, keyed.status]).toEqual([401, 200]);
  });

  it("leaves the chat it held on disk when it stops, and only one that may be kept", async () => {
    const where = world();
    await host(where);
    const runtime = client(where);
    const states = new SavedStates(where.home.statesDir);
    const saved = () => ["s1", "s2", "s3"].filter((chat) => states.has(states.chat(chat, OWNER)));
    const launch = withStates(where.launch("quill-4b"));
    const answer = async (chat: string | undefined, keep: boolean) => {
      (await runtime.acquire(launch, undefined, chat)).release();
      if (chat && keep) await runtime.keepChat(launch.key, chat);
    };
    await answer("s1", true);
    await answer("s1", false);
    await runtime.unloaded("quill-4b");
    expect(saved()).toEqual(["s1"]);

    // One that may not be kept took its place; then a request of no chat; then a deleted chat.
    await answer("s2", true);
    await answer("s3", false);
    await runtime.unloaded("quill-4b");
    await answer("s2", true);
    await answer(undefined, false);
    await runtime.unloaded("quill-4b");
    await answer("s2", true);
    await runtime.forgetChat("s2");
    await runtime.unloaded("quill-4b");
    expect(saved()).toEqual(["s1"]);
  });

  it("swaps the model only after the running request gave it back", async () => {
    const where = world();
    await host(where);
    const [one, two] = [client(where), client(where)];
    const running = await one.acquire(where.launch("quill-4b"));
    const firstPid = enginePid(where)!;
    let swapped = false;
    const wanted = two.acquire(where.launch("heron-9b")).then((lease) => {
      swapped = true;
      return lease;
    });
    expect(await phase(two, "waiting")).toEqual({ phase: "waiting", model: "heron-9b" });
    expect(isPidRunning(firstPid)).toBe(true);
    expect(swapped).toBe(false);
    running.release();
    await wanted;
    expect(isPidRunning(firstPid)).toBe(false);
    expect(two.state()).toEqual({ phase: "ready", model: "heron-9b" });
  });

  it("gives a waiting request up when its chat is stopped", async () => {
    const where = world();
    await host(where);
    const [one, two] = [client(where), client(where)];
    await one.acquire(where.launch("quill-4b"));
    const stop = new AbortController();
    const wanted = two.acquire(where.launch("heron-9b"), stop.signal);
    await phase(two, "waiting");
    stop.abort(new Error("stopped by the user"));
    await expect(wanted).rejects.toThrow("stopped by the user");
    expect(await phase(two, "ready")).toEqual({ phase: "ready", model: "quill-4b" });
  });

  it("frees the memory when the model was idle long enough", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    const lease = await one.acquire(where.launch("quill-4b", { idleMs: 50 }));
    const pid = enginePid(where)!;
    lease.release();
    await phase(one, "off");
    expect(isPidRunning(pid)).toBe(false);
  });

  it("takes another idle time without loading the model again", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    (await one.acquire(where.launch("quill-4b"))).release();
    const pid = enginePid(where)!;
    const lease = await one.acquire(where.launch("quill-4b", { idleMs: 50 }));
    expect(enginePid(where)).toBe(pid);
    lease.release();
    await phase(one, "off");
    expect(isPidRunning(pid)).toBe(false);
  });

  it("never stays longer than the engine itself, whose clock was set when it started", () => {
    expect([idleTime(50, 100), idleTime(200, 100), idleTime(0, 100)]).toEqual([50, 100, 100]);
    expect([idleTime(50, 0), idleTime(0, 0)]).toEqual([50, 0]);
  });

  it("says when other programs leave too little memory, after the last model has left", async () => {
    const where = world();
    const one = client(where);
    let left = 8_000;
    await host(where, 60_000, () => (enginePid(where) ? 0 : left));
    const loading: EngineState[] = [];
    one.onState((state) => state.phase === "loading" && loading.push(state));
    (await one.acquire(where.launch("quill-4b", { needMiB: 6_000 }))).release();
    (await one.acquire(where.launch("wren-4b", { needMiB: 6_000 }))).release();
    left = 5_000;
    await one.acquire(where.launch("heron-9b", { needMiB: 6_000 }));
    expect(loading).toEqual([
      { phase: "loading", model: "quill-4b" },
      { phase: "loading", model: "wren-4b" },
      { phase: "loading", model: "heron-9b", littleMemory: true }
    ]);
  });

  it("unloads on request, but never under a running one", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    const lease = await one.acquire(where.launch("quill-4b"));
    const pid = enginePid(where)!;
    await one.unload();
    await fetch(`${lease.baseUrl}/models`);
    expect(isPidRunning(pid)).toBe(true);
    lease.release();
    await phase(one, "off");
    expect(isPidRunning(pid)).toBe(false);
  });

  it("stops a load nobody waits for once it is in the way", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    const stop = new AbortController();
    const stuck = one.acquire(where.launch("quill-4b", { args: ["--hang"] }), stop.signal);
    await phase(one, "loading");
    await vi.waitFor(() => expect(enginePid(where)).toBeDefined());
    const pid = enginePid(where)!;
    stop.abort(new Error("stopped by the user"));
    await expect(stuck).rejects.toThrow("stopped by the user");
    expect(isPidRunning(pid)).toBe(true);
    await one.acquire(where.launch("heron-9b"));
    expect(isPidRunning(pid)).toBe(false);
    expect(one.state()).toEqual({ phase: "ready", model: "heron-9b" });
  });

  it("stops and fails a hung engine once its startup timeout runs out", async () => {
    const where = world();
    const proc = await EngineProcess.start(
      where.launch("quill-4b", { args: ["--hang"] }),
      where.home,
      () => undefined
    );
    processes.push(proc);
    const failure = await proc.loaded(250);
    expect(failure).toEqual({ code: "unknown", detail: "the engine did not answer in time" });
    expect(enginePid(where)).toBeUndefined();
  });

  it("tells a runtime that never asked for a model what another one loaded", async () => {
    const where = world();
    const nobody = client(where);
    expect(await nobody.join()).toBeNull();
    await host(where);
    const lease = await client(where).acquire(where.launch("quill-4b"));
    const other = client(where);
    await expect(other.unloaded("quill-4b", 50)).rejects.toMatchObject({ code: "in-use" });
    expect(other.state()).toEqual({ phase: "ready", model: "quill-4b" });
    lease.release();
    await other.unloaded("quill-4b");
    await expect(nobody.acquire(where.launch("quill-4b"))).resolves.toBeDefined();
  });

  it("tells when a model's files are free, and that a chat still needs them", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    await one.unloaded("quill-4b");
    const lease = await one.acquire(where.launch("quill-4b"));
    const pid = enginePid(where)!;
    await expect(one.unloaded("quill-4b", 50)).rejects.toMatchObject({ code: "in-use" });
    expect(isPidRunning(pid)).toBe(true);
    const free = one.unloaded("quill-4b");
    lease.release();
    await free;
    expect(isPidRunning(pid)).toBe(false);
  });

  it("ends the engine with the last runtime, even one that vanished", async () => {
    const where = world();
    const running = await host(where, LEAVES_SOON_MS);
    const one = client(where);
    await one.acquire(where.launch("quill-4b"));
    const pid = enginePid(where)!;
    await one.close();
    await running.closed;
    expect(isPidRunning(pid)).toBe(false);
    expect(where.home.recordedProcess()).toBeUndefined();
  });

  it("explains a model that does not start and serves the next one", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    const line = "0.01.2 E llama_model_load: unknown model architecture: 'heron'";
    await expect(
      one.acquire(where.launch("heron-9b", { args: ["--say", line] }))
    ).rejects.toMatchObject({ failure: { code: "unsupported-model", detail: line } });
    expect(one.state()).toMatchObject({ phase: "failed", model: "heron-9b" });
    await expect(one.acquire(where.launch("quill-4b"))).resolves.toBeDefined();
  });

  it("loads again after the engine crashed", async () => {
    const where = world();
    await host(where);
    const one = client(where);
    const lease = await one.acquire(where.launch("quill-4b"));
    const pid = enginePid(where);
    await fetch(new URL("/crash", lease.baseUrl)).catch(() => undefined);
    await phase(one, "failed");
    await one.acquire(where.launch("quill-4b"));
    expect(enginePid(where)).not.toBe(pid);
  });

  it("ends the engine a killed host left behind before it starts its own", async () => {
    const where = world();
    const orphan = await EngineProcess.start(where.launch("quill-4b"), where.home, () => undefined);
    processes.push(orphan);
    expect(await orphan.loaded()).toBeNull();
    const pid = enginePid(where)!;
    // A killed host never saw its engine end, so the record is still there.
    await host(where);
    await orphan.exited;
    expect(isPidRunning(pid)).toBe(false);
  });

  it("ends although a connection never proved itself", async () => {
    const where = world();
    const running = await host(where, LEAVES_SOON_MS);
    await connectHost(where.address.address);
    await running.closed;
  });

  it("starts nothing for a connection that cannot read the key", async () => {
    const where = world();
    await host(where);
    const launch = where.launch("quill-4b");
    const answers = async (say: (socket: net.Socket) => void) => {
      const socket = (await connectHost(where.address.address))!;
      const heard: string[] = [];
      socket.on("data", (chunk) => heard.push(chunk.toString()));
      say(socket);
      await new Promise((resolve) => socket.once("close", resolve));
      return heard.join("");
    };
    const acquire = encodeHostMessage({ type: "acquire", id: 1, launch });
    const hello = encodeHostMessage({ type: "hello", proof: "0".repeat(64) });
    for (const message of [acquire, hello + acquire]) {
      const heard = await answers((socket) => socket.write(message));
      expect(heard).toContain("challenge");
      expect(heard).not.toContain("state");
    }
    expect(where.home.recordedProcess()).toBeUndefined();
    await expect(client(where).acquire(launch)).resolves.toBeDefined();
  });

  it("leaves a process alone that only took over a recorded pid", async () => {
    const where = world();
    where.home.recordProcess({ pid: process.pid, startTime: "Mon Jan  1 00:00:00 2001" });
    expect(await endLeftoverEngine(where.home)).toBe(false);
    expect(where.home.recordedProcess()).toBeUndefined();
  });
});

describe("engine client", () => {
  it("starts another host when the one that ran the engine was killed", async () => {
    const where = world();
    const orphan = await EngineProcess.start(where.launch("quill-4b"), where.home, () => undefined);
    processes.push(orphan);
    expect(await orphan.loaded()).toBeNull();
    // The first connection ends as a killed host's would: the engine and its record stay.
    let killed: net.Socket | undefined;
    const dying = net.createServer((socket) => {
      killed = socket;
      socket.write(encodeHostMessage({ type: "challenge", nonce: "n" }));
      socket.once("data", () =>
        socket.write(encodeHostMessage({ type: "state", state: { phase: "off" } }))
      );
    });
    const address = path.join(where.dir, "d.sock");
    await new Promise<void>((resolve) => dying.listen(address, resolve));
    let connections = 0;
    const one = new EngineClient({
      home: where.home,
      connect: async () => {
        connections += 1;
        if (connections === 1) return connectHost(address);
        await host(where);
        return connectHost(where.address.address);
      }
    });
    clients.push(one);
    await one.watchDownloads(where.dir);
    killed!.destroy();
    dying.close();
    await orphan.exited;
    expect(connections).toBe(2);
  });

  it("keeps its process alive only while a request waits for a model", async () => {
    const where = world();
    await host(where);
    const socket = (await connectHost(where.address.address))!;
    const holds: string[] = [];
    vi.spyOn(socket, "ref").mockImplementation(() => (holds.push("ref"), socket));
    vi.spyOn(socket, "unref").mockImplementation(() => (holds.push("unref"), socket));
    const one = new EngineClient({ home: where.home, connect: () => Promise.resolve(socket) });
    clients.push(one);
    await one.acquire(where.launch("quill-4b"));
    expect(holds).toEqual(["unref", "ref", "unref"]);
  });
});

describe("downloads", () => {
  it("are one queue that every runtime sees", async () => {
    const where = world();
    await host(where);
    const [one, two] = [client(where), client(where)];
    const models = path.join(where.dir, "models");
    await two.watchDownloads(models);
    // Refused before any request goes out: the file would lie outside its folder.
    const files = [{ path: "../../../outside.gguf", size: 1 }];
    const id = "acme/Finch-4B-GGUF:Q4_K_M";
    await one.startDownload(models, { id, repo: "acme/Finch-4B-GGUF", commit: "c0ffee", files });
    for (const each of [one, two]) {
      await vi.waitFor(() =>
        expect(each.downloads()).toMatchObject([{ id, phase: "failed", failure: "gone" }])
      );
    }
    const others = path.join(where.dir, "other-models");
    const second = { id: "acme/Wren-2B-GGUF:Q8_0", repo: "acme/Wren-2B-GGUF", commit: "c", files };
    await one.startDownload(others, second);
    await vi.waitFor(() =>
      expect(two.downloads().map((state) => state.id)).toEqual([id, second.id])
    );
    await two.cancelDownload(second.id);
    await two.cancelDownload(id);
    await vi.waitFor(() => expect(one.downloads()).toEqual([]));
  });
});

describe("EngineHome", () => {
  it("lies where no sandboxed command can read the key", () => {
    const denied = resolveSandboxSecretDenyPaths().directories;
    const key = new EngineHome().keyFile;
    expect(denied.some((dir) => key.startsWith(dir + path.sep))).toBe(true);
  });

  it.skipIf(process.platform === "win32")("listens where no sandboxed command can write", () => {
    expect(resolveSandboxSecretDenyPaths().directories).toContain(sharedHostDir());
  });

  it("names one address before anything runs and keeps it", async () => {
    const { home } = world();
    const before = home.baseUrl();
    await home.claimPort();
    expect(new EngineHome(home.dir).baseUrl()).toBe(before);
  });

  it("moves on when another program holds the port, and remembers that", async () => {
    const { home } = world();
    const other = net.createServer();
    await new Promise<void>((resolve) => other.listen(home.port(), "127.0.0.1", resolve));
    const taken = home.port();
    const port = await home.claimPort();
    other.close();
    expect(port).not.toBe(taken);
    expect(new EngineHome(home.dir).port()).toBe(port);
  });

  it.skipIf(process.platform === "win32")("keeps the key readable for this user only", () => {
    const { home } = world();
    const key = home.apiKey();
    expect(home.apiKey()).toBe(key);
    expect(existsSync(home.keyFile)).toBe(true);
    expect(readFileSync(home.keyFile, "utf8").trim()).toBe(key);
    expect(statSync(home.keyFile).mode & 0o777).toBe(0o600);
  });
});
