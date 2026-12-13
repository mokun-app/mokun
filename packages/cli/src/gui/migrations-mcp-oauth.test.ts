import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { mcpOAuthStoragePath } from "@mokun/runtime";

import { MCP_OAUTH_RENAME_MIGRATION_ID, runMcpOAuthRenameSweep } from "./migrations-mcp-oauth.js";
import { readMigrationJournal } from "./migrations-journal.js";
import { mcpOAuthStorageDir } from "./mcp-runtime.js";

const URL_A = "https://mcp.trusted.example/mcp";
const URL_B = "https://mcp.other.example/mcp";

function setup(servers: Array<{ name: string; url: string }>) {
  const configDir = makeTempDirSync("mokun-mcp-oauth-rename-");
  const storageDir = mcpOAuthStorageDir(configDir);
  mkdirSync(storageDir, { recursive: true });
  writeFileSync(
    path.join(configDir, "mcp.json"),
    JSON.stringify({
      servers: servers.map((s) => ({ ...s, transport: "streamable-http", enabled: true }))
    })
  );
  return { configDir, storageDir };
}

/** A name-keyed file as the old layout wrote it; the discovery record names the endpoint's origin. */
function writeNameKeyed(storageDir: string, name: string, url: string): string {
  const file = path.join(storageDir, `${name}.json`);
  writeFileSync(
    file,
    JSON.stringify({
      discoveryState: { authorizationServerUrl: new URL(url).origin },
      tokens: { access_token: "at-invented", token_type: "Bearer" }
    })
  );
  return file;
}

const snapshot = (dir: string): Record<string, string> =>
  Object.fromEntries(readdirSync(dir).map((n) => [n, readFileSync(path.join(dir, n), "utf8")]));

describe("mcp-oauth-rename-v1", () => {
  it("renames the matching name-keyed file without changing its bytes, keeps the old name as pre-image", () => {
    const { configDir, storageDir } = setup([{ name: "notes", url: URL_A }]);
    const legacy = writeNameKeyed(storageDir, "notes", URL_A);
    const bytes = readFileSync(legacy, "utf8");
    runMcpOAuthRenameSweep({ configDir });

    const renamed = mcpOAuthStoragePath("notes", storageDir, URL_A);
    expect(existsSync(legacy)).toBe(false);
    expect(readFileSync(renamed, "utf8")).toBe(bytes);
    const preImage = path.join(configDir, "migration-backups", MCP_OAUTH_RENAME_MIGRATION_ID);
    expect(JSON.parse(readFileSync(path.join(preImage, "renames.json"), "utf8"))).toEqual([
      { from: ["notes.json"], to: path.basename(renamed) }
    ]);
    expect(readMigrationJournal(configDir).completed).toContain(MCP_OAUTH_RENAME_MIGRATION_ID);
  });

  it("leaves files without a matching server, with another endpoint, and sealed documents it does not read", () => {
    const { configDir, storageDir } = setup([
      { name: "notes", url: URL_A },
      { name: "other", url: URL_B }
    ]);
    writeNameKeyed(storageDir, "unlisted", URL_A);
    writeNameKeyed(storageDir, "other", URL_A); // issued for a different endpoint than the config's
    const before = snapshot(storageDir);
    runMcpOAuthRenameSweep({ configDir });

    expect(snapshot(storageDir)).toEqual(before);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toContain(MCP_OAUTH_RENAME_MIGRATION_ID);
    expect(journal.skipped?.[MCP_OAUTH_RENAME_MIGRATION_ID]).toEqual(["other.json"]);
  });

  it("renames a sealed document by name alone", () => {
    const { configDir, storageDir } = setup([{ name: "notes", url: URL_A }]);
    const sealed = JSON.stringify({
      version: 2,
      discoveryState: { authorizationServerUrl: new URL(URL_A).origin },
      sealed: { v: 1, iv: "x", tag: "y", data: "z" }
    });
    writeFileSync(path.join(storageDir, "notes.json"), sealed);
    runMcpOAuthRenameSweep({ configDir });
    expect(readFileSync(mcpOAuthStoragePath("notes", storageDir, URL_A), "utf8")).toBe(sealed);
  });

  it("runs twice without a change and skips once completed", () => {
    const { configDir, storageDir } = setup([{ name: "notes", url: URL_A }]);
    writeNameKeyed(storageDir, "notes", URL_A);
    runMcpOAuthRenameSweep({ configDir });
    const after = snapshot(storageDir);
    writeNameKeyed(storageDir, "notes", URL_A);
    runMcpOAuthRenameSweep({ configDir });
    expect(existsSync(path.join(storageDir, "notes.json"))).toBe(true);
    expect({ ...snapshot(storageDir), "notes.json": undefined }).toEqual({
      ...after,
      "notes.json": undefined
    });
  });

  it("keeps the plan and every file when it stops after planning, then converges", () => {
    const { configDir, storageDir } = setup([{ name: "notes", url: URL_A }]);
    const legacy = writeNameKeyed(storageDir, "notes", URL_A);
    runMcpOAuthRenameSweep({
      configDir,
      beforeApply: () => {
        throw new Error("simulated crash");
      }
    });
    expect(existsSync(legacy)).toBe(true);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).not.toContain(MCP_OAUTH_RENAME_MIGRATION_ID);
    expect(journal.pending[MCP_OAUTH_RENAME_MIGRATION_ID]?.items).toEqual([
      path.basename(mcpOAuthStoragePath("notes", storageDir, URL_A))
    ]);

    runMcpOAuthRenameSweep({ configDir });
    expect(existsSync(legacy)).toBe(false);
    expect(readMigrationJournal(configDir).pending).toEqual({});
  });

  it("completes when there is no config and no OAuth directory", () => {
    const configDir = makeTempDirSync("mokun-mcp-oauth-rename-");
    runMcpOAuthRenameSweep({ configDir });
    expect(readMigrationJournal(configDir).completed).toContain(MCP_OAUTH_RENAME_MIGRATION_ID);
  });
});

describe("mcp-oauth-rename-v1 with an unreadable config", () => {
  it("renames nothing and completes", () => {
    const { configDir, storageDir } = setup([]);
    writeFileSync(path.join(configDir, "mcp.json"), "{ not json");
    const legacy = writeNameKeyed(storageDir, "notes", URL_A);
    runMcpOAuthRenameSweep({ configDir });
    expect(existsSync(legacy)).toBe(true);
    expect(readMigrationJournal(configDir).completed).toContain(MCP_OAUTH_RENAME_MIGRATION_ID);
  });
});
