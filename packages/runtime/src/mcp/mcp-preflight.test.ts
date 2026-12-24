/**
 * Preflight against an in-process HTTP MCP fixture (pattern:
 * `mcp-2026-http.fixture.test.ts`): no sockets, no real OAuth provider. The
 * routed `baseFetch` sits UNDER the URL guard, so the guard runs for real.
 */
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { opClass, resolveDeadline } from "../utils/learned-deadline.js";
import { probeMcpServer, resolveProbeRegistration } from "./mcp-preflight.js";
import type { FetchLike, ResolveHost } from "../utils/url-guard.js";

const MCP_URL = "http://127.0.0.1/mcp";
const PRM_URL = "http://127.0.0.1/.well-known/oauth-protected-resource/mcp";
const AS_META = "https://auth.example.com/.well-known/oauth-authorization-server";

function fixtureServer(): McpServer {
  const server = new McpServer(
    { name: "mokun-preflight-fixture", version: "2.1.0" },
    { capabilities: { tools: {} } }
  );
  server.registerTool(
    "read_notes",
    { description: "Read notes.", annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: "text", text: "ok" }] })
  );
  server.registerTool(
    "delete_note",
    { description: "Delete a note.", annotations: { destructiveHint: true } },
    async () => ({ content: [{ type: "text", text: "gone" }] })
  );
  return server;
}

const resolveHost: ResolveHost = async (host) => {
  if (host === "auth.example.com") return ["93.184.216.35"];
  if (host === "mcp.example.com") return ["93.184.216.34"];
  throw new Error(`ENOTFOUND ${host}`);
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function routedFetch(options: { requireAuth: boolean; dcr?: boolean; cimd?: boolean }): FetchLike {
  const handler = createMcpHandler(fixtureServer);
  return async (input, init) => {
    const request = new Request(String(input), init);
    const url = request.url;
    if (url === PRM_URL) {
      return json({
        resource: MCP_URL,
        authorization_servers: ["https://auth.example.com"],
        scopes_supported: ["notes:read", "notes:write"]
      });
    }
    if (url === AS_META) {
      return json({
        issuer: "https://auth.example.com",
        authorization_endpoint: "https://auth.example.com/authorize",
        token_endpoint: "https://auth.example.com/token",
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        ...(options.dcr ? { registration_endpoint: "https://auth.example.com/register" } : {}),
        ...(options.cimd ? { client_id_metadata_document_supported: true } : {})
      });
    }
    if (url.startsWith(MCP_URL)) {
      if (options.requireAuth && !request.headers.get("authorization")) {
        return new Response("unauthorized", {
          status: 401,
          headers: {
            "www-authenticate": `Bearer resource_metadata="${PRM_URL}", scope="notes:read"`
          }
        });
      }
      return handler.fetch(request);
    }
    return new Response("not found", { status: 404 });
  };
}

describe("probeMcpServer", () => {
  it("reports an open server: initialize, capabilities and annotated tools", async () => {
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: routedFetch({ requireAuth: false }),
      resolveHost
    });
    expect(report.status).toBe("ready");
    expect(report.initialize).toBe("ok");
    expect(report.server).toMatchObject({ name: "mokun-preflight-fixture", version: "2.1.0" });
    expect(report.server?.capabilities).toContain("tools");
    expect(report.auth.required).toBe(false);
    expect(report.auth.registration).toBe("not_needed");
    expect(report.tools?.items).toEqual(
      expect.arrayContaining([
        { name: "read_notes", readOnlyHint: true },
        { name: "delete_note", destructiveHint: true }
      ])
    );
  });

  it("discovers RFC 9728 + RFC 8414 metadata behind a 401 without registering anything", async () => {
    const calls: string[] = [];
    const base = routedFetch({ requireAuth: true, dcr: true });
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: async (input, init) => {
        calls.push(`${init?.method ?? "GET"} ${String(input)}`);
        return base(input, init);
      },
      resolveHost
    });
    expect(report.status).toBe("needs_auth");
    expect(report.initialize).toBe("auth_required");
    expect(report.httpStatus).toBe(401);
    expect(report.auth).toMatchObject({
      required: true,
      resource: MCP_URL,
      resourceMetadataUrl: PRM_URL,
      requiredScopes: ["notes:read"],
      scopesSupported: ["notes:read", "notes:write"],
      registration: "dynamic"
    });
    expect(report.auth.authorizationServers[0]).toMatchObject({
      issuer: "https://auth.example.com",
      pkceS256: true,
      dynamicRegistration: true,
      clientMetadataDocument: false,
      refreshTokens: true
    });
    // Side-effect free: no registration, no token request.
    expect(calls.some((call) => call.includes("/register") || call.includes("/token"))).toBe(false);
  });

  it("asks for client configuration when the AS has neither DCR nor a configured CIMD", async () => {
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: routedFetch({ requireAuth: true, cimd: true }),
      resolveHost
    });
    expect(report.status).toBe("needs_client_config");
    expect(report.auth.registration).toBe("manual_required");
    const configured = await probeMcpServer({
      url: MCP_URL,
      oauth: { clientMetadataUrl: "https://mokun.example.org/client.json" },
      baseFetch: routedFetch({ requireAuth: true, cimd: true }),
      resolveHost
    });
    expect(configured.status).toBe("needs_auth");
    expect(configured.auth.registration).toBe("client_metadata");
  });

  it("reports a guard refusal as blocked", async () => {
    const report = await probeMcpServer({
      url: "https://mcp.example.com/mcp",
      baseFetch: async () =>
        new Response(null, { status: 307, headers: { location: "http://169.254.169.254/latest" } }),
      resolveHost
    });
    expect(report.status).toBe("blocked");
    expect(report.warnings[0]?.message).toMatch(/Blocked MCP request/);
  });

  it("reports an unreachable server", async () => {
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: async () => {
        throw new TypeError("fetch failed");
      },
      resolveHost
    });
    expect(report.status).toBe("unreachable");
    expect(report.httpStatus).toBeUndefined();
  });
});

/** A host that never answers; it fails only when the probe aborts. */
const silentFetch: FetchLike = (_input, init) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) return reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

describe("probe deadline", () => {
  afterEach(() => vi.useRealTimers());

  const bounds = { floorMs: 15_000, ceilingMs: 60_000, priorMs: 15_000 };

  it("cuts a silent host at the prior, names the cut and waits longer next time", async () => {
    vi.useFakeTimers();
    const key = opClass("mcp", "preflight", "streamable-http");
    expect(resolveDeadline(key, bounds)).toMatchObject({ ms: 15_000, basis: "prior" });
    const pending = probeMcpServer({
      url: MCP_URL,
      resolveHost,
      baseFetch: silentFetch
    });
    await vi.advanceTimersByTimeAsync(15_000);
    const report = await pending;
    expect(report.status).toBe("unreachable");
    expect(report.warnings[0]?.message).toContain("cut at 15000 ms (prior)");
    expect(resolveDeadline(key, bounds)).toMatchObject({ ms: 30_000, backoff: 1 });
  });

  it("refuses an sse target without dialing it", async () => {
    const baseFetch = vi.fn(silentFetch);
    const report = await probeMcpServer({ url: MCP_URL, transport: "sse", resolveHost, baseFetch });
    expect(report.status).toBe("error");
    expect(report.warnings[0]).toMatchObject({ code: "unsupported_transport" });
    expect(baseFetch).not.toHaveBeenCalled();
  });

  it("keeps a caller's own timeout out of the learned class", async () => {
    vi.useFakeTimers();
    const key = opClass("mcp", "preflight", "streamable-http");
    const before = resolveDeadline(key, bounds).samples;
    const pending = probeMcpServer({
      url: MCP_URL,
      timeoutMs: 2_000,
      resolveHost,
      baseFetch: silentFetch
    });
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;
    expect(resolveDeadline(key, bounds).samples).toBe(before);
  });
});

describe("resolveProbeRegistration (same priority as MokunOAuthProvider)", () => {
  const server = {
    issuer: "https://a",
    pkceS256: true,
    dynamicRegistration: true,
    clientMetadataDocument: true,
    refreshTokens: true,
    scopesSupported: []
  };
  it("pre-registered → CIMD → DCR → manual", () => {
    expect(
      resolveProbeRegistration(true, [server], { clientId: "x", clientMetadataUrl: "https://c/d" })
    ).toBe("pre_registered");
    expect(resolveProbeRegistration(true, [server], { clientMetadataUrl: "https://c/d" })).toBe(
      "client_metadata"
    );
    expect(resolveProbeRegistration(true, [server], undefined)).toBe("dynamic");
    expect(
      resolveProbeRegistration(true, [{ ...server, dynamicRegistration: false }], undefined)
    ).toBe("manual_required");
    expect(resolveProbeRegistration(false, [], undefined)).toBe("not_needed");
  });
});

describe("probe summary (presentation scalars)", () => {
  it("renders a headline, tone and lines for clients", async () => {
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: routedFetch({ requireAuth: true, dcr: true }),
      resolveHost
    });
    expect(report.summary).toMatchObject({
      headline: "Reachable — sign-in opens in your browser when you add it",
      tone: "ok"
    });
    expect(report.summary?.lines).toEqual(
      expect.arrayContaining([
        "Sign-in required (HTTP 401) · scopes notes:read",
        "Client: Mokun registers itself (dynamic client registration)"
      ])
    );
  });
});
