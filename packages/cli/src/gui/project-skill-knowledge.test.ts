// One chat runtime, several projects: skills and knowledge search follow the
// project of the chat, never the process root.
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { DEFAULT_SKILL_SETTINGS, SkillService, type KnowledgeIndex } from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { skillIpcDeps } from "./ipc-deps-skills.js";
import { knowledgeIndexOf } from "./scoped-knowledge-index.js";
import { applySkillFilter, bindScopeSkills } from "./skill-projects.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function writeSkill(dir: string, id: string): string {
  const skillDir = path.join(dir, id);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    `---\nname: ${id}\ndescription: The ${id} skill, for tests.\n---\nSteps of ${id}.\n`
  );
  return skillDir;
}

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  const chatWorkspace = path.join(ctx.configDir, "Chat Workspace");
  const projectA = path.join(ctx.configDir, "Chat Projects", "Projects", "alpha");
  const projectB = path.join(ctx.configDir, "Chat Projects", "Projects", "beta");
  for (const dir of [chatWorkspace, projectA, projectB]) fs.mkdirSync(dir, { recursive: true });
  ctx.isChatMode = true;
  ctx.workspaceRoot = chatWorkspace;
  ctx.settings = {
    ...ctx.settings,
    projectKnowledgeEnabled: false,
    allowedCommands: [...ctx.settings.allowedCommands, "cd"]
  };
  ctx.persistProjectSettingsOrThrow = vi.fn();
  ctx.mcpStacks = { ...ctx.mcpStacks, reload: vi.fn(async () => {}) } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.bumpSkillsVersion = vi.fn();
  writeSkill(path.join(process.env.HOME ?? "", ".agents", "skills"), "shared-notes");
  writeSkill(path.join(projectA, ".mokun", "skills"), "only-in-alpha");
  ctx.skillService = new SkillService({ ...DEFAULT_SKILL_SETTINGS }, chatWorkspace).discover();
  ctx.skillService.setSurfaceMode("chat");
  ctx.applySkillFilter = (root) => applySkillFilter(ctx, root);
  ctx.applySkillFilter();
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const settingsDeps = settingsIpcDeps(host, createSettingsUpdater(host));
  const chatIn = (root: string, workingFolder: string | null = null) => {
    const scope = {
      workspaceOverride: root,
      workingFolder,
      skillService: ctx.skillService.forSession()
    };
    bindScopeSkills(ctx, scope);
    return scope;
  };
  return { ctx, settingsDeps, chatIn, chatWorkspace, projectA, projectB };
}

/** The skills a user installed that a chat is offered; the app's own manual is always there. */
const offered = (scope: { skillService: SkillService }): string[] =>
  scope.skillService
    .listCatalogEntries()
    .map((entry) => entry.id)
    .filter((id) => id !== "mokun-help");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("skills per chat project", () => {
  it("offers a project's own skills to its chats only", () => {
    const { chatIn, projectA, projectB } = setup();
    expect(offered(chatIn(projectA))).toEqual(["only-in-alpha", "shared-notes"]);
    expect(offered(chatIn(projectB))).toEqual(["shared-notes"]);
  });

  it("lists every skill of a project without a per-skill switch", async () => {
    const { ctx, projectA, projectB } = setup();
    const deps = skillIpcDeps(ctx);

    const rowsA = await deps.listSkills(projectA);
    expect(rowsA.map((row) => row.id)).toEqual(["only-in-alpha", "shared-notes"]);
    expect(rowsA[0]).not.toHaveProperty("enabled");
    expect((await deps.listSkills(projectB)).map((row) => row.id)).toEqual(["shared-notes"]);
  });

  it("switches one skill off for one project and lists it as such", async () => {
    const { ctx, chatIn, projectA, projectB } = setup();
    const chatA = chatIn(projectA);
    const chatB = chatIn(projectB);
    const deps = skillIpcDeps(ctx);

    await deps.setSkillEnabled({ id: "shared-notes", enabled: false, workspaceRoot: projectA });

    expect(offered(chatA)).toEqual(["only-in-alpha"]);
    expect(offered(chatB)).toEqual(["shared-notes"]);
    expect(chatA.skillService.loadSkill("shared-notes")).toMatchObject({ success: false });
    expect(ctx.bumpSkillsVersion).toHaveBeenCalled();
    const rowsA = await deps.listSkills(projectA);
    expect(rowsA.map((row) => [row.id, row.scope, row.projectEnabled])).toEqual([
      ["only-in-alpha", "project", true],
      ["shared-notes", "global", false]
    ]);
    expect((await deps.listSkills(projectB))[0]).toMatchObject({ projectEnabled: true });
    expect((await deps.listSkills(projectA, "global"))[0]).not.toHaveProperty("projectEnabled");
    const stored = path.join(projectA, ".mokun", "settings.json");
    expect(JSON.parse(fs.readFileSync(stored, "utf8"))).toMatchObject({
      projectDisabledSkills: ["shared-notes"]
    });

    await deps.setSkillEnabled({ id: "shared-notes", enabled: true, workspaceRoot: projectA });
    expect(offered(chatA)).toEqual(["only-in-alpha", "shared-notes"]);
    expect(JSON.parse(fs.readFileSync(stored, "utf8"))).not.toHaveProperty("projectDisabledSkills");
  });

  it("refuses to switch off a skill the project does not have", async () => {
    const { ctx, projectB } = setup();
    expect(() =>
      skillIpcDeps(ctx).setSkillEnabled({ id: "ghost", enabled: false, workspaceRoot: projectB })
    ).toThrow("Skill not found");
  });

  it("applies a project-scoped settings save to that project's chats alone", async () => {
    const { ctx, settingsDeps, chatIn, projectA, projectB } = setup();
    const chatA = chatIn(projectA);
    const chatB = chatIn(projectB);

    await settingsDeps.updateSettings!(
      { ...settingsDeps.getSettings!({ workspaceRoot: projectA }), skillsEnabled: false },
      { workspaceRoot: projectA }
    );

    expect(offered(chatA)).toEqual([]);
    expect(offered(chatB)).toEqual(["shared-notes"]);
    expect(ctx.settings.skillsEnabled).not.toBe(false);
  });

  it("installs and deletes a project skill in the project the call names", async () => {
    const { ctx, chatIn, projectA, projectB } = setup();
    const chatB = chatIn(projectB);
    const deps = skillIpcDeps(ctx);
    const pkg = writeSkill(makeTempDirSync("mokun-skill-pkg-"), "checklist-runner");

    const installed = await deps.installSkill({
      path: pkg,
      scope: "project",
      workspaceRoot: projectB
    });

    expect(installed).toMatchObject({ success: true });
    expect(
      fs.existsSync(path.join(projectB, ".mokun", "skills", "checklist-runner", "SKILL.md"))
    ).toBe(true);
    expect(fs.existsSync(path.join(projectA, ".mokun", "skills", "checklist-runner"))).toBe(false);
    expect(
      fs.existsSync(path.join(ctx.workspaceRoot, ".mokun", "skills", "checklist-runner"))
    ).toBe(false);
    expect(offered(chatB)).toContain("checklist-runner");

    const deleted = await deps.deleteSkill("checklist-runner", projectB);

    expect(deleted).toMatchObject({ success: true });
    expect(fs.existsSync(path.join(projectB, ".mokun", "skills", "checklist-runner"))).toBe(false);
    expect(offered(chatB)).not.toContain("checklist-runner");
  });
});

function fakeIndex() {
  const search = vi.fn(async () => []);
  const configure = vi.fn();
  const close = vi.fn(async () => {});
  return {
    index: { search, configure, close } as unknown as KnowledgeIndex,
    search,
    configure,
    close
  };
}

describe("knowledge search per chat project", () => {
  async function knowledgeSetup() {
    const base = setup();
    const { ctx, projectA, projectB } = base;
    const fake = fakeIndex();
    ctx.projectKnowledgeIndex = fake.index;
    for (const root of [projectA, projectB]) await ctx.projects.ready(root);
    const folder = (name: string) => {
      const dir = path.join(ctx.configDir, name);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    };
    return { ...base, fake, folderA: folder("notes-alpha"), folderB: folder("notes-beta") };
  }

  const save = (
    deps: ReturnType<typeof setup>["settingsDeps"],
    root: string,
    patch: Record<string, unknown>
  ) =>
    deps.updateSettings!(
      { ...deps.getSettings!({ workspaceRoot: root }), ...patch },
      { workspaceRoot: root }
    );

  it("has no index for a chat of a project with knowledge search off, while another project keeps it", async () => {
    const { ctx, settingsDeps, fake, projectA, projectB, folderA, folderB } =
      await knowledgeSetup();
    await save(settingsDeps, projectB, { projectKnowledgeEnabled: true });

    const scopeA = { workspaceOverride: projectA, workingFolder: folderA };
    const scopeB = { workspaceOverride: projectB, workingFolder: folderB };
    expect(knowledgeIndexOf(ctx, scopeA)).toBeUndefined();
    await knowledgeIndexOf(ctx, scopeB)!.search("budget", 3);

    expect(fake.search).toHaveBeenCalledTimes(1);
    expect(fake.search.mock.calls[0]).toMatchObject([
      "budget",
      3,
      { pathPrefixes: [path.resolve(folderB)] }
    ]);
    // The process root's own switch is off, yet a project that wants it keeps the index open.
    expect(ctx.projectKnowledgeIndex).toBe(fake.index);
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("resolves the reranker from the searching project", async () => {
    const { ctx, settingsDeps, fake, projectA, projectB, folderA, folderB } =
      await knowledgeSetup();
    await save(settingsDeps, projectA, {
      projectKnowledgeEnabled: true,
      projectRerankerEnabled: true
    });
    await save(settingsDeps, projectB, {
      projectKnowledgeEnabled: true,
      projectRerankerEnabled: false
    });

    await knowledgeIndexOf(ctx, { workspaceOverride: projectA, workingFolder: folderA })!.search(
      "q",
      2
    );
    await knowledgeIndexOf(ctx, { workspaceOverride: projectB, workingFolder: folderB })!.search(
      "q",
      2
    );

    expect(fake.search.mock.calls.map((call) => (call as unknown[])[2])).toMatchObject([
      { reranker: { kind: "local" } },
      { reranker: null }
    ]);
    // The shared index is never configured with one project's reranker.
    for (const [config] of fake.configure.mock.calls) {
      expect(config).not.toHaveProperty("reranker");
    }
  });

  it("closes the shared index only once no project wants it", async () => {
    const { ctx, settingsDeps, fake, projectA, projectB } = await knowledgeSetup();
    await save(settingsDeps, projectA, { projectKnowledgeEnabled: true });
    await save(settingsDeps, projectB, { projectKnowledgeEnabled: true });

    await save(settingsDeps, projectA, { projectKnowledgeEnabled: false });
    expect(ctx.projectKnowledgeIndex).toBe(fake.index);
    expect(fake.close).not.toHaveBeenCalled();

    await save(settingsDeps, projectB, { projectKnowledgeEnabled: false });
    expect(ctx.projectKnowledgeIndex).toBeUndefined();
    expect(fake.close).toHaveBeenCalledTimes(1);
  });
});
