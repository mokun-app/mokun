/**
 * OAuth on the first authenticated request, not only on connect: a 2026
 * stateless server answers `server/discover` / `initialize` anonymously and
 * challenges the first `tools/list` or `tools/call` (Apify does this). The
 * routed `baseFetch` sits UNDER the URL guard (pattern: `mcp-preflight.test.ts`);
 * the "browser" follows the authorization URL straight to the real loopback
 * callback server.
 */
import { makeTempDir } from "@mokun/core/test-support";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";

import { HttpMcpClient } from "./mcp-client.js";
import { mcpOAuthStoragePath, writeMcpOAuthState } from "../provider/oauth/mcp-oauth-store.js";
import { OAuthAuthorizationIncompleteError } from "../provider/oauth/oauth-provider.js";
import { probeMcpServer } from "./mcp-preflight.js";
import type { FetchLike, ResolveHost } from "../utils/url-guard.js";

const MCP_URL = "http://127.0.0.1/mcp";
const PRM_URL = "http://127.0.0.1/.well-known/oauth-protected-resource/mcp";
const ISSUER = "https://auth.example.com";
const TOKEN = "token-1";

const resolveHost: ResolveHost = async (host) => {
  if (host === "auth.example.com") return ["93.184.216.35"];
  throw new Error(`ENOTFOUND ${host}`);
};

function fixtureServer(): McpServer {
  const server = new McpServer(
    { name: "mokun-challenge-fixture", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );
  server.registerTool("whoami", { description: "Who am I." }, async () => ({
    content: [{ type: "text", text: "authorized" }]
  }));
  return server;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

/** Methods the server answers without credentials — everything else needs the bearer. */
const ANONYMOUS = new Set(["server/discover", "initialize", "notifications/initialized"]);

interface Fixture {
  baseFetch: FetchLike;
  /** `<method> <auth|anon> <status>` per MCP request. */
  mcpLog: string[];
  oauthLog: string[];
}

function challengeFixture(): Fixture {
  const handler = createMcpHandler(fixtureServer);
  const mcpLog: string[] = [];
  const oauthLog: string[] = [];
  const baseFetch: FetchLike = async (input, init) => {
    const request = new Request(String(input), init);
    const url = new URL(request.url);
    if (request.url === PRM_URL) {
      return json({ resource: MCP_URL, authorization_servers: [ISSUER] });
    }
    if (url.origin === ISSUER) {
      oauthLog.push(`${request.method} ${url.pathname}`);
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          registration_endpoint: `${ISSUER}/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"]
        });
      }
      if (url.pathname === "/register") {
        const metadata = (await request.json()) as Record<string, unknown>;
        return json({ ...metadata, client_id: "client-1" }, 201);
      }
      if (url.pathname === "/token") {
        const form = new URLSearchParams(await request.text());
        if (form.get("code") !== "code-1" || !form.get("code_verifier")) {
          return json({ error: "invalid_grant" }, 400);
        }
        return json({ access_token: TOKEN, token_type: "Bearer", expires_in: 3600 });
      }
      return new Response("not found", { status: 404 });
    }
    if (request.url.startsWith(MCP_URL)) {
      const body =
        request.method === "POST" ? ((await request.clone().json()) as { method?: string }) : {};
      const method = body.method ?? request.method;
      const authorized = request.headers.get("authorization") === `Bearer ${TOKEN}`;
      if (!authorized && !ANONYMOUS.has(method)) {
        mcpLog.push(`${method} anon 401`);
        return new Response("unauthorized", {
          status: 401,
          headers: { "www-authenticate": `Bearer resource_metadata="${PRM_URL}"` }
        });
      }
      const response = await handler.fetch(request);
      mcpLog.push(`${method} ${authorized ? "auth" : "anon"} ${response.status}`);
      return response;
    }
    return new Response("not found", { status: 404 });
  };
  return { baseFetch, mcpLog, oauthLog };
}

/** The user's browser: consent at once, land on the loopback callback. */
function consentingBrowser(opened: string[]): (url: string) => void {
  return (authorizationUrl) => {
    opened.push(authorizationUrl);
    const url = new URL(authorizationUrl);
    const callback = new URL(url.searchParams.get("redirect_uri")!);
    callback.searchParams.set("code", "code-1");
    callback.searchParams.set("state", url.searchParams.get("state")!);
    callback.searchParams.set("iss", ISSUER);
    void fetch(callback).then((response) => response.text());
  };
}

function client(fixture: Fixture, storageDir: string, opened: string[]): HttpMcpClient {
  return new HttpMcpClient({
    id: "challenge",
    url: MCP_URL,
    transport: "streamable-http",
    oauthStorageDir: storageDir,
    oauthSecretStore: null,
    timeoutMs: 10_000,
    baseFetch: fixture.baseFetch,
    resolveHost,
    openAuthorizationUrl: consentingBrowser(opened)
  });
}

describe("HttpMcpClient — OAuth on the first authenticated request", () => {
  it("connects anonymously, authorizes on the tools/list 401 and retries it", async () => {
    const fixture = challengeFixture();
    const storageDir = await makeTempDir("mokun-mcp-challenge-");
    const opened: string[] = [];
    const mcp = client(fixture, storageDir, opened);
    try {
      await mcp.connect();
      expect(opened).toEqual([]);

      const tools = await mcp.withSignInPermitted(() => mcp.listTools());
      expect(tools.map((tool) => tool.name)).toEqual(["whoami"]);
      expect(opened).toHaveLength(1);
      expect(new URL(opened[0]!).origin).toBe(ISSUER);
      expect(fixture.mcpLog).toContain("tools/list anon 401");
      expect(fixture.mcpLog.at(-1)).toBe("tools/list auth 200");
      expect(fixture.oauthLog).toEqual(expect.arrayContaining(["POST /register", "POST /token"]));

      // The token is the transport's from now on: no second prompt.
      await expect(mcp.callTool("whoami", {})).resolves.toContain("authorized");
      expect(opened).toHaveLength(1);
    } finally {
      await mcp.disconnect();
    }

    // Persisted: a fresh client (next launch) never opens the browser.
    const again = client(fixture, storageDir, opened);
    try {
      await again.connect();
      await expect(again.listTools()).resolves.toHaveLength(1);
      expect(opened).toHaveLength(1);
    } finally {
      await again.disconnect();
    }
  }, 20_000);

  it("authorizes whichever request is challenged first — here tools/call", async () => {
    const fixture = challengeFixture();
    const opened: string[] = [];
    const mcp = client(fixture, await makeTempDir("mokun-mcp-challenge-"), opened);
    try {
      await mcp.connect();
      await expect(mcp.withSignInPermitted(() => mcp.callTool("whoami", {}))).resolves.toContain(
        "authorized"
      );
      expect(opened).toHaveLength(1);
      expect(fixture.mcpLog).toContain("tools/call anon 401");
      expect(fixture.mcpLog.at(-1)).toBe("tools/call auth 200");
    } finally {
      await mcp.disconnect();
    }
  }, 20_000);

  it("never opens a browser outside a user-started sign-in", async () => {
    const fixture = challengeFixture();
    const opened: string[] = [];
    const mcp = client(fixture, await makeTempDir("mokun-mcp-challenge-"), opened);
    try {
      await mcp.connect();
      await expect(mcp.listTools()).rejects.toBeInstanceOf(OAuthAuthorizationIncompleteError);
      expect(opened).toEqual([]);
    } finally {
      await mcp.disconnect();
    }
  }, 20_000);

  it("replaces a registration stamped with an earlier loopback port", async () => {
    const fixture = challengeFixture();
    const storageDir = await makeTempDir("mokun-mcp-challenge-");
    await writeMcpOAuthState(
      mcpOAuthStoragePath("challenge", storageDir),
      {
        clientInformation: { client_id: "old-client", issuer: ISSUER },
        registeredRedirectUri: "http://127.0.0.1:1/callback"
      },
      null
    );
    const opened: string[] = [];
    const mcp = client(fixture, storageDir, opened);
    try {
      await mcp.connect();
      await expect(mcp.withSignInPermitted(() => mcp.listTools())).resolves.toHaveLength(1);
      expect(opened).toHaveLength(1);
      const authorize = new URL(opened[0]!);
      expect(authorize.searchParams.get("client_id")).toBe("client-1");
      const redirect = authorize.searchParams.get("redirect_uri");
      expect(redirect).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
      expect(redirect).not.toBe("http://127.0.0.1:1/callback");
      expect(fixture.oauthLog).toContain("POST /register");
      expect(fixture.mcpLog.at(-1)).toBe("tools/list auth 200");
    } finally {
      await mcp.disconnect();
    }
  }, 20_000);

  it("without an OAuth provider the 401 surfaces at once instead of waiting", async () => {
    const fixture = challengeFixture();
    const mcp = new HttpMcpClient({
      id: "challenge",
      url: MCP_URL,
      transport: "streamable-http",
      timeoutMs: 10_000,
      baseFetch: fixture.baseFetch,
      resolveHost
    });
    try {
      await mcp.connect();
      await expect(mcp.listTools()).rejects.toThrow();
    } finally {
      await mcp.disconnect();
    }
  });
});

describe("probeMcpServer — anonymous discover, challenged tools/list", () => {
  it("reports needs_auth with the challenge's resource metadata, not ready", async () => {
    const fixture = challengeFixture();
    const report = await probeMcpServer({
      url: MCP_URL,
      baseFetch: fixture.baseFetch,
      resolveHost
    });
    expect(report.status).toBe("needs_auth");
    expect(report.initialize).toBe("ok");
    expect(report.server?.name).toBe("mokun-challenge-fixture");
    expect(report.httpStatus).toBe(401);
    expect(report.auth).toMatchObject({
      required: true,
      resource: MCP_URL,
      resourceMetadataUrl: PRM_URL,
      registration: "dynamic"
    });
    expect(report.tools).toBeUndefined();
    expect(report.warnings.map((warning) => warning.code)).not.toContain("tools_unavailable");
    // Side-effect free: no registration, no token request.
    expect(
      fixture.oauthLog.some((call) => call.includes("/register") || call.includes("/token"))
    ).toBe(false);
  });
});
