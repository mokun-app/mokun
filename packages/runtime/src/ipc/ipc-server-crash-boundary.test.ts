import { connect } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { IpcServer } from "./ipc-server.js";
import {
  firstQueryValues,
  isAllowedWsOrigin,
  parseRequestUrl,
  WS_MAX_PAYLOAD_BYTES
} from "./ipc-crash-boundary.js";

const TOKEN = "boundary-secret";

const servers: IpcServer[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function makeServer(overrides: Record<string, unknown> = {}, port = 0): IpcServer {
  const deps = {
    store: {
      getState: () => ({ activeModel: "test-model", messages: [], attachments: [], todos: [] }),
      setState: vi.fn(),
      subscribe: () => () => {}
    },
    agentController: { getToolDiagnostics: () => ({}) },
    docsyncController: {},
    selectionStore: {},
    gateway: {},
    workspaceRoot: "/tmp/mokun",
    getAvailableModels: () => [],
    getWorkspaceSummary: () => "",
    ...overrides
  } as never;
  const server = new IpcServer(deps, port, { authToken: TOKEN });
  servers.push(server);
  return server;
}

/** One raw HTTP exchange: the request line goes out byte for byte, as a hostile peer sends it. */
function rawExchange(port: number, requestLine: string, headers: string[] = []): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    let received = "";
    socket.on("data", (chunk) => (received += chunk.toString()));
    socket.on("close", () => resolve(received));
    socket.on("error", reject);
    socket.write(
      [requestLine, "Host: 127.0.0.1", ...headers, "Connection: close", "", ""].join("\r\n")
    );
  });
}

type SendableSocket = { send(data: Buffer, options: { binary: boolean }): void };

function openSocket(port: number, headers: Record<string, string>, query = "") {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/${query}`, { headers } as never);
  const closed = new Promise<number>((resolve) => ws.on("close", (code: number) => resolve(code)));
  const opened = new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  return { ws, closed, opened, raw: ws as unknown as SendableSocket };
}

describe("request target parsing", () => {
  it("returns null for a target the URL parser rejects, without throwing", () => {
    expect(parseRequestUrl("http://[::1/x")).toBeNull();
    expect(parseRequestUrl("/x?y=1")?.pathname).toBe("/x");
    expect(parseRequestUrl("//host/x")?.pathname).toBe("//host/x");
    expect(parseRequestUrl(undefined)).toBeNull();
  });

  it("reads the first value of a repeated query key and tolerates prototype names", () => {
    const query = firstQueryValues(
      new URL("http://localhost/x?view=design&view=other&__proto__=1")
    );
    expect(query.view).toBe("design");
    expect(query["__proto__"]).toBe("1");
  });

  it("admits a WebSocket upgrade with no Origin or the server's own, never a foreign page", () => {
    const upgrade = (headers: Record<string, string>) => ({ headers }) as never;
    expect(isAllowedWsOrigin(upgrade({ host: "127.0.0.1:4000" }))).toBe(true);
    expect(
      isAllowedWsOrigin(upgrade({ host: "127.0.0.1:4000", origin: "http://127.0.0.1:4000" }))
    ).toBe(true);
    expect(
      isAllowedWsOrigin(upgrade({ host: "127.0.0.1:4000", origin: "https://evil.example" }))
    ).toBe(false);
    expect(isAllowedWsOrigin(upgrade({ host: "127.0.0.1:4000", origin: "null" }))).toBe(false);
  });

  it("refuses a same-origin page on a rebound DNS name, admits loopback, IP literals and the configured host", () => {
    const upgrade = (host: string) => ({ headers: { host, origin: `http://${host}` } }) as never;
    expect(isAllowedWsOrigin(upgrade("rebound.example:4000"))).toBe(false);
    expect(isAllowedWsOrigin(upgrade("localhost:4000"))).toBe(true);
    expect(isAllowedWsOrigin(upgrade("[::1]:4000"))).toBe(true);
    expect(isAllowedWsOrigin(upgrade("192.168.1.20:8790"))).toBe(true);
    expect(isAllowedWsOrigin(upgrade("mac.tailnet.example:8790"))).toBe(false);
    expect(isAllowedWsOrigin(upgrade("mac.tailnet.example:8790"), ["mac.tailnet.example"])).toBe(
      true
    );
  });
});

describe("IpcServer crash boundary", () => {
  it("answers a malformed request target with 400 instead of killing the process", async () => {
    const server = makeServer();
    const port = await server.start();
    const authed = await rawExchange(port, "GET http://[::1/x HTTP/1.1", [
      `X-Mokun-Token: ${TOKEN}`
    ]);
    expect(authed).toMatch(/^HTTP\/1\.1 400/);
    // Unauthenticated, the same request never reaches the parser.
    const anonymous = await rawExchange(port, "GET http://[::1/x HTTP/1.1");
    expect(anonymous).toMatch(/^HTTP\/1\.1 401/);
    const health = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { "X-Mokun-Token": TOKEN }
    });
    expect(health.status).toBe(200);
  });

  it("answers 500 JSON when a route throws synchronously", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const server = makeServer({
      getAvailableModels: () => {
        throw new Error("EACCES: permission denied");
      }
    });
    const port = await server.start();
    const res = await fetch(`http://127.0.0.1:${port}/api/models`, {
      headers: { "X-Mokun-Token": TOKEN }
    });
    expect(res.status).toBe(500);
    // The body names no internals.
    expect(await res.json()).toEqual({ error: "Internal error" });
    const after = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { "X-Mokun-Token": TOKEN }
    });
    expect(after.status).toBe(200);
  });

  it("survives an invalid UTF-8 frame from an authenticated or unauthenticated peer", async () => {
    const server = makeServer();
    const port = await server.start();
    const badFrame = Buffer.from([0xc3, 0x28]);

    const good = openSocket(port, { "X-Mokun-Token": TOKEN });
    await good.opened;
    good.raw.send(badFrame, { binary: false });
    expect(await good.closed).toBe(1007);

    const wrong = openSocket(port, { "X-Mokun-Token": "wrong" });
    await wrong.opened;
    wrong.raw.send(badFrame, { binary: false });
    await wrong.closed;

    const health = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { "X-Mokun-Token": TOKEN }
    });
    expect(health.status).toBe(200);
  });

  it("closes a connection that sends more than a ping can be", async () => {
    const server = makeServer();
    const port = await server.start();
    const client = openSocket(port, { "X-Mokun-Token": TOKEN });
    await client.opened;
    client.raw.send(Buffer.alloc(WS_MAX_PAYLOAD_BYTES + 1, 0x61), { binary: false });
    expect(await client.closed).toBe(1009);
  });

  it("refuses an upgrade a foreign web page opened", async () => {
    const server = makeServer();
    const port = await server.start();
    const client = openSocket(port, { "X-Mokun-Token": TOKEN, Origin: "https://evil.example" });
    await client.opened;
    expect(await client.closed).toBe(4403);
  });

  it("admits the dev-server origin only under the query-token opt-in, and still checks the token", async () => {
    vi.stubEnv("MOKUN_WS_QUERY_TOKEN", "1");
    const server = makeServer();
    const port = await server.start();
    const origin = { Origin: "http://localhost:1420" };

    const admitted = openSocket(port, origin, `?token=${TOKEN}`);
    await admitted.opened;
    await new Promise((resolve) => setTimeout(resolve, 100));
    admitted.ws.close();
    // 1005: the client's own close without a status, not a refusal by the server.
    expect(await admitted.closed).toBe(1005);

    const wrongToken = openSocket(port, origin, "?token=not-the-token");
    await wrongToken.opened;
    expect(await wrongToken.closed).toBe(4401);
  });

  it("rejects start() when the port is taken instead of raising an uncaught error", async () => {
    const first = makeServer();
    const port = await first.start();
    const second = makeServer({}, port);
    await expect(second.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
  });
});
