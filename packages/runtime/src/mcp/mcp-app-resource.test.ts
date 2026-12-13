import { describe, expect, it, vi } from "vitest";

import {
  McpAppResourceCache,
  McpAppResourceError,
  parseMcpAppResource
} from "./mcp-app-resource.js";

const URI = "ui://srv/view";
const MIME = "text/html;profile=mcp-app";

describe("MCP App resource", () => {
  it("accepts text or base64 HTML with the MCP App mime type and reads its CSP", () => {
    const parsed = parseMcpAppResource(URI, {
      contents: [
        {
          uri: URI,
          mimeType: "text/html; profile=mcp-app",
          text: "<p>hi</p>",
          _meta: { ui: { csp: { resourceDomains: ["https://cdn.example"] }, prefersBorder: false } }
        }
      ]
    });
    expect(parsed).toEqual({
      html: "<p>hi</p>",
      csp: {
        connectDomains: [],
        resourceDomains: ["https://cdn.example"],
        frameDomains: [],
        baseUriDomains: []
      },
      prefersBorder: false
    });
    const blob = Buffer.from("<p>b</p>").toString("base64");
    expect(parseMcpAppResource(URI, { contents: [{ uri: URI, mimeType: MIME, blob }] }).html).toBe(
      "<p>b</p>"
    );
  });

  it("rejects a wrong mime type, a missing document and an oversized view", () => {
    expect(() =>
      parseMcpAppResource(URI, { contents: [{ uri: URI, mimeType: "text/html", text: "x" }] })
    ).toThrow(McpAppResourceError);
    expect(() =>
      parseMcpAppResource(URI, { contents: [{ uri: "ui://other", mimeType: MIME, text: "x" }] })
    ).toThrow(/exactly one/);
    const big = "x".repeat(512 * 1024 + 1);
    expect(() =>
      parseMcpAppResource(URI, { contents: [{ uri: URI, mimeType: MIME, text: big }] })
    ).toThrow(/KiB/);
  });

  it("caches per server and URI, with a TTL", async () => {
    let now = 0;
    const cache = new McpAppResourceCache(() => now);
    const readResource = vi.fn(async () => ({
      contents: [{ uri: URI, mimeType: MIME, text: "<p>v</p>" }]
    }));
    const client = { readResource } as unknown as Parameters<McpAppResourceCache["read"]>[0];
    await cache.read(client, "a", URI);
    await cache.read(client, "a", URI);
    expect(readResource).toHaveBeenCalledTimes(1);
    await cache.read(client, "b", URI);
    expect(readResource).toHaveBeenCalledTimes(2);
    now = 11 * 60_000;
    await cache.read(client, "a", URI);
    expect(readResource).toHaveBeenCalledTimes(3);
  });
});
