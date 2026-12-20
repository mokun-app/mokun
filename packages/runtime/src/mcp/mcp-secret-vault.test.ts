import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { createMemorySecretStore } from "../utils/os-secret-store.js";
import { createMcpSecretVault, MCP_SECRETS_FILE } from "./mcp-secret-vault.js";

describe("mcp-secret-vault", () => {
  it("seals values on disk and reads them back", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    const vault = createMcpSecretVault({ configDir, store: createMemorySecretStore() });
    await vault.putMany({ "a.key": "value-one", "b.key": "value-two" });
    const file = path.join(configDir, MCP_SECRETS_FILE);
    const raw = await readFile(file, "utf8");
    expect(raw).not.toContain("value-one");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await vault.get(["a.key", "missing"])).toEqual({ "a.key": "value-one" });
    expect(vault.persistence()).toBe("sealed");
  });

  it("applies writes to what another runtime stored meanwhile", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    const store = createMemorySecretStore();
    const first = createMcpSecretVault({ configDir, store });
    const second = createMcpSecretVault({ configDir, store });
    await first.putMany({ a: "1" });
    await second.putMany({ b: "2" });
    await Promise.all([first.putMany({ c: "3" }), first.delete(["a"])]);
    expect(await second.get(["a", "b", "c"])).toEqual({ b: "2", c: "3" });
  });

  it("removes the file when the last secret goes", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    const vault = createMcpSecretVault({ configDir, store: createMemorySecretStore() });
    await vault.putMany({ a: "1" });
    await vault.delete(["a"]);
    await expect(stat(path.join(configDir, MCP_SECRETS_FILE))).rejects.toThrow();
  });

  it("keeps values in memory only without a store", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    const vault = createMcpSecretVault({ configDir, store: null });
    await vault.putMany({ a: "1" });
    expect(await vault.get(["a"])).toEqual({ a: "1" });
    expect(vault.persistence()).toBe("memory");
    await expect(stat(path.join(configDir, MCP_SECRETS_FILE))).rejects.toThrow();
  });

  it("moves memory values into the store once one becomes available", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    let store: ReturnType<typeof createMemorySecretStore> | null = null;
    const vault = createMcpSecretVault({ configDir, store: () => store });
    await vault.putMany({ a: "1" });
    expect(vault.persistence()).toBe("memory");
    store = createMemorySecretStore();
    await vault.putMany({ b: "2" });
    expect(vault.persistence()).toBe("sealed");
    const reopened = createMcpSecretVault({ configDir, store });
    expect(await reopened.get(["a", "b"])).toEqual({ a: "1", b: "2" });
  });

  it("never overwrites a file it cannot open", async () => {
    const configDir = await makeTempDir("mokun-mcp-secrets-");
    await createMcpSecretVault({ configDir, store: createMemorySecretStore() }).putMany({ a: "1" });
    const other = createMcpSecretVault({ configDir, store: createMemorySecretStore() });
    expect(await other.get(["a"])).toEqual({});
    await expect(other.putMany({ b: "2" })).rejects.toThrow(/cannot open/);
  });
});
