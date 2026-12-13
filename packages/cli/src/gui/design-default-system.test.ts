import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  CHAT_PROJECT_MANIFEST,
  designSystemLibraryDir,
  importDesignSystemToLibrary,
  saveGlobalProviderSettings,
  type AppSettings
} from "@mokun/runtime";

import { createChatProject, updateChatProject } from "./chat-project-admin.js";
import {
  SHARED_CHAT_PROJECT_ID,
  ensureChatProjectIndex,
  findChatProject
} from "./chat-project-index.js";
import { reapplyAppDefault } from "./design-folder-system.js";
import { createDesignFolder, moveDesignToFolder } from "./design-folders.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-default-system-");
  dirs.push(dir);
  return dir;
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A pack with three systems that differ in their `DESIGN.md`. */
function stagePack(): string {
  const dir = tempDir();
  write(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { deck: { skill: "design-deck" }, design_system: { skill: "design-system" } },
      templates: [],
      designSystems: [{ id: "minimal" }, { id: "editorial" }, { id: "quartz" }]
    })
  );
  for (const id of ["minimal", "editorial", "quartz"]) {
    write(path.join(dir, "design-systems", id, "DESIGN.md"), `# ${id}\n`);
  }
  return dir;
}

async function importFjord(configDir: string): Promise<string> {
  const source = tempDir();
  write(path.join(source, "DESIGN.md"), "# Fjord Brand\n\nInk `#2b2118`.\n");
  write(path.join(source, "tokens.css"), ":root { --ink: #2b2118; }");
  const imported = await importDesignSystemToLibrary(source, designSystemLibraryDir(configDir));
  if (!imported.ok) throw new Error(imported.error);
  return imported.system.id;
}

function setApp(configDir: string, settings: Partial<AppSettings>): void {
  saveGlobalProviderSettings(configDir, settings);
}

function designMd(root: string): string | null {
  const file = path.join(root, "DESIGN.md");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** What `hasChatProjectDesignSystem` reads: a project manifest and a non-empty `DESIGN.md` in the root. */
function readsAsChatProjectSystem(root: string): boolean {
  return existsSync(path.join(root, CHAT_PROJECT_MANIFEST)) && Boolean(designMd(root)?.trim());
}

const deck = { outputType: "deck" } as const;

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(): string {
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
  return tempDir();
}

describe("the app default design system", () => {
  it("is copied into a new design that names no system and is marked as followed", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const created = createChatProject(configDir, { name: "Launch deck", design: deck });
    const record = findChatProject(configDir, created.id);
    expect(designMd(created.workspaceRoot)).toBe("# minimal\n");
    expect(record?.design?.designSystem).toBe("minimal");
    expect(record?.design?.ownDesignSystem).toBeUndefined();
    expect(record?.followsDefaultDesignSystem).toBe(true);
  });

  it("copies a library system by title", async () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: await importFjord(configDir) });
    const created = createChatProject(configDir, { name: "Brand deck", design: deck });
    const record = findChatProject(configDir, created.id);
    expect(record?.design?.importedDesignSystem).toBe("Fjord Brand");
    expect(designMd(created.workspaceRoot)).toContain("Fjord Brand");
    expect(existsSync(path.join(created.workspaceRoot, "design-system", "tokens.css"))).toBe(true);
  });

  it("changes nothing without a default", () => {
    const configDir = setup();
    const created = createChatProject(configDir, { name: "Plain deck", design: deck });
    expect(designMd(created.workspaceRoot)).toBeNull();
    expect(findChatProject(configDir, created.id)?.followsDefaultDesignSystem).toBeUndefined();
    expect(reapplyAppDefault(configDir)).toEqual([]);
  });

  it("is treated as none when its id names no system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "removed-system" });
    const created = createChatProject(configDir, { name: "Stale default", design: deck });
    expect(designMd(created.workspaceRoot)).toBeNull();
    expect(reapplyAppDefault(configDir)).toEqual([]);
  });

  it("loses to the design folder's system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const withSystem = createDesignFolder(configDir, { name: "Brand", designSystem: "editorial" });
    const without = createDesignFolder(configDir, { name: "Sketches" });
    const inBrand = createChatProject(configDir, {
      name: "In brand",
      design: { ...deck, folderId: withSystem.folder?.id }
    });
    const inSketches = createChatProject(configDir, {
      name: "In sketches",
      design: { ...deck, folderId: without.folder?.id }
    });
    expect(designMd(inBrand.workspaceRoot)).toBe("# editorial\n");
    expect(findChatProject(configDir, inBrand.id)?.followsDefaultDesignSystem).toBeUndefined();
    expect(designMd(inSketches.workspaceRoot)).toBe("# minimal\n");
  });

  it("loses to the design's own pick, which no later default replaces", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const own = createChatProject(configDir, {
      name: "Own look",
      design: { ...deck, designSystem: "quartz" }
    });
    expect(designMd(own.workspaceRoot)).toBe("# quartz\n");
    expect(findChatProject(configDir, own.id)?.design?.ownDesignSystem).toBe(true);

    setApp(configDir, { defaultDesignSystem: "editorial" });
    expect(reapplyAppDefault(configDir)).toEqual([]);
    expect(designMd(own.workspaceRoot)).toBe("# quartz\n");
  });

  it("is not given to a design that builds a design system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const created = createChatProject(configDir, {
      name: "Our system",
      design: { outputType: "design_system" }
    });
    expect(designMd(created.workspaceRoot)).toBeNull();
  });

  it("never reaches a repository on the code surface", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    createChatProject(configDir, { name: "A chat" });
    createChatProject(configDir, { name: "A design", design: deck });
    reapplyAppDefault(configDir);
    const repo = tempDir();
    write(path.join(repo, "package.json"), "{}");
    expect(designMd(repo)).toBeNull();
    expect(readsAsChatProjectSystem(repo)).toBe(false);
  });
});

describe("the app default in a plain chat project", () => {
  it("applies only while designEverywhere is on", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: false });
    const off = createChatProject(configDir, { name: "Off" });
    expect(designMd(off.workspaceRoot)).toBeNull();

    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const on = createChatProject(configDir, { name: "On" });
    expect(designMd(on.workspaceRoot)).toBe("# minimal\n");
    expect(findChatProject(configDir, on.id)?.designSystem).toBe("minimal");
    expect(readsAsChatProjectSystem(on.workspaceRoot)).toBe(true);
  });

  it("reaches existing chat projects and the shared chat space when it is switched on", () => {
    const configDir = setup();
    ensureChatProjectIndex(configDir);
    const existing = createChatProject(configDir, { name: "Existing" });
    const handWritten = createChatProject(configDir, { name: "Hand written" });
    write(path.join(handWritten.workspaceRoot, "DESIGN.md"), "my own rules");

    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const changed = reapplyAppDefault(configDir);
    expect(changed).toContain(existing.id);
    expect(changed).toContain(SHARED_CHAT_PROJECT_ID);
    expect(changed).not.toContain(handWritten.id);
    expect(designMd(existing.workspaceRoot)).toBe("# minimal\n");
    expect(designMd(handWritten.workspaceRoot)).toBe("my own rules");
    expect(
      readsAsChatProjectSystem(findChatProject(configDir, SHARED_CHAT_PROJECT_ID)!.rootPath)
    ).toBe(true);
  });

  it("is not put back after the user chose none", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const project = createChatProject(configDir, { name: "No system wanted" });
    updateChatProject(configDir, { id: project.id, designSystem: null });
    expect(designMd(project.workspaceRoot)).toBeNull();

    setApp(configDir, { defaultDesignSystem: "editorial", designEverywhere: true });
    expect(reapplyAppDefault(configDir)).not.toContain(project.id);
    expect(designMd(project.workspaceRoot)).toBeNull();
  });

  it("stops following once the user picks a system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const project = createChatProject(configDir, { name: "Pick" });
    updateChatProject(configDir, { id: project.id, designSystem: "quartz" });
    expect(findChatProject(configDir, project.id)?.followsDefaultDesignSystem).toBeUndefined();

    setApp(configDir, { defaultDesignSystem: "editorial", designEverywhere: true });
    expect(reapplyAppDefault(configDir)).not.toContain(project.id);
    expect(designMd(project.workspaceRoot)).toBe("# quartz\n");
  });

  it("keeps what it has when designEverywhere is switched off", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const project = createChatProject(configDir, { name: "Kept" });
    setApp(configDir, { defaultDesignSystem: "editorial", designEverywhere: false });
    expect(reapplyAppDefault(configDir)).not.toContain(project.id);
    expect(designMd(project.workspaceRoot)).toBe("# minimal\n");
  });
});

describe("changing the app default", () => {
  it("replaces the system in followers only and writes nothing else", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal", designEverywhere: true });
    const folder = createDesignFolder(configDir, { name: "Brand", designSystem: "quartz" });
    const follower = createChatProject(configDir, { name: "Follower", design: deck });
    const own = createChatProject(configDir, {
      name: "Own",
      design: { ...deck, designSystem: "quartz" }
    });
    const inFolder = createChatProject(configDir, {
      name: "In folder",
      design: { ...deck, folderId: folder.folder?.id }
    });
    const chat = createChatProject(configDir, { name: "Chat" });

    setApp(configDir, { defaultDesignSystem: "editorial", designEverywhere: true });
    const changed = reapplyAppDefault(configDir);
    expect(changed).toContain(follower.id);
    expect(changed).toContain(chat.id);
    expect(changed).not.toContain(own.id);
    expect(changed).not.toContain(inFolder.id);
    expect(designMd(follower.workspaceRoot)).toBe("# editorial\n");
    expect(findChatProject(configDir, follower.id)?.design?.designSystem).toBe("editorial");
    expect(designMd(chat.workspaceRoot)).toBe("# editorial\n");
    expect(designMd(own.workspaceRoot)).toBe("# quartz\n");
    expect(designMd(inFolder.workspaceRoot)).toBe("# quartz\n");

    // A second pass finds nothing to change.
    expect(reapplyAppDefault(configDir)).toEqual([]);
  });

  it("gives a design without a system the default, but not one that holds a file nobody chose", () => {
    const configDir = setup();
    const bare = createChatProject(configDir, { name: "Bare", design: deck });
    const handWritten = createChatProject(configDir, { name: "Hand written", design: deck });
    write(path.join(handWritten.workspaceRoot, "DESIGN.md"), "my own rules");
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const changed = reapplyAppDefault(configDir);
    expect(changed).toEqual([bare.id]);
    expect(designMd(handWritten.workspaceRoot)).toBe("my own rules");
  });
});

describe("a design that follows the default", () => {
  it("takes its folder's system when it joins a folder that has one", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const folder = createDesignFolder(configDir, { name: "Brand", designSystem: "editorial" });
    const design = createChatProject(configDir, { name: "Loose", design: deck });
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");

    moveDesignToFolder(configDir, { id: design.id, folderId: folder.folder!.id });
    expect(designMd(design.workspaceRoot)).toBe("# editorial\n");
    expect(findChatProject(configDir, design.id)?.followsDefaultDesignSystem).toBeUndefined();
    setApp(configDir, { defaultDesignSystem: "quartz" });
    expect(reapplyAppDefault(configDir)).not.toContain(design.id);
  });

  it("goes back to the default when it is asked to stop owning its system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const design = createChatProject(configDir, {
      name: "Reset",
      design: { ...deck, designSystem: "quartz" }
    });
    expect(designMd(design.workspaceRoot)).toBe("# quartz\n");
    updateChatProject(configDir, {
      id: design.id,
      design: { ...deck, designSystem: "quartz", ownDesignSystem: false }
    });
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
    expect(findChatProject(configDir, design.id)?.followsDefaultDesignSystem).toBe(true);
  });

  it("stops following once the user picks another system", () => {
    const configDir = setup();
    setApp(configDir, { defaultDesignSystem: "minimal" });
    const design = createChatProject(configDir, { name: "Picked later", design: deck });
    updateChatProject(configDir, {
      id: design.id,
      design: { ...deck, designSystem: "quartz" }
    });
    expect(findChatProject(configDir, design.id)?.followsDefaultDesignSystem).toBeUndefined();
    setApp(configDir, { defaultDesignSystem: "editorial" });
    expect(reapplyAppDefault(configDir)).toEqual([]);
    expect(designMd(design.workspaceRoot)).toBe("# quartz\n");
  });
});
