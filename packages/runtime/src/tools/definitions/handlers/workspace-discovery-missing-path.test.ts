import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleWorkspaceDiscoveryTool } from "./workspace-discovery-tool-handlers.js";

function workspaceWithUploads(): string {
  const root = makeTempDirSync("mokun-ws-ls-missing-");
  fs.mkdirSync(path.join(root, "uploads-2024"), { recursive: true });
  fs.writeFileSync(path.join(root, "uploads-2024", "report.txt"), "quarterly numbers");
  fs.writeFileSync(path.join(root, "notes.txt"), "plain file");
  return root;
}

describe("workspace_ls on a path that does not exist", () => {
  it("says the folder does not exist for a plain listing", async () => {
    const root = workspaceWithUploads();
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { path: "uploads" },
      {
        workspaceRoot: root
      }
    );
    expect(out).toContain("does not exist: uploads");
  });

  it("answers listing arguments the same way and never leaks the absolute path", async () => {
    const root = workspaceWithUploads();
    for (const listingArgs of [{ sort: "name" }, { details: true }]) {
      const out = await handleWorkspaceDiscoveryTool(
        "workspace_ls",
        { path: "uploads", ...listingArgs },
        { workspaceRoot: root }
      );
      expect(out).toContain("does not exist: uploads");
      expect(out).not.toMatch(/ENOENT|scandir/);
      expect(out).not.toContain(root);
    }
  });

  it("treats a path below a file as missing, not as a raw ENOTDIR", async () => {
    const root = workspaceWithUploads();
    for (const listingArgs of [{}, { sort: "name" }]) {
      const out = await handleWorkspaceDiscoveryTool(
        "workspace_ls",
        { path: "notes.txt/sub", ...listingArgs },
        { workspaceRoot: root }
      );
      expect(out).toContain("does not exist: notes.txt/sub");
      expect(out).not.toMatch(/ENOTDIR/);
      expect(out).not.toContain(root);
    }
  });

  it("still lists an existing folder with listing arguments", async () => {
    const root = workspaceWithUploads();
    const out = await handleWorkspaceDiscoveryTool(
      "workspace_ls",
      { path: "uploads-2024", sort: "name" },
      { workspaceRoot: root }
    );
    expect(out).toContain("report.txt");
  });
});
