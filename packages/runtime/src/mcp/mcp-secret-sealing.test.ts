import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { McpSecretVault } from "./mcp-secret-vault.js";

import { readProjectMcpTrust, trustProjectMcpServer } from "./project-trust.js";

import { sealStoredMcpSecrets } from "./mcp-secret-migration.js";
import { sealServerJsonForWrite, writeSealedServerJson } from "./mcp-secret-sealing.js";
import { McpServerManager } from "./mcp-server-manager.js";

function fakeVault(persistence: "sealed" | "memory" = "sealed") {
  const values: Record<string, string> = {};
  const vault: McpSecretVault = {
    get: async (ids) =>
      Object.fromEntries(ids.filter((id) => id in values).map((id) => [id, values[id]!])),
    putMany: async (incoming) => void Object.assign(values, incoming),
    delete: async (ids) => void ids.forEach((id) => delete values[id]),
    persistence: () => persistence,
    storeKind: () => null
  };
  return { vault, values };
}

function setup() {
  const root = makeTempDirSync("mokun-mcp-seal-");
  const configDir = path.join(root, "config");
  const workspaceRoot = path.join(root, "workspace");
  const { vault, values } = fakeVault();
  const manager = new McpServerManager(configDir, workspaceRoot, vault);
  return { root, configDir, workspaceRoot, vault, values, manager };
}

const github = (token: string) =>
  JSON.stringify({
    mcpServers: { github: { command: "npx", env: { GITHUB_TOKEN: token, MODE: "x" } } }
  });

const ref = (text: string | undefined) => /^\$\{secret:[\w.-]+\}$/.test(text ?? "");
const stored = (file: string) => fs.readFileSync(file, "utf8");

describe("sealServerJsonForWrite", () => {
  it("replaces credential env values and header tokens by references", async () => {
    const { vault, values } = fakeVault();
    const out = JSON.parse(
      await sealServerJsonForWrite(
        JSON.stringify({ name: "api", url: "https://example.com/mcp", bearerToken: "tok-123" }),
        { vault }
      )
    ) as { headers: { Authorization: string }; bearerToken?: string };
    expect(out.bearerToken).toBeUndefined();
    expect(ref(out.headers.Authorization)).toBe(true);
    expect(Object.values(values)).toEqual(["Bearer tok-123"]);
  });

  it("seals a pasted install command through the normalizer", async () => {
    const { vault, values } = fakeVault();
    const out = await sealServerJsonForWrite(
      "claude mcp add --transport http docs https://example.com/mcp --header 'Authorization: Bearer abc123'",
      { vault }
    );
    expect(out).not.toContain("abc123");
    expect(Object.values(values).join()).toContain("abc123");
  });

  it("returns the text as is without a credential", async () => {
    const plain = JSON.stringify({ name: "n", command: "node", env: { MODE: "x" } });
    expect(await sealServerJsonForWrite(plain, { vault: fakeVault().vault })).toBe(plain);
  });

  it("seals into a memory-only vault too, the values live for the session", async () => {
    const memory = fakeVault("memory");
    const out = await sealServerJsonForWrite(github("ghp_abcdefghijklmnopqrstuvwxyz0123456789"), {
      vault: memory.vault
    });
    expect(out).not.toContain("ghp_abc");
    expect(Object.values(memory.values)).toEqual(["ghp_abcdefghijklmnopqrstuvwxyz0123456789"]);
  });

  it("seals the sensitive values of a bundle, args included", async () => {
    const { vault, values } = fakeVault();
    const out = await sealServerJsonForWrite(
      JSON.stringify({ mcpServers: { tide: { command: "node", args: ["--key=hunter2value"] } } }),
      { vault, sensitiveValues: ["hunter2value"] }
    );
    expect(out).not.toContain("hunter2value");
    expect(Object.values(values)).toEqual(["hunter2value"]);
  });
});

describe("McpServerManager secrets", () => {
  it("keeps references on edit, re-seals a new value and drops the old id", async () => {
    const { configDir, workspaceRoot, manager, vault, values } = setup();
    manager.addProjectServer(
      await sealServerJsonForWrite(github("ghp_first_value_1234567890"), { vault })
    );
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    const [first] = manager.storedServers("project");
    expect(ref(first!.env!.GITHUB_TOKEN)).toBe(true);
    expect(stored(file)).not.toContain("ghp_first");
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe("600");
    const oldId = Object.keys(values)[0]!;

    const same = JSON.stringify({ name: "github", command: "npx", env: first!.env });
    manager.updateServer("github", await sealServerJsonForWrite(same, { vault }));
    await new Promise((resolve) => setImmediate(resolve));
    expect(Object.keys(values)).toEqual([oldId]);

    const changed = JSON.stringify({
      name: "github",
      command: "npx",
      env: { GITHUB_TOKEN: "ghp_second_value_1234567890" }
    });
    manager.updateServer("github", await sealServerJsonForWrite(changed, { vault }));
    await new Promise((resolve) => setImmediate(resolve));
    expect(Object.keys(values)).not.toContain(oldId);
    expect(Object.values(values)).toEqual(["ghp_second_value_1234567890"]);
    expect(configDir).toBeTruthy();
  });

  it("keeps the reference text when a credential is entered again for a ref'd key", async () => {
    const { workspaceRoot, manager, vault, values } = setup();
    manager.addProjectServer(
      await sealServerJsonForWrite(github("ghp_first_value_1234567890"), { vault })
    );
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    const before = stored(file);
    const existing = manager.storedServers("project")[0];
    const changed = JSON.stringify({
      name: "github",
      command: "npx",
      env: { GITHUB_TOKEN: "ghp_mine_1234567890abcd", MODE: "x" }
    });
    manager.updateServer("github", await sealServerJsonForWrite(changed, { vault, existing }));
    await new Promise((resolve) => setImmediate(resolve));
    expect(stored(file)).toBe(before);
    expect(Object.values(values)).toEqual(["ghp_mine_1234567890abcd"]);
  });

  it("deletes the ids of a removed server and writes global files owner-only", async () => {
    const { configDir, manager, vault, values } = setup();
    manager.addGlobalServer(
      await sealServerJsonForWrite(github("ghp_removed_value_1234567890"), { vault })
    );
    const file = path.join(configDir, "mcp.json");
    fs.chmodSync(file, 0o644);
    manager.toggleServer("github", false);
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe("600");
    expect(Object.keys(values)).toHaveLength(1);
    manager.removeServer("github");
    await new Promise((resolve) => setImmediate(resolve));
    expect(values).toEqual({});
  });
});

describe("writeSealedServerJson", () => {
  it("leaves the vault as it was when the write throws", async () => {
    const { vault, values } = fakeVault();
    values.old = "ghp_earlier_value_1234567890";
    const existing = { env: { GITHUB_TOKEN: "${secret:old}" } };
    const failing = (): never => {
      throw new Error("MCP server not found: github");
    };

    await expect(
      writeSealedServerJson(github("ghp_new_value_1234567890ab"), { vault, existing }, failing)
    ).rejects.toThrow("not found");
    await expect(
      writeSealedServerJson(github("ghp_other_1234567890abcd"), { vault }, failing)
    ).rejects.toThrow("not found");
    expect(values).toEqual({ old: "ghp_earlier_value_1234567890" });
  });

  it("hands the sealed text to the write and keeps the values on success", async () => {
    const { vault, values } = fakeVault();
    const written = await writeSealedServerJson(
      github("ghp_kept_1234567890abcdef"),
      { vault },
      (text) => text
    );
    expect(written).not.toContain("ghp_kept");
    expect(Object.values(values)).toEqual(["ghp_kept_1234567890abcdef"]);
  });
});

describe("sealStoredMcpSecrets", () => {
  const plaintext = {
    schemaVersion: "1.0.0",
    servers: [
      {
        name: "github",
        transport: "stdio",
        enabled: true,
        timeoutMs: 1000,
        command: "npx",
        env: { GITHUB_TOKEN: "ghp_plain_value_1234567890", MODE: "x" }
      }
    ]
  };

  it("moves plaintext into the vault once and leaves foreign repo files alone", async () => {
    const { workspaceRoot, manager, vault, values } = setup();
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(plaintext));
    const foreign = path.join(workspaceRoot, ".mcp.json");
    const foreignText = JSON.stringify({
      mcpServers: { f: { command: "x", env: { API_KEY: "ghp_foreign_1234567890abcd" } } }
    });
    fs.writeFileSync(foreign, foreignText);

    await sealStoredMcpSecrets(manager, "project", vault);
    const after = stored(file);
    expect(after).not.toContain("ghp_plain");
    expect(JSON.parse(after).servers[0].env.MODE).toBe("x");
    expect(Object.values(values)).toEqual(["ghp_plain_value_1234567890"]);

    await sealStoredMcpSecrets(manager, "project", vault);
    expect(stored(file)).toBe(after);
    expect(Object.keys(values)).toHaveLength(1);
    expect(stored(foreign)).toBe(foreignText);
  });

  it("drops its own value when another runtime sealed the same entry first", async () => {
    const { configDir, workspaceRoot, manager, vault, values } = setup();
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(plaintext));
    const rival = new McpServerManager(configDir, workspaceRoot, vault);
    let raced = false;
    const racing: McpSecretVault = {
      ...vault,
      putMany: async (incoming) => {
        await vault.putMany(incoming);
        if (raced) return;
        raced = true;
        await sealStoredMcpSecrets(rival, "project", vault);
      }
    };

    await sealStoredMcpSecrets(manager, "project", racing);
    const landed = JSON.parse(stored(file)).servers[0].env.GITHUB_TOKEN as string;
    expect(ref(landed)).toBe(true);
    expect(Object.keys(values)).toEqual([landed.slice("${secret:".length, -1)]);
  });

  it("does nothing while the vault only holds memory", async () => {
    const { workspaceRoot, manager } = setup();
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(plaintext));
    const memory = fakeVault("memory");
    await sealStoredMcpSecrets(manager, "project", memory.vault);
    expect(stored(file)).toContain("ghp_plain");
    expect(memory.values).toEqual({});
  });

  it("seals only approved project servers and approves them again", async () => {
    const { configDir, workspaceRoot, manager, vault } = setup();
    const file = path.join(workspaceRoot, ".mokun", "mcp.json");
    const second = { ...plaintext.servers[0]!, name: "other" };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ ...plaintext, servers: [plaintext.servers[0], second] })
    );
    trustProjectMcpServer(configDir, workspaceRoot, {
      ...plaintext.servers[0]!,
      transport: "stdio"
    });

    await sealStoredMcpSecrets(manager, "project", vault, { configDir, workspaceRoot });

    const servers = JSON.parse(stored(file)).servers as Array<{
      name: string;
      env: Record<string, string>;
    }>;
    expect(ref(servers[0]!.env.GITHUB_TOKEN)).toBe(true);
    expect(servers[1]!.env.GITHUB_TOKEN).toBe("ghp_plain_value_1234567890");
    expect([...readProjectMcpTrust(configDir, workspaceRoot).trustedLaunches.keys()]).toEqual([
      "github"
    ]);
  });
});
