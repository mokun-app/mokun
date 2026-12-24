import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { McpServerManager } from "./mcp-server-manager.js";

const contract = JSON.parse(
  fs.readFileSync(
    new URL("../../../../contracts/mcp-points-elsewhere.json", import.meta.url),
    "utf8"
  )
) as {
  cases: Array<{
    name: string;
    stored: Record<string, unknown>;
    edited: Record<string, unknown>;
    elsewhere: boolean;
  }>;
};

describe("saving an edit that points elsewhere", () => {
  it.each(contract.cases)(
    "keeps the stored env variables only for the same target: $name",
    ({ stored, edited, elsewhere }) => {
      const dir = makeTempDirSync("mcp-elsewhere-");
      const orchard = {
        name: "orchard",
        enabled: true,
        timeoutMs: 1000,
        env: { ORCHARD_REGION: "north" },
        ...stored
      };
      fs.writeFileSync(
        path.join(dir, "mcp.json"),
        JSON.stringify({ schemaVersion: "1.0.0", servers: [orchard] })
      );
      const json = JSON.stringify({ mcpServers: { orchard: edited } });
      const saved = new McpServerManager(dir, dir).updateServer("orchard", json, "global").server;
      expect(saved.env === undefined).toBe(elsewhere);
    }
  );
});
