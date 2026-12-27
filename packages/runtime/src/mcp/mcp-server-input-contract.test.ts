import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { McpServerManager } from "./mcp-server-manager.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const { cases } = JSON.parse(
  readFileSync(new URL("../../../../contracts/mcp-server-input.json", import.meta.url), "utf8")
) as { cases: { name: string; text: string; accepted: boolean }[] };

describe("contracts/mcp-server-input.json", () => {
  it.each(cases)("$name", ({ text, accepted }) => {
    const root = makeTempDirSync("mokun-mcp-input-");
    const manager = new McpServerManager(path.join(root, "config"), path.join(root, "workspace"));
    manager.addGlobalServer(JSON.stringify({ name: "seed", command: "seed-mcp" }));
    const edit = () => manager.updateServer("seed", text, "global");
    if (accepted) expect(edit).not.toThrow();
    else expect(edit).toThrow();
  });

  it("refuses to add text that lists no server", () => {
    const root = makeTempDirSync("mokun-mcp-input-");
    const manager = new McpServerManager(path.join(root, "config"), path.join(root, "workspace"));
    expect(() => manager.addGlobalServer('{"mcpServers":{}}')).toThrow("Unrecognised MCP server");
    expect(() => manager.addProjectServer('{"servers":[]}')).toThrow("Unrecognised MCP server");
  });
});
