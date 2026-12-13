import { existsSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  adoptLegacyMcpOAuthFile,
  canonicalMcpEndpoint,
  clearPersistedMcpOAuth,
  mcpOAuthStoragePath
} from "./mcp-oauth-store.js";
import { MokunOAuthProvider } from "./oauth-provider.js";

const TRUSTED = "https://mcp.trusted.example/mcp";
const OTHER = "https://mcp.other.example/mcp";
const TOKENS = { access_token: "at-trusted", token_type: "Bearer" };

const tempDir = () => makeTempDir("mokun-mcp-oauth-identity-");

function provider(name: string, dir: string, url: string): MokunOAuthProvider {
  return new MokunOAuthProvider(name, dir, undefined, undefined, null, undefined, undefined, url);
}

/** A file as every install had it before state was bound to an endpoint. */
async function writeNameKeyed(dir: string, name: string, state: object): Promise<string> {
  const file = mcpOAuthStoragePath(name, dir);
  await writeFile(file, JSON.stringify(state), { mode: 0o600 });
  return file;
}

describe("OAuth state belongs to name plus endpoint", () => {
  it("never shows a same-named server at another URL the stored tokens or client", async () => {
    const dir = await tempDir();
    const trusted = provider("linear", dir, TRUSTED);
    await trusted.saveTokens(TOKENS);
    await trusted.saveClientInformation({ client_id: "dcr-client" });

    const imposter = provider("linear", dir, OTHER);
    expect(await imposter.tokens()).toBeUndefined();
    expect(await imposter.clientInformation()).toBeUndefined();
    await imposter.saveTokens({ access_token: "at-other", token_type: "Bearer" });

    expect((await provider("linear", dir, TRUSTED).tokens())?.access_token).toBe("at-trusted");
  });

  it("shares state between the same identity, whatever the URL's spelling", async () => {
    const dir = await tempDir();
    await provider("linear", dir, TRUSTED).saveTokens(TOKENS);
    const again = provider("linear", dir, "HTTPS://MCP.TRUSTED.EXAMPLE:443/mcp/#frag");
    expect((await again.tokens())?.access_token).toBe("at-trusted");
  });

  it("canonicalizes host case, default port, fragment and trailing slash only", () => {
    expect(canonicalMcpEndpoint("HTTPS://Host.Example:443/a/b/#x")).toBe(
      "https://host.example/a/b"
    );
    expect(canonicalMcpEndpoint("https://host.example/")).toBe("https://host.example");
    expect(canonicalMcpEndpoint("https://host.example/a?t=1")).toBe("https://host.example/a?t=1");
    expect(canonicalMcpEndpoint("https://host.example/a")).not.toBe(
      canonicalMcpEndpoint("https://host.example/b")
    );
  });

  it("never lets an identity file collide with a name-keyed file", async () => {
    const dir = await tempDir();
    const identity = path.basename(mcpOAuthStoragePath("linear", dir, TRUSTED));
    expect(identity).toMatch(/^linear\.[0-9a-f]{16}\.json$/);
    expect(path.basename(mcpOAuthStoragePath("linear", dir))).toBe("linear.json");
  });
});

describe("adopting a name-keyed file from an existing install", () => {
  const discoveryFor = (resource: string) => ({
    authorizationServerUrl: "https://auth.trusted.example",
    resourceMetadata: { resource }
  });

  it("keeps the session when the file records this endpoint", async () => {
    const dir = await tempDir();
    await writeNameKeyed(dir, "linear", { tokens: TOKENS, discoveryState: discoveryFor(TRUSTED) });
    const adopted = provider("linear", dir, TRUSTED);
    expect((await adopted.tokens())?.access_token).toBe("at-trusted");
    expect(existsSync(mcpOAuthStoragePath("linear", dir))).toBe(false);
  });

  it("accepts a file whose authorization server sits on the endpoint's own origin", async () => {
    const dir = await tempDir();
    await writeNameKeyed(dir, "linear", {
      tokens: TOKENS,
      discoveryState: { authorizationServerUrl: "https://mcp.trusted.example" }
    });
    expect((await provider("linear", dir, TRUSTED).tokens())?.access_token).toBe("at-trusted");
  });

  it("does not hand a file recording another endpoint to a different URL", async () => {
    const dir = await tempDir();
    const file = await writeNameKeyed(dir, "linear", {
      tokens: TOKENS,
      discoveryState: discoveryFor(TRUSTED)
    });
    const imposter = provider("linear", dir, OTHER);
    expect(await imposter.tokens()).toBeUndefined();
    expect(existsSync(file)).toBe(true);
    expect((await provider("linear", dir, TRUSTED).tokens())?.access_token).toBe("at-trusted");
  });

  it("fails closed on a file that records no endpoint, leaving it untouched", async () => {
    const dir = await tempDir();
    const file = await writeNameKeyed(dir, "linear", {
      tokens: { ...TOKENS, issuer: "https://auth.trusted.example" }
    });
    expect(await provider("linear", dir, TRUSTED).tokens()).toBeUndefined();
    expect(existsSync(file)).toBe(true);
  });

  it("adopts the pre-hash sanitized file of an unsafe name only when it is provable", async () => {
    const dir = await tempDir();
    const legacy = path.join(dir, "jira_cloud.json");
    await writeFile(
      legacy,
      JSON.stringify({ tokens: TOKENS, discoveryState: discoveryFor(TRUSTED) })
    );
    adoptLegacyMcpOAuthFile("jira.cloud", dir, OTHER);
    expect(existsSync(legacy)).toBe(true);
    adoptLegacyMcpOAuthFile("jira.cloud", dir, TRUSTED);
    expect(existsSync(legacy)).toBe(false);
    expect((await provider("jira.cloud", dir, TRUSTED).tokens())?.access_token).toBe("at-trusted");
  });

  it("lets the first identity claim a file and leaves a sibling a clean slate", async () => {
    const dir = await tempDir();
    await writeNameKeyed(dir, "linear", { tokens: TOKENS, discoveryState: discoveryFor(TRUSTED) });
    expect((await provider("linear", dir, TRUSTED).tokens())?.access_token).toBe("at-trusted");
    expect(await provider("linear", dir, `${TRUSTED}/`).tokens()).toBeDefined();
    expect(await provider("linear", dir, OTHER).tokens()).toBeUndefined();
  });
});

describe("clearing persisted state", () => {
  it("clears only the named identity", async () => {
    const dir = await tempDir();
    await provider("linear", dir, TRUSTED).saveTokens(TOKENS);
    await provider("linear", dir, OTHER).saveTokens(TOKENS);
    expect(await clearPersistedMcpOAuth("linear", dir, OTHER)).toBe(true);
    expect(await provider("linear", dir, OTHER).tokens()).toBeUndefined();
    expect(await provider("linear", dir, TRUSTED).tokens()).toBeDefined();
  });

  it("removes an unadopted name-keyed file only when it belongs to the identity", async () => {
    const dir = await tempDir();
    const file = await writeNameKeyed(dir, "linear", {
      tokens: TOKENS,
      discoveryState: {
        authorizationServerUrl: "https://auth.trusted.example",
        resourceMetadata: { resource: TRUSTED }
      }
    });
    expect(await clearPersistedMcpOAuth("linear", dir, OTHER)).toBe(false);
    expect(existsSync(file)).toBe(true);
    expect(await clearPersistedMcpOAuth("linear", dir, TRUSTED)).toBe(true);
    expect(existsSync(file)).toBe(false);
    expect(await readdir(dir)).toEqual([]);
  });

  it("still clears every name-keyed file when no URL is given", async () => {
    const dir = await tempDir();
    const file = await writeNameKeyed(dir, "linear", { tokens: TOKENS });
    expect(await clearPersistedMcpOAuth("linear", dir)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });
});
