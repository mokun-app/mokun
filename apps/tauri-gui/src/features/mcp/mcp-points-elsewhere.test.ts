/**
 * The edit sheet says what a save does with the stored env variables and headers, so its rule has to
 * be the server manager's: both run over the same edits.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { McpServerManager } from "../../../../../packages/cli/src/gui/mcp-server-manager.js";
import { editPointsElsewhere, readMcpServer } from "./mcp-model.js";

const REMOTE = { transport: "streamable-http", url: "https://example.com/mcp" };
const LOCAL = { transport: "stdio", command: "orchard-server" };

const CASES: Array<[string, Record<string, unknown>, Record<string, unknown>, boolean]> = [
  ["the same address", REMOTE, { ...REMOTE }, false],
  ["another address", REMOTE, { ...REMOTE, url: "https://example.org/mcp" }, true],
  ["http spelled short", REMOTE, { type: "http", url: REMOTE.url }, false],
  ["the same program with other arguments", LOCAL, { ...LOCAL, args: ["--quiet"] }, false],
  ["another program", LOCAL, { ...LOCAL, command: "ledger-server" }, true],
  ["an address instead of a program", LOCAL, { url: "https://example.com/mcp" }, true]
];

describe("an edit that points elsewhere", () => {
  it.each(CASES)("%s", (_name, stored, edited, elsewhere) => {
    const dir = makeTempDirSync("mcp-elsewhere-");
    fs.writeFileSync(
      path.join(dir, "mcp.json"),
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "orchard",
            enabled: true,
            timeoutMs: 1000,
            env: { ORCHARD_REGION: "north" },
            ...stored
          }
        ]
      })
    );
    const json = JSON.stringify({ mcpServers: { orchard: edited } });
    const row = readMcpServer({ name: "orchard", enabled: true, ...stored })!;
    expect(editPointsElsewhere(row, json)).toBe(elsewhere);
    const saved = new McpServerManager(dir, dir).updateServer("orchard", json, "global").server;
    expect(saved.env === undefined).toBe(elsewhere);
  });

  it("says nothing while the JSON names no server", () => {
    const row = readMcpServer({ name: "orchard", enabled: true, ...LOCAL })!;
    expect(editPointsElsewhere(row, "{")).toBeNull();
  });
});
