import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSkillCache } from "./lazy-loader.js";
import { SkillService } from "./service.js";
import { DEFAULT_SKILL_SETTINGS } from "./types.js";
import { APP_HELP_SKILL_ID } from "../app-help/app-help-skill.js";

function writeSkill(dir: string, id: string): void {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(
    path.join(dir, id, "SKILL.md"),
    `---\nname: ${id}\ndescription: Skill ${id} for the tests.\n---\nBody of ${id}.\n`
  );
}

/** A whole-second mtime that can be put back exactly. */
const STAMP = new Date("2030-01-01T00:00:00Z");

/** Write a skill body under the same mtime, so only a dropped cache shows a change. */
function writeStamped(dir: string, id: string, body: string): void {
  const file = path.join(dir, id, "SKILL.md");
  writeFileSync(file, `---\nname: ${id}\ndescription: Skill ${id} for the tests.\n---\n${body}\n`);
  utimesSync(file, STAMP, STAMP);
}

function catalogIds(service: SkillService): string[] {
  return service
    .listCatalogEntries()
    .map((entry) => entry.id)
    .filter((id) => id !== APP_HELP_SKILL_ID);
}

describe("skills per project root", () => {
  const originalHome = process.env.HOME;
  let owner: SkillService;
  let rootA: string;
  let rootB: string;
  let processRoot: string;

  beforeEach(() => {
    const home = makeTempDirSync("mokun-skill-projects-home-");
    process.env.HOME = home;
    writeSkill(path.join(home, ".agents", "skills"), "shared-notes");
    processRoot = makeTempDirSync("mokun-skill-projects-process-");
    rootA = makeTempDirSync("mokun-skill-projects-a-");
    rootB = makeTempDirSync("mokun-skill-projects-b-");
    writeSkill(path.join(rootA, ".mokun", "skills"), "only-in-a");
    clearSkillCache();
    owner = new SkillService({ ...DEFAULT_SKILL_SETTINGS }, processRoot).discover();
    owner.setSurfaceMode("chat");
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("offers a project's own skills to its chats and to no other project", () => {
    const chatA = owner.forSession().bindProject(rootA);
    const chatB = owner.forSession().bindProject(rootB);

    expect(catalogIds(chatA)).toEqual(["only-in-a", "shared-notes"]);
    expect(catalogIds(chatB)).toEqual(["shared-notes"]);
    expect(catalogIds(owner)).toEqual(["shared-notes"]);
  });

  it("turns the whole skill system off for one project only", () => {
    const chatA = owner.forSession().bindProject(rootA);
    const chatB = owner.forSession().bindProject(rootB);

    owner.forProject(rootA).setEnabled(false);

    expect(catalogIds(chatA)).toEqual([]);
    expect(catalogIds(chatB)).toEqual(["shared-notes"]);
  });

  it("discovers a project's folders again for its admin view only", () => {
    owner.forSession().bindProject(rootA);
    owner.forSession().bindProject(rootB);
    writeSkill(path.join(rootB, ".mokun", "skills"), "added-later");

    clearSkillCache();
    owner.forProject(rootB).discover();

    expect(catalogIds(owner.forProject(rootB))).toEqual(["added-later", "shared-notes"]);
    expect(catalogIds(owner.forProject(rootA))).toEqual(["only-in-a", "shared-notes"]);
  });

  it("forgets a project once its last chat is gone, never the process root", () => {
    const chatA = owner.forSession().bindProject(rootA);
    expect(owner.knownRoots()).toEqual([path.resolve(processRoot), path.resolve(rootA)]);

    chatA.release();

    expect(owner.knownRoots()).toEqual([path.resolve(processRoot)]);
  });

  it("drops a skill switched off between turns at the next prompt", () => {
    const chat = owner.forSession().bindProject(rootA);
    chat.loadSkill("only-in-a");
    chat.prepareForPrompt();
    expect(chat.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["only-in-a"]);

    chat.setDisabledSkills(["only-in-a"]);
    chat.prepareForPrompt();

    expect(chat.getActiveSkillSnapshots()).toEqual([]);
  });

  it("gives no injection text once the project's skills are off", () => {
    const chat = owner.forSession().bindProject(rootA);
    chat.loadSkill("only-in-a");
    expect(chat.getInjectionText()).toContain("Body of only-in-a.");

    chat.setEnabled(false);
    // A switched-off skill is not even read, so a vanished file cannot fail the call.
    rmSync(path.join(rootA, ".mokun", "skills", "only-in-a", "SKILL.md"));
    clearSkillCache();

    expect(chat.getInjectionText()).toBe("");
  });

  it("clears the rendered bodies of every conversation", () => {
    const skillsDir = path.join(rootA, ".mokun", "skills");
    writeStamped(skillsDir, "only-in-a", "Body of only-in-a.");
    const chatA = owner.forSession().bindProject(rootA);
    const chatB = owner.forSession().bindProject(rootA);
    expect(chatB.renderBody("only-in-a")?.text).toContain("Body of only-in-a.");
    writeStamped(skillsDir, "only-in-a", "Glaze twice.");
    expect(chatB.renderBody("only-in-a")?.text).toContain("Body of only-in-a.");

    chatA.clearCache();

    expect(chatB.renderBody("only-in-a")?.text).toContain("Glaze twice.");
  });

  it("lets go of a project whose admin view was used once its chat is gone", () => {
    const chatA = owner.forSession().bindProject(rootA);
    owner.forProject(rootA).discover();

    chatA.release();

    expect(owner.knownRoots()).toEqual([path.resolve(processRoot)]);
  });
});
