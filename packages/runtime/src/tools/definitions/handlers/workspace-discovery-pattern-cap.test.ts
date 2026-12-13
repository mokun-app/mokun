import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleWorkspaceDiscoveryTool } from "./workspace-discovery-tool-handlers.js";

function workspaceWithFiles(count: number): string {
  const root = makeTempDirSync("mokun-ws-ls-pattern-");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  for (let i = 0; i < count; i += 1) fs.writeFileSync(path.join(root, "src", `f${i}.ts`), "x");
  return root;
}

const fileLines = (out: string) => out.split("\n").filter((line) => line.endsWith(".ts"));

describe("workspace_ls with pattern: one knob, `limit`", () => {
  it("returns 120 matches by default and names `limit` in the cut note", async () => {
    const root = workspaceWithFiles(150);
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts" },
      { workspaceRoot: root }
    );
    expect(fileLines(out)).toHaveLength(120);
    expect(out).toContain(
      "[showing the first 120 of 150 files by name — raise limit (max 500), or page on in the same name order with offset=120]"
    );
    expect(out).not.toContain("max_matches");
  });

  it("a raised limit returns more matches and stays a plain list", async () => {
    const root = workspaceWithFiles(150);
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts", limit: 400 },
      { workspaceRoot: root }
    );
    expect(fileLines(out)).toHaveLength(150);
    expect(out).not.toContain("[showing");
    expect(out).not.toContain("nextOffset");
  });

  it("a lower limit caps the matches", async () => {
    const root = workspaceWithFiles(30);
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts", limit: 5 },
      { workspaceRoot: root }
    );
    expect(fileLines(out)).toHaveLength(5);
  });

  it("still accepts max_matches as an alias", async () => {
    const root = workspaceWithFiles(30);
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts", max_matches: 7 },
      { workspaceRoot: root }
    );
    expect(fileLines(out)).toHaveLength(7);
  });

  it("at the maximum names the paging call, and offset walks the same name order", async () => {
    const root = workspaceWithFiles(620);
    const first = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts", limit: 9999 },
      { workspaceRoot: root }
    );
    expect(fileLines(first)).toHaveLength(500);
    expect(first).toContain(
      "[showing the first 500 of 620 files by name — page on in the same name order with offset=500]"
    );
    expect(first).not.toContain("raise limit");
    const shown = fileLines(first);
    expect([...shown].sort((a, b) => a.localeCompare(b))).toEqual(shown);

    const page = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { pattern: "src/**/*.ts", offset: 500, limit: 200, details: false },
      { workspaceRoot: root }
    );
    const rest = page.match(/src\/f\d+\.ts/g) ?? [];
    expect(rest).toHaveLength(120);
    const all = [...shown, ...rest];
    expect(new Set(all).size).toBe(620);
    expect([...all].sort((a, b) => a.localeCompare(b))).toEqual(all);
  });
});
