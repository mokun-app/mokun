import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import contract from "../../../../contracts/companion-protocol-version.json" with { type: "json" };
import { credentialNotice, protocolOutcome, readHealth, readRunning } from "./health.js";
import { createNodeTransport } from "./transport.js";

let server: Server | null = null;
afterEach(() => server?.close());

/** A runtime that answers health and one action, and records the headers it was sent. */
async function runtime(health: object, action: object = {}) {
  const seen: IncomingHttpHeaders[] = [];
  server = createServer((request, response) => {
    seen.push(request.headers);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(request.url === "/health" ? health : action));
  });
  server.on("upgrade", (request, socket) => {
    seen.push(request.headers);
    socket.destroy();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as AddressInfo).port, token: "t", seen };
}

describe("protocol check", () => {
  it("follows the contract's cases", () => {
    const expected = { connect: "connect", updateApp: "client", updateHost: "host" } as const;
    for (const each of contract.cases) {
      expect(protocolOutcome(each.app, each.host), each.name).toBe(
        expected[each.outcome as keyof typeof expected]
      );
    }
  });

  it("stops with a message that says which side to update", () => {
    expect(() => readHealth({ protocolVersion: 2 })).toThrow("Update this terminal client");
  });

  it("knows views only when the runtime lists them", () => {
    expect(readHealth({ protocolVersion: 1, features: ["views"] })).toEqual({ views: true });
    expect(readHealth({ protocolVersion: 1 })).toEqual({ views: false });
  });
});

describe("model key notice", () => {
  it("reads the runtime's answer and speaks only when the key needs the user", () => {
    expect(readHealth({ modelCredential: "missing" }).modelCredential).toBe("missing");
    expect(readHealth({ modelCredential: null })).not.toHaveProperty("modelCredential");
    expect(credentialNotice("missing")).toBe("No key for this model yet. Run /connect to add one.");
    expect(credentialNotice("rejected")).toContain("/connect");
    expect(credentialNotice("expired")).toContain("/connect");
    for (const fine of ["ok", "notRequired", undefined]) expect(credentialNotice(fine)).toBeNull();
  });
});

describe("transport", () => {
  it("passes an answer through unchanged and names its view on every request", async () => {
    const content = "a\tb\u001b[2J";
    const endpoint = await runtime({ protocolVersion: 1 }, { id: "1", result: { content } });
    const transport = createNodeTransport(endpoint, "en", "view-1");
    const answer = await transport.execute("c", { id: "1", method: "exportSession" });
    expect(answer).toEqual({ ok: true, body: { id: "1", result: { content } } });
    await expect(transport.connect("/w", "code", () => {})).rejects.toThrow("websocket failed");
    expect(endpoint.seen.map((headers) => headers["x-mokun-view"])).toEqual([
      "view-1",
      "view-1",
      "view-1"
    ]);
  });

  it("sends no view header to a runtime without views", async () => {
    const endpoint = await runtime({ protocolVersion: 1 });
    await createNodeTransport(endpoint, "en").execute("c", { id: "1", method: "listSessions" });
    expect(endpoint.seen[0]).not.toHaveProperty("x-mokun-view");
  });
});

describe("a runtime that is gone or ending", () => {
  it("is looked up again, once, before the socket opens", async () => {
    const next = await runtime({ protocolVersion: 1 });
    const rediscover = vi.fn(async () => next);
    // Nothing listens on port 1.
    const transport = createNodeTransport({ port: 1, token: "old" }, "en", null, rediscover);
    await expect(transport.connect("/w", "code", () => {})).rejects.toThrow("websocket failed");
    expect(rediscover).toHaveBeenCalledTimes(1);
    expect(next.seen[0]?.["x-mokun-token"]).toBe("t");
  });
});

describe("readRunning", () => {
  it("names what outlives this client and leaves the user's own terminals out", () => {
    const running = [
      { kind: "chat", name: "" },
      { kind: "command", name: "npm run dev" },
      { kind: "terminal", name: "vim" }
    ];
    expect(readRunning({ running })).toEqual(["an untitled chat", "npm run dev"]);
    expect(readRunning({})).toEqual([]);
  });
});
