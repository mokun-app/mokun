import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { setupShareIpcDeps } from "./setup-share-wiring.js";

type Ctx = Parameters<typeof setupShareIpcDeps>[0];

function makeCtx() {
  const configDir = makeTempDirSync("mokun-setup-wiring-");
  mkdirSync(path.join(configDir, "commands"), { recursive: true });
  writeFileSync(path.join(configDir, "commands", "review.md"), "Review $ARGUMENTS\n");
  const ctx = {
    configDir,
    skillService: {
      discover: vi.fn(),
      listMeta: vi.fn(() => [
        { id: "mine", name: "mine", description: "d", source: "global", sourceDir: "/s/mine" },
        { id: "builtin", name: "b", description: "d", source: "builtin", sourceDir: "/s/b" },
        {
          id: "kit:lint",
          name: "lint",
          description: "d",
          source: "global",
          sourceDir: "/p/lint",
          pluginRoot: "/p"
        }
      ])
    },
    mcpStacks: { focusedRoot: () => "/projects/alpha" },
    mcpServerManager: {
      forWorkspace(this: unknown) {
        return this;
      },
      listServers: vi.fn(() => [
        {
          name: "github",
          transport: "stdio",
          enabled: true,
          timeoutMs: 1,
          command: "npx",
          scope: "global"
        },
        {
          name: "mokun-browser",
          transport: "stdio",
          enabled: true,
          timeoutMs: 1,
          bundled: true,
          surfaces: []
        }
      ]),
      addGlobalServer: vi.fn()
    }
  };
  return ctx;
}

describe("setupShareIpcDeps", () => {
  it("offers only the user's own skills and MCP servers for export", async () => {
    const ctx = makeCtx();
    const candidates = await setupShareIpcDeps(ctx as unknown as Ctx).setupShare!.listCandidates();
    expect(candidates.skills.map((skill) => skill.id)).toEqual(["mine"]);
    expect(candidates.mcpServers).toEqual([
      { name: "github", transport: "stdio", enabled: true, timeoutMs: 1, command: "npx" }
    ]);
    expect(candidates.commands.map((command) => command.name)).toEqual(["review"]);
  });
});
