/**
 * The edit sheet says what a save does with the stored env variables and headers, so its rule has to
 * be the server manager's: both run over the cases of `contracts/mcp-points-elsewhere.json`.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { editPointsElsewhere, readMcpServer } from "./mcp-model.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/mcp-points-elsewhere.json", import.meta.url),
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

describe("an edit that points elsewhere", () => {
  it.each(contract.cases)("$name", ({ stored, edited, elsewhere }) => {
    const row = readMcpServer({ name: "orchard", enabled: true, ...stored })!;
    const json = JSON.stringify({ mcpServers: { orchard: edited } });
    expect(editPointsElsewhere(row, json)).toBe(elsewhere);
  });

  it("says nothing while the JSON names no server", () => {
    const row = readMcpServer({ name: "orchard", enabled: true, ...contract.cases[0]!.stored })!;
    expect(editPointsElsewhere(row, "{")).toBeNull();
  });
});
