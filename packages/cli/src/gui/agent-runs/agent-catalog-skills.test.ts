// An agent's skills are looked up where its runs live: its own project, or the
// shared space for an app-wide agent.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { DEFAULT_SKILL_SETTINGS, SkillService, saveAgentDefinition } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { chatWorkspaceDir } from "../chat-project-index.js";
import { agentTrustSubject, loadProjectAgents, type AgentProject } from "./agent-catalog.js";

function writeSkill(root: string, id: string, body = `Body of ${id}.`): void {
  const dir = path.join(root, ".mokun", "skills", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: ${id}\ndescription: Skill ${id} for the tests.\n---\n${body}\n`
  );
}

describe("agent skills resolve against the agent's home project", () => {
  const originalHome = process.env.HOME;
  let configDir: string;
  let projectP: AgentProject;
  let projectQ: AgentProject;
  let ctx: Parameters<typeof loadProjectAgents>[0];

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-agent-skills-home-");
    configDir = makeTempDirSync("mokun-agent-skills-config-");
    const sharedRoot = chatWorkspaceDir(configDir);
    mkdirSync(sharedRoot, { recursive: true });
    projectP = { projectId: "p", root: makeTempDirSync("mokun-agent-skills-p-") };
    projectQ = { projectId: "q", root: makeTempDirSync("mokun-agent-skills-q-") };
    writeSkill(projectP.root, "only-in-p", "P instructions");
    writeSkill(projectQ.root, "only-in-p", "Q has its own copy");
    writeSkill(projectQ.root, "only-in-q");
    writeSkill(sharedRoot, "everywhere");
    const skillService = new SkillService({ ...DEFAULT_SKILL_SETTINGS }, sharedRoot);
    skillService.clearCache();
    skillService.discover();
    ctx = { configDir, isChatMode: true, skillService };
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    ctx.skillService?.clearCache();
  });

  function save(project: AgentProject, source: "project" | "user", skills: string[]) {
    saveAgentDefinition({ workspaceRoot: project.root, configDir }, source, {
      name: "helper",
      description: "Helps",
      prompt: "Help.",
      skills
    });
  }

  const problems = (project: AgentProject) =>
    loadProjectAgents(ctx, project).diagnostics.filter((d) => d.message.includes("not installed"));

  it("accepts a skill only the agent's own project has, and reports it missing elsewhere", () => {
    save(projectQ, "project", ["only-in-q"]);
    save(projectP, "project", ["only-in-q"]);

    expect(problems(projectQ)).toEqual([]);
    expect(problems(projectP)).toHaveLength(1);
    expect(problems(projectP)[0]?.message).toContain("only-in-q");
  });

  it("checks an app-wide agent against the shared space, whichever project lists it", () => {
    save(projectP, "user", ["everywhere", "only-in-p"]);

    for (const project of [projectP, projectQ]) {
      const found = problems(project);
      expect(found.map((d) => d.message)).toEqual([expect.stringContaining("only-in-p")]);
    }
  });

  it("hashes the skill content of the agent's home, not of another project", () => {
    save(projectP, "project", ["only-in-p"]);
    save(projectQ, "project", ["only-in-p"]);
    const pick = (project: AgentProject) =>
      loadProjectAgents(ctx, project).agents.find((entry) => entry.name === "helper")!;

    const hashOf = (project: AgentProject) =>
      JSON.stringify(agentTrustSubject(ctx, project, pick(project)).content);

    expect(hashOf(projectP)).not.toBe(hashOf(projectQ));
  });
});
