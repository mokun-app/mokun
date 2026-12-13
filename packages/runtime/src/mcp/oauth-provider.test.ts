import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { auth } from "@modelcontextprotocol/client";

import { describe, expect, it } from "vitest";

import {
  MokunOAuthProvider,
  OAuthAuthorizationIncompleteError,
  clearPersistedMcpOAuth,
  mcpOAuthStoragePath,
  type McpOAuthOptions
} from "./oauth-provider.js";
import { createMemorySecretStore } from "../utils/os-secret-store.js";
import { makeTempDir } from "@mokun/core/test-support";

async function tempDir(): Promise<string> {
  return makeTempDir("mokun-oauth-");
}

/** A loopback port that was free a moment ago (tests pin the callback to it). */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

describe("MokunOAuthProvider auth modes", () => {
  it("defaults to the interactive dynamic-registration flow", async () => {
    const provider = new MokunOAuthProvider("srv", await tempDir());
    expect(provider.isInteractive).toBe(true);

    const metadata = provider.clientMetadata;
    expect(metadata.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(metadata.token_endpoint_auth_method).toBe("none");
    expect(metadata.application_type).toBe("native");
    // Bound port first, then the portless loopback form of RFC 8252 §7.3.
    expect(metadata.redirect_uris).toEqual([
      "http://127.0.0.1:0/callback",
      "http://127.0.0.1/callback"
    ]);

    // No static client: registration is delegated to DCR (no cached info yet).
    expect(await provider.clientInformation()).toBeUndefined();
    // Public client: default PKCE auth is preserved (no override).
    expect(provider.addClientAuthentication).toBeUndefined();
    // authorization_code uses default token params.
    expect(provider.prepareTokenRequest()).toBeUndefined();
  });

  it("uses a pre-registered static confidential client", async () => {
    const provider = new MokunOAuthProvider("srv", await tempDir(), undefined, {
      clientId: "abc",
      clientSecret: "shh"
    });

    expect(provider.isInteractive).toBe(true);
    expect(provider.clientMetadata.token_endpoint_auth_method).toBe("client_secret_post");
    expect(await provider.clientInformation()).toEqual({
      client_id: "abc",
      client_secret: "shh"
    });

    // The secret is injected into token requests instead of the SDK default.
    expect(typeof provider.addClientAuthentication).toBe("function");
    const params = new URLSearchParams();
    provider.addClientAuthentication?.(new Headers(), params);
    expect(params.get("client_id")).toBe("abc");
    expect(params.get("client_secret")).toBe("shh");
  });

  it("supports the headless client_credentials grant", async () => {
    const provider = new MokunOAuthProvider("srv", await tempDir(), "read:jira", {
      grantType: "client_credentials",
      clientId: "svc",
      clientSecret: "key"
    });

    expect(provider.isInteractive).toBe(false);
    // No user agent to redirect for a machine identity.
    expect(provider.redirectUrl).toBeUndefined();

    const metadata = provider.clientMetadata;
    expect(metadata.grant_types).toEqual(["client_credentials"]);
    expect(metadata.redirect_uris).toEqual([]);
    expect(metadata.application_type).toBeUndefined();

    const tokenParams = provider.prepareTokenRequest();
    expect(tokenParams?.get("grant_type")).toBe("client_credentials");
    expect(tokenParams?.get("scope")).toBe("read:jira");
  });

  it("keeps a public static client (id only) using PKCE auth", async () => {
    const provider = new MokunOAuthProvider("srv", await tempDir(), undefined, {
      clientId: "public-only"
    });
    expect(provider.clientMetadata.token_endpoint_auth_method).toBe("none");
    // No secret → do not override the SDK's default token auth.
    expect(provider.addClientAuthentication).toBeUndefined();
    expect(await provider.clientInformation()).toEqual({ client_id: "public-only" });
  });
});

describe("token file names", () => {
  it("keeps file-safe ids as they are and tells apart ids that sanitize alike", async () => {
    const dir = await tempDir();
    expect(mcpOAuthStoragePath("linear_prod", dir)).toBe(path.join(dir, "linear_prod.json"));
    const spaced = mcpOAuthStoragePath("a b", dir);
    const dotted = mcpOAuthStoragePath("a.b", dir);
    expect(spaced).not.toBe(dotted);

    await new MokunOAuthProvider("a b", dir).saveTokens({
      access_token: "one",
      token_type: "Bearer"
    });
    await new MokunOAuthProvider("a.b", dir).saveTokens({
      access_token: "two",
      token_type: "Bearer"
    });
    expect((await new MokunOAuthProvider("a b", dir).tokens())?.access_token).toBe("one");
    expect((await new MokunOAuthProvider("a.b", dir).tokens())?.access_token).toBe("two");
  });

  it("carries a token file saved under the pre-hash name over to the new one", async () => {
    const dir = await tempDir();
    await writeFile(
      path.join(dir, "jira_cloud.json"),
      JSON.stringify({
        tokens: { access_token: "kept", token_type: "Bearer" },
        discoveryState: { authorizationServerUrl: "https://mcp.jira.example" }
      }),
      "utf8"
    );
    const url = "https://mcp.jira.example/mcp";

    const provider = new MokunOAuthProvider(
      "jira.cloud",
      dir,
      undefined,
      undefined,
      null,
      undefined,
      undefined,
      url
    );

    expect((await provider.tokens())?.access_token).toBe("kept");
    expect(existsSync(path.join(dir, "jira_cloud.json"))).toBe(false);
    expect(existsSync(mcpOAuthStoragePath("jira.cloud", dir, url))).toBe(true);
  });

  it("clearing a server also removes a pre-hash file, so a re-add asks for consent", async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, "jira_cloud.json"), JSON.stringify({ tokens: {} }), "utf8");
    expect(await clearPersistedMcpOAuth("jira.cloud", dir)).toBe(true);
    expect(existsSync(path.join(dir, "jira_cloud.json"))).toBe(false);
  });
});

describe("clearPersistedMcpOAuth", () => {
  it("deletes the token file for a server and is a no-op when absent", async () => {
    const dir = await tempDir();
    const provider = new MokunOAuthProvider("linear/prod", dir);
    await provider.saveTokens({
      access_token: "tok",
      token_type: "Bearer"
    });

    const storagePath = mcpOAuthStoragePath("linear/prod", dir);
    expect(existsSync(storagePath)).toBe(true);
    expect(await clearPersistedMcpOAuth("linear/prod", dir)).toBe(true);
    expect(existsSync(storagePath)).toBe(false);
    expect(await clearPersistedMcpOAuth("linear/prod", dir)).toBe(false);
  });

  it("uses the same path as MokunOAuthProvider so a later connect re-prompts", async () => {
    const dir = await tempDir();
    const provider = new MokunOAuthProvider("jira.cloud", dir);
    await provider.saveTokens({ access_token: "keep", token_type: "Bearer" });

    expect(path.basename(mcpOAuthStoragePath("jira.cloud", dir))).toMatch(
      /^jira_cloud-[0-9a-f]{8}\.json$/
    );
    await clearPersistedMcpOAuth("jira.cloud", dir);

    const fresh = new MokunOAuthProvider("jira.cloud", dir);
    expect(await fresh.tokens()).toBeUndefined();
  });
});

describe("MokunOAuthProvider issuer stamp and discovery", () => {
  it("round-trips the issuer stamp and rejects a mismatched ctx.issuer", async () => {
    const dir = await tempDir();
    const provider = new MokunOAuthProvider("linear", dir);
    await provider.saveTokens({
      access_token: "tok",
      token_type: "Bearer",
      issuer: "https://auth.example.com"
    });

    expect(await provider.tokens()).toEqual({
      access_token: "tok",
      token_type: "Bearer",
      issuer: "https://auth.example.com"
    });
    expect(await provider.tokens({ issuer: "https://auth.example.com" })).toMatchObject({
      access_token: "tok"
    });
    expect(await provider.tokens({ issuer: "https://evil.example.com" })).toBeUndefined();
  });

  it("still returns unstamped legacy tokens so existing reconnects survive", async () => {
    const dir = await tempDir();
    const provider = new MokunOAuthProvider("legacy", dir);
    await provider.saveTokens({ access_token: "old", token_type: "Bearer" });
    expect(await provider.tokens({ issuer: "https://auth.example.com" })).toEqual({
      access_token: "old",
      token_type: "Bearer"
    });
  });

  it("persists discovery state across provider instances", async () => {
    const dir = await tempDir();
    const provider = new MokunOAuthProvider("jira", dir);
    await provider.saveDiscoveryState({
      authorizationServerUrl: "https://auth.example.com",
      resourceMetadataUrl: "https://mcp.example.com/.well-known/oauth-protected-resource"
    });
    const fresh = new MokunOAuthProvider("jira", dir);
    const state = await fresh.discoveryState();
    expect(state).toEqual({
      authorizationServerUrl: "https://auth.example.com",
      resourceMetadataUrl: "https://mcp.example.com/.well-known/oauth-protected-resource"
    });
  });
});

describe("client registration priority (pre-registered → CIMD → DCR)", () => {
  const MCP = "https://mcp.example.com/mcp";
  const CIMD = "https://mokun.example.org/oauth/client.json";

  function asFetch(calls: string[]): (url: string | URL, init?: RequestInit) => Promise<Response> {
    const json = (body: unknown): Response =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    return async (url, init) => {
      const href = String(url);
      calls.push(`${init?.method ?? "GET"} ${href}`);
      if (href.startsWith("https://mcp.example.com/.well-known/oauth-protected-resource")) {
        return json({ resource: MCP, authorization_servers: ["https://auth.example.com"] });
      }
      if (href === "https://auth.example.com/.well-known/oauth-authorization-server") {
        return json({
          issuer: "https://auth.example.com",
          authorization_endpoint: "https://auth.example.com/authorize",
          token_endpoint: "https://auth.example.com/token",
          registration_endpoint: "https://auth.example.com/register",
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          client_id_metadata_document_supported: true
        });
      }
      if (href === "https://auth.example.com/register") {
        return json({ client_id: "dcr-client", redirect_uris: ["http://127.0.0.1:0/callback"] });
      }
      return new Response("not found", { status: 404 });
    };
  }

  async function authorize(options?: McpOAuthOptions): Promise<{
    calls: string[];
    clientId: string | undefined;
    authorizeUrl: URL | undefined;
  }> {
    const provider = new MokunOAuthProvider("prio", await tempDir(), undefined, options);
    let authorizeUrl: URL | undefined;
    provider.redirectToAuthorization = async (url: URL) => {
      authorizeUrl = url;
    };
    const calls: string[] = [];
    expect(await auth(provider, { serverUrl: MCP, fetchFn: asFetch(calls) })).toBe("REDIRECT");
    return { calls, clientId: (await provider.clientInformation())?.client_id, authorizeUrl };
  }

  it("uses a configured client metadata document when the AS supports CIMD", async () => {
    const { calls, clientId, authorizeUrl } = await authorize({ clientMetadataUrl: CIMD });
    expect(clientId).toBe(CIMD);
    expect(authorizeUrl?.searchParams.get("client_id")).toBe(CIMD);
    expect(calls.some((call) => call.endsWith("/register"))).toBe(false);
  });

  it("prefers a pre-registered client over CIMD and DCR", async () => {
    const { calls, clientId } = await authorize({ clientId: "static", clientMetadataUrl: CIMD });
    expect(clientId).toBe("static");
    expect(calls.some((call) => call.endsWith("/register"))).toBe(false);
  });

  it("falls back to dynamic registration without a CIMD URL", async () => {
    const { calls, clientId } = await authorize();
    expect(clientId).toBe("dcr-client");
    expect(calls).toContain("POST https://auth.example.com/register");
  });

  it("rejects a non-https client metadata URL instead of silently using DCR", async () => {
    await expect(
      async () =>
        new MokunOAuthProvider("bad", await tempDir(), undefined, {
          clientMetadataUrl: "http://mokun.example.org/client.json"
        })
    ).rejects.toThrow(/HTTPS/);
  });
});

describe("MokunOAuthProvider with a secure store", () => {
  it("seals tokens on disk and reads them back through the store", async () => {
    const dir = await tempDir();
    const store = createMemorySecretStore();
    const provider = new MokunOAuthProvider("sealed", dir, undefined, undefined, store);
    await provider.saveTokens({ access_token: "secret-at", token_type: "Bearer" });
    const raw = await readFile(mcpOAuthStoragePath("sealed", dir), "utf8");
    expect(raw).not.toContain("secret-at");
    const fresh = new MokunOAuthProvider("sealed", dir, undefined, undefined, store);
    expect(await fresh.tokens()).toEqual({ access_token: "secret-at", token_type: "Bearer" });
  });

  it("round-trips the registered loopback redirect beside the sealed secrets", async () => {
    const dir = await tempDir();
    const store = createMemorySecretStore();
    const port = await freePort();
    const provider = new MokunOAuthProvider(
      "stamped",
      dir,
      undefined,
      { callbackPort: port },
      store
    );
    await provider.ensureCallbackServer();
    await provider.saveClientInformation({ client_id: "c-1" });
    const raw = await readFile(mcpOAuthStoragePath("stamped", dir), "utf8");
    expect(raw).toContain(`http://127.0.0.1:${port}/callback`);
    provider.closeCallbackServer();

    // The same pin re-binds, so the fresh instance sees a matching stamp.
    const fresh = new MokunOAuthProvider("stamped", dir, undefined, { callbackPort: port }, store);
    await fresh.ensureCallbackServer();
    expect(await fresh.clientInformation()).toEqual({ client_id: "c-1" });
    fresh.closeCallbackServer();
  });
});

describe("stale loopback registration self-heal", () => {
  const MCP = "https://mcp.example.com/mcp";
  const AUTH = "https://auth.example.com";

  type TokenBehavior = "fail" | "succeed";

  function healFetch(calls: string[], token: TokenBehavior) {
    const json = (body: unknown, status = 200): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" }
      });
    return async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const href = String(url);
      calls.push(`${init?.method ?? "GET"} ${href}`);
      if (href.startsWith("https://mcp.example.com/.well-known/oauth-protected-resource")) {
        return json({ resource: MCP, authorization_servers: [AUTH] });
      }
      if (href === `${AUTH}/.well-known/oauth-authorization-server`) {
        return json({
          issuer: AUTH,
          authorization_endpoint: `${AUTH}/authorize`,
          token_endpoint: `${AUTH}/token`,
          registration_endpoint: `${AUTH}/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"]
        });
      }
      if (href === `${AUTH}/register`) {
        const metadata = init?.body
          ? (JSON.parse(String(init.body)) as Record<string, unknown>)
          : {};
        return json(
          { redirect_uris: ["http://127.0.0.1/callback"], ...metadata, client_id: "dcr-client" },
          201
        );
      }
      if (href === `${AUTH}/token`) {
        const form = new URLSearchParams(String(init?.body ?? ""));
        if (form.get("grant_type") === "refresh_token") {
          return token === "succeed"
            ? json({
                access_token: "refreshed",
                token_type: "Bearer",
                expires_in: 3600,
                refresh_token: "r-1"
              })
            : json({ error: "invalid_grant" }, 400);
        }
        return json({ error: "invalid_grant" }, 400);
      }
      return new Response("not found", { status: 404 });
    };
  }

  async function seedState(storageDir: string, state: Record<string, unknown>): Promise<void> {
    await writeFile(mcpOAuthStoragePath("drift", storageDir), JSON.stringify(state), "utf8");
  }

  async function runAuth(
    storageDir: string,
    token: TokenBehavior,
    seed?: (provider: MokunOAuthProvider) => Promise<void>
  ): Promise<{
    calls: string[];
    authorizeUrl: URL | undefined;
    provider: MokunOAuthProvider;
    result: string;
  }> {
    const provider = new MokunOAuthProvider("drift", storageDir);
    await provider.ensureCallbackServer();
    if (seed) await seed(provider);
    let authorizeUrl: URL | undefined;
    provider.redirectToAuthorization = async (url: URL) => {
      authorizeUrl = url;
    };
    const calls: string[] = [];
    const result = await auth(provider, { serverUrl: MCP, fetchFn: healFetch(calls, token) });
    return { calls, authorizeUrl, provider, result };
  }

  const staleStamp = "http://127.0.0.1:1/callback";

  it("re-registers a client stamped with an earlier port before the browser opens", async () => {
    const dir = await tempDir();
    await seedState(dir, {
      clientInformation: { client_id: "old-client" },
      registeredRedirectUri: staleStamp
    });

    const { calls, authorizeUrl, provider, result } = await runAuth(dir, "fail");
    expect(result).toBe("REDIRECT");
    expect(calls).toContain(`POST ${AUTH}/register`);
    expect(authorizeUrl?.searchParams.get("client_id")).toBe("dcr-client");
    expect(authorizeUrl?.searchParams.get("redirect_uri")).toBe(provider.redirectUrl);
    expect(await provider.clientInformation()).toMatchObject({ client_id: "dcr-client" });
    provider.closeCallbackServer();
  });

  it("re-registers a legacy file that has no redirect stamp at all", async () => {
    const dir = await tempDir();
    await seedState(dir, { clientInformation: { client_id: "old-client" } });

    const { calls, authorizeUrl, provider, result } = await runAuth(dir, "fail");
    expect(result).toBe("REDIRECT");
    expect(calls).toContain(`POST ${AUTH}/register`);
    expect(authorizeUrl?.searchParams.get("client_id")).toBe("dcr-client");
    provider.closeCallbackServer();
  });

  it("keeps the cached registration when it matches the port bound now", async () => {
    const dir = await tempDir();
    const { calls, authorizeUrl, provider, result } = await runAuth(dir, "fail", async (bound) =>
      seedState(dir, {
        clientInformation: { client_id: "seeded-client" },
        registeredRedirectUri: bound.redirectUrl
      })
    );
    expect(result).toBe("REDIRECT");
    expect(calls.some((call) => call.endsWith("/register"))).toBe(false);
    expect(authorizeUrl?.searchParams.get("client_id")).toBe("seeded-client");
    provider.closeCallbackServer();
  });

  it("keeps the cached client while its refresh token is still usable", async () => {
    const dir = await tempDir();
    await seedState(dir, {
      clientInformation: { client_id: "old-client" },
      tokens: { access_token: "stale", token_type: "Bearer", refresh_token: "r-1" },
      registeredRedirectUri: staleStamp
    });

    // Refresh succeeds → no authorize leg, so the stale port never matters.
    const ok = await runAuth(dir, "succeed");
    expect(ok.result).toBe("AUTHORIZED");
    expect(ok.calls.some((call) => call.endsWith("/register"))).toBe(false);
    expect(ok.authorizeUrl).toBeUndefined();
    ok.provider.closeCallbackServer();

    // Refresh dies → the SDK drops the tokens and re-enters auth(); only then
    // is the stale registration replaced, before the browser opens.
    const failed = await runAuth(dir, "fail");
    expect(failed.result).toBe("REDIRECT");
    expect(failed.calls).toContain(`POST ${AUTH}/token`);
    expect(failed.calls).toContain(`POST ${AUTH}/register`);
    expect(failed.authorizeUrl?.searchParams.get("client_id")).toBe("dcr-client");
    failed.provider.closeCallbackServer();
  });

  it("never re-registers a CIMD client (its redirect URIs live in the document)", async () => {
    const dir = await tempDir();
    await seedState(dir, {
      clientInformation: { client_id: "https://mokun.example.org/oauth/client.json" },
      registeredRedirectUri: staleStamp
    });

    const provider = new MokunOAuthProvider("drift", dir, undefined, {
      clientMetadataUrl: "https://mokun.example.org/oauth/client.json"
    });
    await provider.ensureCallbackServer();
    let authorizeUrl: URL | undefined;
    provider.redirectToAuthorization = async (url: URL) => {
      authorizeUrl = url;
    };
    const calls: string[] = [];
    expect(await auth(provider, { serverUrl: MCP, fetchFn: healFetch(calls, "fail") })).toBe(
      "REDIRECT"
    );
    expect(calls.some((call) => call.endsWith("/register"))).toBe(false);
    expect(authorizeUrl?.searchParams.get("client_id")).toBe(
      "https://mokun.example.org/oauth/client.json"
    );
    provider.closeCallbackServer();
  });
});

describe("oauth.callbackPort", () => {
  it("binds the configured loopback port so the registration keeps matching", async () => {
    const port = await freePort();
    const provider = new MokunOAuthProvider("pin", await tempDir(), undefined, {
      callbackPort: port
    });
    await provider.ensureCallbackServer();
    expect(provider.redirectUrl).toBe(`http://127.0.0.1:${port}/callback`);
    provider.closeCallbackServer();
  });

  it("falls back to an ephemeral port when the pinned one is busy", async () => {
    const port = await freePort();
    const busy = createServer();
    await new Promise<void>((resolve) => busy.listen(port, "127.0.0.1", resolve));
    try {
      const notices: unknown[] = [];
      const provider = new MokunOAuthProvider(
        "pin-busy",
        await tempDir(),
        undefined,
        { callbackPort: port },
        undefined,
        undefined,
        (notice) => notices.push(notice)
      );
      await provider.ensureCallbackServer();
      // The user hears which port to free; the sign-in itself carries on.
      expect(notices).toEqual([{ kind: "callback_port_busy", port }]);
      expect(provider.redirectUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
      expect(provider.redirectUrl).not.toBe(`http://127.0.0.1:${port}/callback`);
      provider.closeCallbackServer();
    } finally {
      await new Promise((resolve) => busy.close(resolve));
    }
  });

  it("ignores an out-of-range callbackPort instead of failing the bind", async () => {
    const provider = new MokunOAuthProvider("pin-invalid", await tempDir(), undefined, {
      callbackPort: 80
    });
    await provider.ensureCallbackServer();
    expect(provider.redirectUrl).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*\/callback$/);
    provider.closeCallbackServer();
  });
});

describe("loopback callback authenticity", () => {
  async function started(): Promise<{
    provider: MokunOAuthProvider;
    opened: string[];
    hit: (query: string) => Promise<number>;
  }> {
    const opened: string[] = [];
    const provider = new MokunOAuthProvider(
      "callback",
      await tempDir(),
      undefined,
      undefined,
      undefined,
      (url) => void opened.push(url)
    );
    await provider.ensureCallbackServer();
    const base = provider.redirectUrl!;
    const hit = async (query: string) => (await fetch(`${base}?${query}`)).status;
    return { provider, opened, hit };
  }

  /** Mirrors the SDK: ask for the state, then hand the browser the authorization URL. */
  async function beginAttempt(provider: MokunOAuthProvider): Promise<string> {
    const state = provider.state();
    await provider.redirectToAuthorization(
      new URL(`https://auth.example.test/authorize?state=${state}`)
    );
    return state;
  }

  async function settled(promise: Promise<unknown>): Promise<string> {
    const marker = Symbol("pending");
    const outcome = await Promise.race([
      promise.then(
        () => "resolved",
        () => "rejected"
      ),
      new Promise((resolve) => setTimeout(() => resolve(marker), 50))
    ]);
    return outcome === marker ? "pending" : (outcome as string);
  }

  it("ignores a forged error callback without the pending state", async () => {
    const { provider, hit } = await started();
    const state = await beginAttempt(provider);
    const wait = provider.waitForAuthorizationCallback();
    wait.catch(() => {});
    expect(await hit("error=access_denied")).toBe(400);
    expect(await hit("error=access_denied&state=wrong")).toBe(400);
    expect(await hit("code=stolen")).toBe(400);
    expect(await settled(wait)).toBe("pending");
    expect(await hit(`code=real&state=${state}`)).toBe(200);
    expect((await wait).get("code")).toBe("real");
    provider.closeCallbackServer();
  });

  it("ignores callbacks before any state was issued", async () => {
    const { provider, hit } = await started();
    const wait = provider.waitForAuthorizationCallback();
    wait.catch(() => {});
    expect(await hit("error=x&state=")).toBe(400);
    expect(await hit("code=c")).toBe(400);
    expect(await settled(wait)).toBe("pending");
    provider.closeCallbackServer();
    expect(await settled(wait)).toBe("rejected");
  });

  it("rejects the attempt on a provider error that carries the matching state", async () => {
    const { provider, hit } = await started();
    const state = await beginAttempt(provider);
    const wait = provider.waitForAuthorizationCallback();
    wait.catch(() => {});
    expect(await hit(`error=access_denied&state=${state}`)).toBe(400);
    expect(await settled(wait)).toBe("rejected");
    await expect(wait).rejects.toBeInstanceOf(OAuthAuthorizationIncompleteError);
    provider.closeCallbackServer();
  });

  it("never renders the error parameters on the callback page", async () => {
    const { provider } = await started();
    await beginAttempt(provider);
    const response = await fetch(
      `${provider.redirectUrl}?error=%3Cb%3Eboom%3C/b%3E&error_description=leaky`
    );
    const body = await response.text();
    expect(body).not.toContain("boom");
    expect(body).not.toContain("leaky");
    provider.closeCallbackServer();
  });

  it("rotates the state per attempt and accepts a state only once", async () => {
    const { provider, hit } = await started();
    const first = await beginAttempt(provider);
    const wait = provider.waitForAuthorizationCallback();
    wait.catch(() => {});
    expect(await hit(`code=one&state=${first}`)).toBe(200);
    await wait;
    expect(await hit(`code=again&state=${first}`)).toBe(400);

    const second = await beginAttempt(provider);
    expect(second).not.toBe(first);
    expect(await hit(`code=late&state=${first}`)).toBe(400);
    expect(await hit(`code=two&state=${second}`)).toBe(200);
    provider.closeCallbackServer();
  });

  it("forgets the state when the callback server closes", async () => {
    const { provider } = await started();
    const state = await beginAttempt(provider);
    provider.closeCallbackServer();
    await provider.ensureCallbackServer();
    const base = provider.redirectUrl!;
    expect((await fetch(`${base}?code=c&state=${state}`)).status).toBe(400);
    provider.closeCallbackServer();
  });
});

describe("authorization URL opener", () => {
  async function opener(): Promise<{ provider: MokunOAuthProvider; opened: string[] }> {
    const opened: string[] = [];
    const provider = new MokunOAuthProvider(
      "opener",
      await tempDir(),
      undefined,
      undefined,
      undefined,
      (url) => void opened.push(url)
    );
    return { provider, opened };
  }

  it.each(["https://auth.example.test/authorize?client_id=a&state=b"])("opens %s", async (url) => {
    const { provider, opened } = await opener();
    await provider.redirectToAuthorization(new URL(url));
    expect(opened).toEqual([new URL(url).toString()]);
    expect(provider.takeRedirect()).toBe(true);
  });

  it("opens loopback http only for a loopback MCP server", async () => {
    const opened: string[] = [];
    const provider = new MokunOAuthProvider(
      "own-host",
      await tempDir(),
      undefined,
      undefined,
      undefined,
      (url) => void opened.push(url),
      undefined,
      "http://127.0.0.1:7000/mcp"
    );
    await provider.redirectToAuthorization(new URL("http://127.0.0.1:7001/authorize"));
    // The loopback spellings name one machine.
    await provider.redirectToAuthorization(new URL("http://localhost:7001/authorize"));
    expect(opened).toHaveLength(2);
    await expect(
      provider.redirectToAuthorization(new URL("http://192.168.1.1/admin"))
    ).rejects.toThrow(/Refusing to open authorization URL/);
    expect(opened).toHaveLength(2);
  });

  it("refuses loopback http when the MCP server is remote", async () => {
    const provider = new MokunOAuthProvider(
      "remote",
      await tempDir(),
      undefined,
      undefined,
      undefined,
      () => undefined,
      undefined,
      "https://mcp.example.test/mcp"
    );
    await expect(
      provider.redirectToAuthorization(new URL("http://127.0.0.1:8123/authorize"))
    ).rejects.toThrow(/Refusing to open authorization URL/);
  });

  it.each([
    "file:///Applications/Calculator.app",
    "myapp://authorize?x=1",
    "http://auth.example.test/authorize",
    "http://127.0.0.1.example.test/authorize",
    "ftp://auth.example.test/authorize"
  ])("refuses %s and leaves no pending redirect", async (url) => {
    const { provider, opened } = await opener();
    await expect(provider.redirectToAuthorization(new URL(url))).rejects.toThrow(
      /Refusing to open authorization URL/
    );
    expect(opened).toEqual([]);
    expect(provider.takeRedirect()).toBe(false);
  });
});
