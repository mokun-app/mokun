import http from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("node:dns", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:dns")>();
  const lookup = (_host: string, _options: unknown, callback: (...args: unknown[]) => void) =>
    callback(null, [{ address: "127.0.0.1", family: 4 }]);
  return { ...original, default: { ...original, lookup }, lookup };
});

const { createGuardedMcpFetch } = await import("./mcp-url-guard.js");

describe("default guarded fetch", () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.close();
  });

  const guarded = (serverAddress: string) =>
    createGuardedMcpFetch({
      serverUrl: `http://pub.test:${port}/mcp`,
      resolveHost: async () => [serverAddress]
    });

  it("returns the global Response class the MCP SDK checks with instanceof", async () => {
    const response = await guarded("127.0.0.1")(`http://pub.test:${port}/mcp`);
    expect(response).toBeInstanceOf(Response);
    expect(await response.text()).toBe("ok");
  });

  it("dials through the guard: a public name that resolves to loopback is refused", async () => {
    await expect(guarded("93.184.216.34")(`http://other.test:${port}/token`)).rejects.toThrow();
  });

  it("refuses the trusted host too when a public server rebinds to loopback", async () => {
    await expect(guarded("93.184.216.34")(`http://pub.test:${port}/mcp`)).rejects.toThrow();
  });
});
