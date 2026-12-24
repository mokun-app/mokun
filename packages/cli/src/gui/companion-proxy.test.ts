import http, { type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";

import type { IpcClientIdentity } from "@mokun/runtime";

import {
  createCompanionProxy,
  parseProxyTarget,
  type CompanionProxyHost
} from "./companion-proxy.js";

const PROJECT = "0123456789abcdef";
const CHAT = "fedcba9876543210";
const LEASE_TOKEN = "lease-token-for-tests";
const PHONE: IpcClientIdentity = { kind: "device", id: "d1", name: "Test iPhone" };
const MAC_APP: IpcClientIdentity = { kind: "admin" };

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

function listen(server: http.Server, sockets?: WebSocketServer): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    closers.push(
      () =>
        new Promise<void>((done) => {
          for (const client of sockets?.clients ?? []) client.terminate();
          server.closeAllConnections();
          server.close(() => done());
        })
    );
  });
}

interface Seen {
  method?: string | undefined;
  url?: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

/** The owning runtime's listener: records what reaches it, answers JSON, echoes WebSocket frames. */
async function startUpstream() {
  const seen: Seen[] = [];
  const sockets: WebSocket[] = [];
  const socketHeaders: IncomingHttpHeaders[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(201, { "Content-Type": "application/json", "X-Mokun-State-Rev": "7" });
      res.end(JSON.stringify({ ok: true, echoed: body }));
    });
  });
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws, req) => {
    sockets.push(ws);
    socketHeaders.push(req.headers);
    ws.on("message", (data, isBinary) => ws.send(data, { binary: isBinary }));
  });
  const port = await listen(server, wss);
  return { port, seen, sockets, socketHeaders };
}

interface Front {
  port: number;
  audit: Array<Record<string, unknown>>;
  /** How often the proxy asked for the chat runtime. */
  wakes(): number;
  setAllowed(allowed: boolean): void;
  setLease(present: boolean): void;
  setChatLease(present: boolean): void;
  setHealth(ok: boolean, timedOut?: boolean): void;
}

async function startFront(
  upstreamPort: number,
  identity: IpcClientIdentity = PHONE,
  probeHeld: Promise<void> = Promise.resolve()
): Promise<Front> {
  const state = {
    allowed: true,
    lease: true,
    chatLease: true,
    healthy: true,
    timedOut: false,
    wakes: 0
  };
  const audit: Array<Record<string, unknown>> = [];
  const host: CompanionProxyHost = {
    allowCodeChats: () => state.allowed,
    codeChatIds: () => new Set(),
    chatProjectId: CHAT,
    wakeChat: () => void state.wakes++,
    findLease: (projectId, mode) =>
      (mode === "chat" ? state.chatLease && projectId === CHAT : state.lease)
        ? { port: upstreamPort, token: LEASE_TOKEN, projectId }
        : null,
    probe: async () => {
      await probeHeld;
      return {
        ok: state.healthy,
        compatible: state.healthy,
        ...(state.timedOut ? { timedOut: true } : {})
      };
    },
    audit: (event) => audit.push({ ...event })
  };
  const proxy = createCompanionProxy(host);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://front.invalid");
    // The companion's own action executor: answers with what it was asked.
    const own = {
      answerAction: async (body: string) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ answeredBy: "companion", body }));
      }
    };
    if (!(await proxy.http(req, res, url, identity, own))) {
      res.writeHead(404);
      res.end("front");
    }
  });
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws, req) => {
    if (!proxy.websocket(ws, req, identity)) ws.close(4404, "front");
  });
  const port = await listen(server, wss);
  return {
    port,
    audit,
    wakes: () => state.wakes,
    setAllowed: (allowed) => void (state.allowed = allowed),
    setLease: (present) => void (state.lease = present),
    setChatLease: (present) => void (state.chatLease = present),
    setHealth: (ok, timedOut = false) => {
      state.healthy = ok;
      state.timedOut = timedOut;
    }
  };
}

async function call(
  port: number,
  path: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; json: Record<string, unknown>; headers: IncomingHttpHeaders }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: init.method ?? "GET",
    ...(init.body !== undefined ? { body: init.body } : {}),
    headers: init.headers ?? {}
  });
  const text = await res.text();
  const headers: IncomingHttpHeaders = {};
  res.headers.forEach((value, key) => (headers[key] = value));
  return { status: res.status, json: text.startsWith("{") ? JSON.parse(text) : {}, headers };
}

describe("parseProxyTarget", () => {
  it("names the project and the upstream request", () => {
    expect(parseProxyTarget(`/code/${PROJECT}/api/state?x=1`, CHAT)).toEqual({
      mode: "code",
      projectId: PROJECT,
      rest: "/api/state",
      upstream: "/api/state?x=1"
    });
    expect(parseProxyTarget(`/code/${PROJECT}`, CHAT)).toMatchObject({
      rest: "/",
      upstream: "/"
    });
  });

  it("sends every other URL to the chat runtime", () => {
    expect(parseProxyTarget("/api/state?x=1", CHAT)).toEqual({
      mode: "chat",
      projectId: CHAT,
      rest: "/api/state",
      upstream: "/api/state?x=1"
    });
    expect(parseProxyTarget(undefined, CHAT)).toMatchObject({ mode: "chat", rest: "/" });
  });

  it("rejects a /code/ URL without a workspace-hash project id", () => {
    for (const url of [
      "/code/",
      "/code/short/api/state",
      `/code/${PROJECT.toUpperCase()}/api/state`,
      `/code/${PROJECT}x/api/state`,
      "/code/../../etc"
    ]) {
      expect(parseProxyTarget(url, CHAT), url).toBeNull();
    }
  });
});

describe("the chat runtime's frames with code chats allowed", () => {
  it("leave exactly as sent, binary ones as binary", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const phone = new WebSocket(`ws://127.0.0.1:${front.port}/`);
    await new Promise((resolve) => phone.once("open", resolve));
    const received: Array<{ data: Buffer; isBinary: boolean }> = [];
    phone.on("message", (data, isBinary) => received.push({ data: data as Buffer, isBinary }));
    const bytes = Buffer.from([0x7b, 0x00, 0xff, 0x7d]);
    phone.send(bytes);
    phone.send('{ "spaced" : 1 }');
    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[0]).toEqual({ data: bytes, isBinary: true });
    expect(received[1]).toEqual({ data: Buffer.from('{ "spaced" : 1 }'), isBinary: false });
    phone.close();
  });
});

describe("code proxy over HTTP", () => {
  it("passes a request through under the lease's token and strips the phone's headers", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const reply = await call(front.port, `/code/${PROJECT}/api/action?a=1`, {
      method: "POST",
      body: JSON.stringify({ method: "cancel" }),
      headers: {
        "Content-Type": "application/json",
        "X-Mokun-Token": "phone-device-token",
        "X-Mokun-Time-Zone": "Pacific/Fake",
        "X-Mokun-Ui-Locale": "de"
      }
    });
    expect(reply.status).toBe(201);
    expect(reply.headers["x-mokun-state-rev"]).toBe("7");
    expect(reply.json.echoed).toBe(JSON.stringify({ method: "cancel" }));
    const [request] = upstream.seen;
    expect(request?.url).toBe("/api/action?a=1");
    expect(request?.headers["x-mokun-token"]).toBe(LEASE_TOKEN);
    expect(request?.headers["x-mokun-time-zone"]).toBeUndefined();
    expect(request?.headers["x-mokun-ui-locale"]).toBe("de");
    expect(JSON.stringify(request?.headers)).not.toContain("phone-device-token");
  });

  it("answers 403 while the setting is off and passes again the moment it is on", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setAllowed(false);
    const off = await call(front.port, `/code/${PROJECT}/api/state`);
    expect(off).toMatchObject({ status: 403, json: { error: "code_chats_disabled" } });
    expect(upstream.seen).toHaveLength(0);
    front.setAllowed(true);
    expect((await call(front.port, `/code/${PROJECT}/api/state`)).status).toBe(201);
  });

  it("answers 503 runtime_not_running without a live code runtime, naming the project", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setLease(false);
    expect(await call(front.port, `/code/${PROJECT}/api/state`)).toMatchObject({
      status: 503,
      json: { error: "runtime_not_running", projectId: PROJECT }
    });
  });

  it("answers 503 for a runtime whose health or protocol does not match", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setHealth(false);
    expect(await call(front.port, `/code/${PROJECT}/api/state`)).toMatchObject({
      status: 503,
      json: { error: "runtime_unhealthy", projectId: PROJECT }
    });
    expect(upstream.seen).toHaveLength(0);
  });

  it("forwards to a live runtime that is too busy to answer its health probe in time", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setHealth(false, true);
    expect((await call(front.port, `/code/${PROJECT}/api/state`)).status).toBe(201);
    expect(upstream.seen).toHaveLength(1);
  });

  it("answers 503 when the listener is gone behind a stale lease", async () => {
    const dead = http.createServer();
    const port = await listen(dead);
    await new Promise<void>((done) => dead.close(() => done()));
    const front = await startFront(port);
    expect(await call(front.port, `/code/${PROJECT}/api/state`)).toMatchObject({
      status: 503,
      json: { error: "runtime_not_running" }
    });
  });

  it("forwards no route the listener does not serve to a phone", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    expect((await call(front.port, `/code/${PROJECT}/api/companion/devices`)).status).toBe(404);
    expect((await call(front.port, `/code/${PROJECT}/internal`)).status).toBe(404);
    expect((await call(front.port, `/code/${PROJECT}/api/speech/talk/chat-1/audio`)).status).toBe(
      404
    );
    expect(upstream.seen).toHaveLength(0);
  });

  it("forwards the speech model downloads, with a range, to a phone", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const base = `/code/${PROJECT}/api/speech/models`;
    expect((await call(front.port, base)).status).toBe(201);
    const file = await call(front.port, `${base}/supertonic/tts.json`, {
      headers: { Range: "bytes=4-" }
    });
    expect(file.status).toBe(201);
    expect(upstream.seen.map((seen) => seen.url)).toEqual([
      "/api/speech/models",
      "/api/speech/models/supertonic/tts.json"
    ]);
    expect(upstream.seen[1]?.headers.range).toBe("bytes=4-");
  });

  it("logs an approval a phone gives through the proxy with the device and the project", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    await call(front.port, `/code/${PROJECT}/api/action`, {
      method: "POST",
      body: JSON.stringify({
        id: "r1",
        method: "resolvePermission",
        params: { allowed: true, toolCallId: "t" }
      }),
      headers: { "Content-Type": "application/json" }
    });
    await call(front.port, `/code/${PROJECT}/api/action`, {
      method: "POST",
      body: JSON.stringify({ id: "r2", method: "cancel", params: {} }),
      headers: { "Content-Type": "application/json" }
    });
    expect(front.audit).toHaveLength(1);
    expect(front.audit[0]).toMatchObject({
      type: "approval",
      device: "Test iPhone",
      detail: `code ${PROJECT} resolvePermission allowed`
    });
  });
});

function openSocket(
  port: number,
  path: string
): Promise<{ ws: WebSocket; closed: Promise<number> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, {
      headers: { "x-mokun-token": "phone-device-token" }
    });
    const closed = new Promise<number>((done) => ws.on("close", (code) => done(code)));
    ws.on("open", () => resolve({ ws, closed }));
    ws.on("error", reject);
    closers.push(async () => ws.terminate());
  });
}

function nextMessage(ws: WebSocket): Promise<{ text: string; isBinary: boolean }> {
  return new Promise((resolve) =>
    ws.once("message", (data, isBinary) => resolve({ text: data.toString(), isBinary }))
  );
}

describe("code proxy over WebSocket", () => {
  it("relays frames both ways, text and binary, under the lease's token", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const { ws } = await openSocket(front.port, `/code/${PROJECT}/`);
    // A frame sent before the owning runtime answers is held, not lost.
    ws.send("early");
    expect(await nextMessage(ws)).toEqual({ text: "early", isBinary: false });
    const binary = nextMessage(ws);
    ws.send(Buffer.from("raw"), { binary: true });
    expect(await binary).toEqual({ text: "raw", isBinary: true });
    expect(upstream.socketHeaders[0]?.["x-mokun-token"]).toBe(LEASE_TOKEN);
    const pushed = nextMessage(ws);
    upstream.sockets[0]?.send("state");
    expect((await pushed).text).toBe("state");
    expect(front.audit.map((event) => event.type)).toContain("ws_connect");
  });

  it("holds the listener's stream back while the phone cannot read, and loses nothing", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const { ws } = await openSocket(front.port, `/code/${PROJECT}/`);
    ws.send("hello");
    await nextMessage(ws);
    let received = 0;
    ws.on("message", () => (received += 1));
    ws.pause();

    const frames = 64;
    const chunk = Buffer.alloc(1024 * 1024, "x");
    for (let i = 0; i < frames; i += 1) upstream.sockets[0]?.send(chunk, { binary: true });
    await new Promise((resolve) => setTimeout(resolve, 500));
    // The proxy does not swallow the whole stream into the phone's send buffer:
    // the rest waits at the listener, whose own backpressure then applies.
    expect(upstream.sockets[0]?.bufferedAmount ?? 0).toBeGreaterThan(0);

    ws.resume();
    await vi.waitFor(() => expect(received).toBe(frames), { timeout: 10_000 });
  });

  it("opens no upstream socket for a phone that left while the runtime was looked up", async () => {
    const upstream = await startUpstream();
    let release = (): void => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const front = await startFront(upstream.port, PHONE, held);

    const phone = new WebSocket(`ws://127.0.0.1:${front.port}/code/${PROJECT}/`);
    await new Promise((resolve) => phone.once("open", resolve));
    phone.close();
    await new Promise((resolve) => phone.once("close", resolve));
    // The front's side of the socket ends a moment after the phone's.
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(upstream.sockets).toEqual([]);
  });

  it("closes the phone's socket when the owning runtime closes", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const { ws, closed } = await openSocket(front.port, `/code/${PROJECT}/`);
    ws.send("hello");
    await nextMessage(ws);
    upstream.sockets[0]?.close(1001, "going away");
    expect(await closed).toBe(1001);
  });

  it("refuses with 4403 while the setting is off and 4503 without a live runtime", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setAllowed(false);
    expect(await (await openSocket(front.port, `/code/${PROJECT}/`)).closed).toBe(4403);
    front.setAllowed(true);
    front.setLease(false);
    expect(await (await openSocket(front.port, `/code/${PROJECT}/`)).closed).toBe(4503);
    expect(upstream.sockets).toHaveLength(0);
  });

  it("cuts an open socket at its next frame once the setting is turned off", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const { ws, closed } = await openSocket(front.port, `/code/${PROJECT}/`);
    ws.send("one");
    await nextMessage(ws);
    front.setAllowed(false);
    ws.send("two");
    expect(await closed).toBe(4403);
  });

  it("bridges a phone's root socket to the chat runtime and refuses the Mac app's", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const { ws } = await openSocket(front.port, "/");
    ws.send("hello chat");
    expect((await nextMessage(ws)).text).toBe("hello chat");
    expect(front.audit).toContainEqual(expect.objectContaining({ detail: "chat" }));
    const mac = await startFront(upstream.port, MAC_APP);
    expect(await (await openSocket(mac.port, "/")).closed).toBe(4403);
  });

  it("asks for the chat runtime and refuses with 4503 while it is not running", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setChatLease(false);
    expect(await (await openSocket(front.port, "/")).closed).toBe(4503);
    expect(front.wakes()).toBe(1);
  });
});

describe("chat proxy over HTTP", () => {
  it("relays a phone's root API call to the chat runtime", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const reply = await call(front.port, "/api/action", {
      method: "POST",
      body: JSON.stringify({ id: "r1", method: "sendMessage", params: { text: "Grüße 👋" } }),
      headers: { "Content-Type": "application/json" }
    });
    expect(reply.status).toBe(201);
    expect(JSON.parse(String(reply.json.echoed))).toMatchObject({ params: { text: "Grüße 👋" } });
    expect(upstream.seen[0]?.headers["x-mokun-token"]).toBe(LEASE_TOKEN);
    expect((await call(front.port, "/api/state?since=3")).status).toBe(201);
    expect(upstream.seen[1]?.url).toBe("/api/state?since=3");
  });

  it("answers its own methods and routes itself", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const reply = await call(front.port, "/api/action", {
      method: "POST",
      body: JSON.stringify({ id: "r1", method: "listCodeProjects", params: {} }),
      headers: { "Content-Type": "application/json" }
    });
    expect(reply.json.answeredBy).toBe("companion");
    expect((await call(front.port, "/health")).status).toBe(404);
    expect((await call(front.port, "/api/companion/devices")).status).toBe(404);
    expect(upstream.seen).toHaveLength(0);
  });

  it("answers the phone's own sign-out itself, never at a runtime", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    const reply = await call(front.port, "/api/action", {
      method: "POST",
      body: JSON.stringify({ id: "r1", method: "revokeOwnDevice" }),
      headers: { "Content-Type": "application/json" }
    });
    expect(reply.json.answeredBy).toBe("companion");
    expect(upstream.seen).toHaveLength(0);
  });

  it("forwards none of the Mac app's calls and leaves it the gateway's health", async () => {
    const upstream = await startUpstream();
    const mac = await startFront(upstream.port, MAC_APP);
    expect(await call(mac.port, "/api/state")).toMatchObject({ json: { error: "Not found" } });
    expect((await call(mac.port, `/code/${PROJECT}/api/state`)).status).toBe(404);
    // `/health` is left to the gateway's own listener (here the test front's plain 404).
    expect((await call(mac.port, "/health")).json).toEqual({});
    expect(upstream.seen).toHaveLength(0);
  });

  it("asks for the chat runtime once it is not running and answers 503", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    front.setChatLease(false);
    expect(await call(front.port, "/api/state")).toMatchObject({
      status: 503,
      json: { error: "runtime_not_running" }
    });
    expect(front.wakes()).toBe(1);
    front.setChatLease(true);
    expect((await call(front.port, "/api/state")).status).toBe(201);
  });

  it("logs an approval given through the chat runtime", async () => {
    const upstream = await startUpstream();
    const front = await startFront(upstream.port);
    await call(front.port, "/api/action", {
      method: "POST",
      body: JSON.stringify({
        id: "r1",
        method: "resolvePermission",
        params: { allowed: false, toolCallId: "t" }
      }),
      headers: { "Content-Type": "application/json" }
    });
    expect(front.audit).toEqual([
      expect.objectContaining({
        type: "approval",
        device: "Test iPhone",
        detail: expect.stringMatching(/^chat resolvePermission/)
      })
    ]);
  });
});
