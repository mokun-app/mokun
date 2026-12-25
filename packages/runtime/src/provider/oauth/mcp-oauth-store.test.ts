import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  MCP_OAUTH_KEY_ACCOUNT,
  clearPersistedMcpOAuth,
  mcpOAuthStoragePath,
  readMcpOAuthState,
  writeMcpOAuthState,
  type PersistedOAuthState
} from "./mcp-oauth-store.js";
import { createLocalKeySecretStore } from "../../utils/os-secret-local.js";
import { createMemorySecretStore, type OsSecretStore } from "../../utils/os-secret-store.js";

const STATE: PersistedOAuthState = {
  tokens: { access_token: "at-secret", token_type: "Bearer", refresh_token: "rt-secret" },
  clientInformation: { client_id: "dcr-client", client_secret: "dcr-secret" },
  discoveryState: { authorizationServerUrl: "https://auth.example.com" }
};

async function storagePath(): Promise<string> {
  return mcpOAuthStoragePath("srv", await makeTempDir("mokun-mcp-oauth-store-"));
}

describe("mcp-oauth-store", () => {
  it("keeps secrets out of the file without a store and writes secret-free metadata", async () => {
    const file = await storagePath();
    await writeMcpOAuthState(file, STATE, null);
    await expect(readFile(file, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    const metadata: PersistedOAuthState = {
      discoveryState: { authorizationServerUrl: "https://auth.example.com" }
    };
    await writeMcpOAuthState(file, metadata, null);
    expect(await readMcpOAuthState(file, null)).toEqual(metadata);
  });

  it("seals under the local-key backend and reads the secrets back", async () => {
    const dir = await makeTempDir("mokun-mcp-oauth-local-");
    const file = mcpOAuthStoragePath("srv", dir);
    const store = createLocalKeySecretStore(dir, { machineId: "machine-a", uid: 1000 });
    await writeMcpOAuthState(file, STATE, store);
    expect(await readFile(file, "utf8")).not.toContain("at-secret");
    expect(await readMcpOAuthState(file, store)).toEqual(STATE);
    const elsewhere = createLocalKeySecretStore(dir, { machineId: "machine-b", uid: 1000 });
    expect((await readMcpOAuthState(file, elsewhere)).secretsLocked).toBe(true);
  });

  it("seals secrets under a store key and keeps discovery metadata readable", async () => {
    const file = await storagePath();
    const store = createMemorySecretStore();
    await writeMcpOAuthState(file, STATE, store);
    const raw = await readFile(file, "utf8");
    expect(raw).not.toContain("at-secret");
    expect(raw).not.toContain("dcr-secret");
    expect(raw).toContain("auth.example.com");
    expect(await store.get(MCP_OAUTH_KEY_ACCOUNT)).toMatch(/^[0-9a-f]{64}$/);
    expect(await readMcpOAuthState(file, store)).toEqual(STATE);
  });

  it("migrates a plaintext file on load and is idempotent", async () => {
    const file = await storagePath();
    await writeFile(file, JSON.stringify(STATE), { mode: 0o600 });
    const store = createMemorySecretStore();
    expect(await readMcpOAuthState(file, store)).toEqual(STATE);
    const sealed = await readFile(file, "utf8");
    expect(sealed).not.toContain("rt-secret");
    expect(await readMcpOAuthState(file, store)).toEqual(STATE);
    expect(await readFile(file, "utf8")).toBe(sealed);
  });

  it("never loses a token when the store fails mid-migration (crash between steps)", async () => {
    const file = await storagePath();
    await writeFile(file, JSON.stringify(STATE), { mode: 0o600 });
    // Key write "lands" but read-back fails: the crash window before scrubbing.
    const failing: OsSecretStore = {
      kind: "memory",
      get: async () => undefined,
      set: async () => {},
      add: async () => true
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readMcpOAuthState(file, failing)).toEqual(STATE);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(STATE);
    // No orphaned tmp files either.
    expect((await readdir(path.dirname(file))).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    // A healthy store on the next load finishes the migration.
    const healthy = createMemorySecretStore();
    expect(await readMcpOAuthState(file, healthy)).toEqual(STATE);
    expect(await readFile(file, "utf8")).not.toContain("at-secret");
    warn.mockRestore();
  });

  it("adopts the key another runtime created first (create-only + read-back)", async () => {
    const file = await storagePath();
    const winner = "a".repeat(64);
    const store = createMemorySecretStore();
    const racing: OsSecretStore = {
      kind: "memory",
      get: (account) => store.get(account),
      set: (account, value) => store.set(account, value),
      add: async (account) => store.add(account, winner)
    };
    await writeMcpOAuthState(file, STATE, racing);
    expect(await store.get(MCP_OAUTH_KEY_ACCOUNT)).toBe(winner);
    expect(
      await readMcpOAuthState(file, createMemorySecretStore({ [MCP_OAUTH_KEY_ACCOUNT]: winner }))
    ).toEqual(STATE);
  });

  it("returns only discovery metadata when the key is gone", async () => {
    const file = await storagePath();
    await writeMcpOAuthState(file, STATE, createMemorySecretStore());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readMcpOAuthState(file, createMemorySecretStore())).toEqual({
      discoveryState: STATE.discoveryState,
      secretsLocked: true
    });
    warn.mockRestore();
  });

  it("clear removes the sealed file", async () => {
    const dir = await makeTempDir("mokun-mcp-oauth-clear-");
    await writeMcpOAuthState(mcpOAuthStoragePath("srv", dir), STATE, createMemorySecretStore());
    expect(await clearPersistedMcpOAuth("srv", dir)).toBe(true);
    expect(await clearPersistedMcpOAuth("srv", dir)).toBe(false);
  });
});
