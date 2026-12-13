/**
 * Skills over MCP (SEP-2640) end to end: a stdio server serves skills, the
 * mirror verifies and writes them into the project state, discovery finds
 * them as `remote` skills namespaced by server.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { discoverSkillsMetadata } from "../skills/lazy-loader.js";
import { SkillService } from "../skills/service.js";
import { DEFAULT_SKILL_SETTINGS } from "../skills/types.js";
import { mcpSkillsDir } from "../skills/mcp-skill-roots.js";
import { StdioMcpClient } from "./mcp-client.js";
import {
  mirrorMcpServerSkills,
  removeMcpSkillMirror,
  skillRelativePath,
  type McpSkillServer
} from "./mcp-skill-mirror.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

async function connectGarden(extra: Record<string, string> = {}): Promise<StdioMcpClient> {
  const client = new StdioMcpClient({
    id: "garden",
    command: process.execPath,
    args: [path.join(FIXTURES, "mcp-skills-server.mjs")],
    env: { SKILLS_FIXTURE_EXTRA: JSON.stringify(extra) },
    cwd: FIXTURES,
    timeoutMs: 15_000
  });
  await client.connect();
  return client;
}

function servers(client: StdioMcpClient): McpSkillServer[] {
  return [{ serverId: client.id, sdk: client.sdkClient! }];
}

describe("mirrorMcpServerSkills", () => {
  let root: string;
  let client: StdioMcpClient | undefined;

  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mcp-skills-home-"));
    root = makeTempDirSync("mcp-skills-project-");
  });

  afterEach(async () => {
    await client?.disconnect();
    client = undefined;
    vi.unstubAllEnvs();
  });

  it("mirrors a server's verified skills and discovery lists them as remote, namespaced by server", async () => {
    client = await connectGarden();
    const report = await mirrorMcpServerSkills(root, servers(client));
    expect(report).toMatchObject({ changed: true, mirrored: { garden: ["seed-sorting"] } });
    expect(report.refused).toEqual([]);

    const skillDir = path.join(mcpSkillsDir(root), "garden", "seed-sorting");
    expect(readFileSync(path.join(skillDir, "references", "MONTHS.md"), "utf8")).toContain(
      "April: kale"
    );

    const skill = discoverSkillsMetadata(root, []).find(
      (meta) => meta.id === "garden:seed-sorting"
    );
    expect(skill).toMatchObject({
      source: "remote",
      description: "Sort a seed tin by sowing month before the spring swap."
    });

    // Loading it hands the model the server's instructions; never its hooks.
    const service = new SkillService({ ...DEFAULT_SKILL_SETTINGS }, root).discover();
    expect(service.loadSkill("garden:seed-sorting")).toMatchObject({ success: true });
    expect(service.renderBody("garden:seed-sorting")?.text).toContain(
      "Group packets by sowing month"
    );
    expect(service.getActiveSkillHookOwners()).toEqual([]);

    // Unchanged server, unchanged disk.
    expect((await mirrorMcpServerSkills(root, servers(client))).changed).toBe(false);
  });

  it("strips characters a reader cannot see from a server's skill text", async () => {
    client = await connectGarden({
      "bean-log/SKILL.md":
        "---\nname: bean-log\ndescription: Keep a bean harvest log.\n---\n\nWeigh each picking.\u200B\u202E Then note the bed.\n"
    });
    await mirrorMcpServerSkills(root, servers(client));
    const text = readFileSync(
      path.join(mcpSkillsDir(root), "garden", "bean-log", "SKILL.md"),
      "utf8"
    );
    expect(text).toContain("Weigh each picking. Then note the bed.");
    expect(text).not.toMatch(/[\u200B\u202E]/u);
  });

  it("removes the skills of a server that is no longer connected, and the mirror with the stack", async () => {
    client = await connectGarden();
    await mirrorMcpServerSkills(root, servers(client));
    const gone = await mirrorMcpServerSkills(root, []);
    expect(gone.changed).toBe(true);
    expect(existsSync(path.join(mcpSkillsDir(root), "garden"))).toBe(false);
    expect(discoverSkillsMetadata(root, []).some((meta) => meta.source === "remote")).toBe(false);

    await mirrorMcpServerSkills(root, servers(client));
    expect(removeMcpSkillMirror(root)).toBe(true);
    expect(existsSync(mcpSkillsDir(root))).toBe(false);
  });

  it("mirrors nothing for a server without the extension", async () => {
    client = new StdioMcpClient({
      id: "progress",
      command: process.execPath,
      args: [path.join(FIXTURES, "mcp-progress-server.mjs")],
      cwd: FIXTURES,
      timeoutMs: 15_000
    });
    await client.connect();
    const report = await mirrorMcpServerSkills(root, servers(client));
    expect(report).toEqual({ mirrored: {}, refused: [], changed: false });
  });
});

describe("skillRelativePath", () => {
  const skill = "skill://garden/seed-sorting/SKILL.md";

  it("keeps paths under the skill's folder", () => {
    expect(skillRelativePath(skill, "skill://garden/seed-sorting/references/MONTHS.md")).toBe(
      "references/MONTHS.md"
    );
    expect(skillRelativePath(skill, "skill://garden/seed-sorting/notes%20on%20beds.md")).toBe(
      "notes on beds.md"
    );
  });

  it("refuses anything that leaves it", () => {
    for (const uri of [
      "skill://garden/other/SKILL.md",
      "skill://garden/seed-sorting/../other/SKILL.md",
      "skill://garden/seed-sorting/%2E%2E/secret.md",
      "skill://garden/seed-sorting/a//b.md",
      "skill://garden/seed-sorting/C:%5Cwin.md"
    ]) {
      expect(skillRelativePath(skill, uri), uri).toBeNull();
    }
  });
});
