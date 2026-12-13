import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CHAT_PROJECT_MANIFEST } from "@mokun/runtime";

import {
  createChatProject,
  getChatProject,
  listChatProjects,
  updateChatProject
} from "./chat-project-admin.js";
import { buildChatWorkspaceSummary } from "./chat-project-context.js";
import { duplicateChatProject } from "./chat-project-duplicate.js";
import {
  findChatProject,
  rebuildChatProjectIndex,
  readChatProjectIndex
} from "./chat-project-index.js";
import { saveDesignFolder } from "./design-folder-index.js";
import {
  attachDesignFolderReadOnlyPath,
  createDesignFolder,
  deleteDesignFolder,
  designFolderMemberIds,
  listDesignFolders,
  moveDesignToFolder,
  updateDesignFolder
} from "./design-folders.js";
import { ProjectContexts, memoryEnabledFor, projectOf } from "./project-context.js";

const dirs: string[] = [];

function tempDir(prefix = "mokun-design-folders-"): string {
  const dir = makeTempDirSync(prefix);
  dirs.push(dir);
  return dir;
}

function stagePack(): string {
  const dir = tempDir();
  writeFileSync(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { deck: { skill: "design-deck" }, website: { skill: "design-website" } },
      templates: [],
      designSystems: [{ id: "minimal" }, { id: "editorial" }]
    })
  );
  for (const id of ["minimal", "editorial"]) {
    mkdirSync(path.join(dir, "design-systems", id), { recursive: true });
    writeFileSync(path.join(dir, "design-systems", id, "DESIGN.md"), `# ${id}\n`);
  }
  return dir;
}

function designMd(root: string): string | null {
  const file = path.join(root, "DESIGN.md");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function newDesign(configDir: string, name: string, design: Record<string, unknown> = {}) {
  return createChatProject(configDir, { name, design: { outputType: "deck", ...design } });
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("design folder records", () => {
  it("creates, lists and edits folders in the one index", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const brand = createDesignFolder(configDir, {
      name: "  Brand refresh  ",
      icon: "palette",
      color: "orange",
      designSystem: "minimal"
    });
    expect(brand.success).toBe(true);
    expect(brand.folder).toEqual({
      id: expect.stringMatching(/^brand-refresh-[0-9a-f]{6}$/),
      name: "Brand refresh",
      icon: "palette",
      color: "orange",
      createdAt: expect.any(Number),
      updatedAt: expect.any(Number),
      rootPath: path.join(configDir, "Chat Projects", "Design Folders", brand.folder!.id),
      designSystem: "minimal",
      readOnlyPathCount: 0,
      documentCount: 0
    });
    expect(designMd(brand.folder!.rootPath)).toBe("# minimal\n");

    const other = createDesignFolder(configDir, { name: "Pitch deck" });
    expect(other.folder?.designSystem).toBeUndefined();
    updateDesignFolder(configDir, { id: other.folder!.id, pinned: true });
    expect(listDesignFolders(configDir).map((folder) => folder.name)).toEqual([
      "Pitch deck",
      "Brand refresh"
    ]);

    const renamed = updateDesignFolder(configDir, { id: brand.folder!.id, name: "Brand 2027" });
    expect(renamed.folder?.name).toBe("Brand 2027");
    expect(renamed.folder?.designSystem).toBe("minimal");
    expect(readChatProjectIndex(configDir).designFolders).toHaveLength(2);
    expect(updateDesignFolder(configDir, { id: "ghost-abc123", name: "x" }).success).toBe(false);
  });

  it("refuses a design system that is not in the pack or the library", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const result = createDesignFolder(configDir, { name: "Bad", designSystem: "gone" });
    expect(result).toEqual({
      success: false,
      error: "unknown design system: gone",
      affectedDesignIds: []
    });
    expect(listDesignFolders(configDir)).toEqual([]);
  });

  it("keeps the index free of folders until one exists", () => {
    const configDir = tempDir();
    createChatProject(configDir, { name: "Plain" });
    expect(readChatProjectIndex(configDir).designFolders).toBeUndefined();
    expect(listDesignFolders(configDir)).toEqual([]);
  });
});

describe("system inheritance", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;
    return { configDir, folder };
  }

  it("gives a design created in a folder the folder's system", () => {
    const { configDir, folder } = setup();
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    expect(design.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "minimal"
    });
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
    expect(designFolderMemberIds(configDir, folder.id)).toEqual([design.id]);
    expect(() => newDesign(configDir, "Orphan", { folderId: "ghost-abc123" })).toThrow(
      "unknown design folder: ghost-abc123"
    );
  });

  it("copies a changed folder system into inheriting members, never over an own pick", () => {
    const { configDir, folder } = setup();
    const inheriting = newDesign(configDir, "Inheriting", { folderId: folder.id });
    const own = newDesign(configDir, "Own", { folderId: folder.id, designSystem: "editorial" });
    expect(own.design?.ownDesignSystem).toBe(true);
    expect(designMd(own.workspaceRoot)).toBe("# editorial\n");

    const changed = updateDesignFolder(configDir, { id: folder.id, designSystem: "editorial" });
    expect(changed.affectedDesignIds).toEqual([inheriting.id]);
    expect(designMd(inheriting.workspaceRoot)).toBe("# editorial\n");
    expect(findChatProject(configDir, inheriting.id)?.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "editorial"
    });

    // Back to the first system: the own member stays on its pick, the other follows.
    updateDesignFolder(configDir, { id: folder.id, designSystem: "minimal" });
    expect(designMd(inheriting.workspaceRoot)).toBe("# minimal\n");
    expect(designMd(own.workspaceRoot)).toBe("# editorial\n");
  });

  it("makes a design's own pick sticky and lets it return to the folder's system", () => {
    const { configDir, folder } = setup();
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    const picked = updateChatProject(configDir, {
      id: design.id,
      design: { outputType: "deck", designSystem: "editorial" }
    });
    expect(picked?.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "editorial",
      ownDesignSystem: true
    });
    updateDesignFolder(configDir, { id: folder.id, designSystem: "editorial" });
    updateDesignFolder(configDir, { id: folder.id, designSystem: "minimal" });
    expect(designMd(design.workspaceRoot)).toBe("# editorial\n");

    // A client resending the fact it knows neither drops the folder nor the pick.
    const resent = updateChatProject(configDir, {
      id: design.id,
      design: { outputType: "deck", designSystem: "editorial" }
    });
    expect(resent?.design?.folderId).toBe(folder.id);
    expect(resent?.design?.ownDesignSystem).toBe(true);

    const back = updateChatProject(configDir, {
      id: design.id,
      design: { outputType: "deck", designSystem: "editorial", ownDesignSystem: false }
    });
    expect(back?.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "minimal"
    });
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
  });

  it("leaves members with the copy they have when the folder's system is cleared", () => {
    const { configDir, folder } = setup();
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    const cleared = updateDesignFolder(configDir, { id: folder.id, designSystem: null });
    expect(cleared.folder?.designSystem).toBeUndefined();
    expect(designMd(folder.rootPath)).toBeNull();
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
    expect(cleared.affectedDesignIds).toEqual([]);
  });
});

describe("moving designs", () => {
  it("joins a folder with its system unless the design has its own, and leaves loose", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;
    const loose = newDesign(configDir, "Loose");
    const own = newDesign(configDir, "Own", { designSystem: "editorial" });

    expect(moveDesignToFolder(configDir, { id: loose.id, folderId: folder.id })).toEqual({
      success: true
    });
    expect(findChatProject(configDir, loose.id)?.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "minimal"
    });
    expect(designMd(loose.workspaceRoot)).toBe("# minimal\n");

    moveDesignToFolder(configDir, { id: own.id, folderId: folder.id });
    expect(designMd(own.workspaceRoot)).toBe("# editorial\n");
    expect(designFolderMemberIds(configDir, folder.id).sort()).toEqual([loose.id, own.id].sort());

    expect(moveDesignToFolder(configDir, { id: loose.id, folderId: null }).success).toBe(true);
    expect(findChatProject(configDir, loose.id)?.design?.folderId).toBeUndefined();
    expect(designMd(loose.workspaceRoot)).toBe("# minimal\n");

    expect(moveDesignToFolder(configDir, { id: loose.id, folderId: "ghost-abc123" })).toEqual({
      success: false,
      error: "design folder not found"
    });
    const plain = createChatProject(configDir, { name: "Plain chat project" });
    expect(moveDesignToFolder(configDir, { id: plain.id, folderId: folder.id }).success).toBe(
      false
    );
  });

  it("makes members loose when the folder is deleted, keeping their data", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    const result = deleteDesignFolder(configDir, folder.id);
    expect(result).toEqual({ success: true, affectedDesignIds: [design.id] });
    expect(existsSync(folder.rootPath)).toBe(false);
    expect(listDesignFolders(configDir)).toEqual([]);
    expect(findChatProject(configDir, design.id)?.design).toEqual({
      outputType: "deck",
      designSystem: "minimal"
    });
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
    expect(deleteDesignFolder(configDir, folder.id).success).toBe(false);
  });

  it("keeps the folder when a design is duplicated", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    const copy = duplicateChatProject(configDir, design.id, new Set([design.name]));
    expect(copy?.design?.folderId).toBe(folder.id);
    expect(designFolderMemberIds(configDir, folder.id)).toHaveLength(2);
  });

  it("lists a design whose folder is gone as loose", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand" }).folder!;
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    expect(listChatProjects(configDir).find((p) => p.id === design.id)?.design?.folderId).toBe(
      folder.id
    );
    rmSync(path.join(folder.rootPath, ".mokun-design-folder.json"));
    rebuildChatProjectIndex(configDir);
    const listed = listChatProjects(configDir).find((p) => p.id === design.id);
    expect(listed?.design).toEqual({ outputType: "deck" });
    expect(findChatProject(configDir, design.id)?.design?.folderId).toBe(folder.id);
  });
});

describe("folder sources", () => {
  it("folds a folder's read-only paths into its designs' context", async () => {
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand" }).folder!;
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    const loose = newDesign(configDir, "Loose");
    const reference = tempDir("mokun-reference-");
    writeFileSync(path.join(reference, "brand-guide.md"), "# Guide\n");

    const attached = attachDesignFolderReadOnlyPath(configDir, folder.id, reference, "Guides");
    expect(attached).toEqual({
      success: true,
      path: reference,
      affectedDesignIds: [design.id]
    });
    expect(attachDesignFolderReadOnlyPath(configDir, folder.id, reference).success).toBe(true);
    expect(listDesignFolders(configDir)[0]?.readOnlyPathCount).toBe(1);
    expect(
      attachDesignFolderReadOnlyPath(configDir, folder.id, path.join(reference, "missing")).error
    ).toBe("path not found");

    const member = await buildChatWorkspaceSummary(design.workspaceRoot, configDir);
    expect(member.readOnlyRoots).toContain(reference);
    expect(member.knowledgeSources).toContainEqual({
      path: reference,
      label: "Guides",
      kind: "read-only"
    });
    expect(member.tail.join("\n")).toContain(`Guides: ${reference}`);

    const other = await buildChatWorkspaceSummary(loose.workspaceRoot, configDir);
    expect(other.readOnlyRoots).not.toContain(reference);

    // Once the design leaves, the sources leave with it.
    moveDesignToFolder(configDir, { id: design.id, folderId: null });
    const left = await buildChatWorkspaceSummary(design.workspaceRoot, configDir);
    expect(left.readOnlyRoots).not.toContain(reference);
  });

  it("reads a folder's documents against the folder root", async () => {
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand" }).folder!;
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    mkdirSync(path.join(folder.rootPath, "documents"), { recursive: true });
    writeFileSync(path.join(folder.rootPath, "documents", "voice.txt"), "Warm, plain words.");
    const index = readChatProjectIndex(configDir);
    const record = index.designFolders![0]!;
    saveDesignFolder(configDir, {
      ...record,
      documents: [{ name: "voice.txt", storedPath: "documents/voice.txt" }]
    });

    const context = await buildChatWorkspaceSummary(design.workspaceRoot, configDir);
    const stored = path.join(folder.rootPath, "documents", "voice.txt");
    expect(context.knowledgeSources).toContainEqual({
      path: stored,
      label: "voice.txt",
      kind: "document"
    });
    expect(context.readOnlyRoots).toContain(path.join(folder.rootPath, "documents"));
    expect(context.tail.join("\n")).toContain("voice.txt (");
    expect(context.tail.join("\n")).not.toContain("Warm, plain words.");
  });
});

describe("index recovery", () => {
  it("rebuilds folders and design facts from their manifests", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      icon: "palette",
      designSystem: "minimal"
    }).folder!;
    const reference = tempDir("mokun-reference-");
    attachDesignFolderReadOnlyPath(configDir, folder.id, reference);
    const design = newDesign(configDir, "Landing", { folderId: folder.id });
    updateChatProject(configDir, {
      id: design.id,
      design: { outputType: "deck", designSystem: "editorial" }
    });
    const before = readChatProjectIndex(configDir);

    rmSync(path.join(configDir, "Chat Projects", "index.json"));
    expect(rebuildChatProjectIndex(configDir)).toBe(2);
    const after = readChatProjectIndex(configDir);
    expect(after.designFolders).toEqual(before.designFolders);
    expect(findChatProject(configDir, design.id)?.design).toEqual({
      outputType: "deck",
      folderId: folder.id,
      designSystem: "editorial",
      ownDesignSystem: true
    });
    expect(getChatProject(configDir, design.id)?.design?.folderId).toBe(folder.id);
  });

  it("recovers folders from a corrupt index on the next write", () => {
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand" }).folder!;
    writeFileSync(path.join(configDir, "Chat Projects", "index.json"), "{ not json");
    createChatProject(configDir, { name: "After" });
    expect(readChatProjectIndex(configDir).designFolders?.map((f) => f.id)).toEqual([folder.id]);
  });

  it("derives a folder's root from its id, whatever an old index says", () => {
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand" }).folder!;
    const indexFile = path.join(configDir, "Chat Projects", "index.json");
    const index = JSON.parse(readFileSync(indexFile, "utf8"));
    index.designFolders[0].rootPath = "/Users/someone/elsewhere";
    writeFileSync(indexFile, JSON.stringify(index));
    expect(listDesignFolders(configDir)[0]?.rootPath).toBe(folder.rootPath);
  });
});

describe("memory in a design", () => {
  it("turns memory off for a design project and on for a plain one", async () => {
    const configDir = tempDir();
    const design = newDesign(configDir, "Landing");
    const plain = createChatProject(configDir, { name: "Research" });
    const host = { configDir, isChatMode: true, settings: {} } as ConstructorParameters<
      typeof ProjectContexts
    >[0] &
      Parameters<typeof memoryEnabledFor>[0];
    const contexts = new ProjectContexts(host, plain.workspaceRoot);
    const ctx = { ...host, workspaceRoot: plain.workspaceRoot, projects: contexts };

    const designContext = await contexts.ready(design.workspaceRoot);
    const plainContext = await contexts.ready(plain.workspaceRoot);
    expect(designContext.designProject).toBe(true);
    expect(memoryEnabledFor(host, designContext)).toBe(false);
    expect(designContext.chat?.memoryEnabled).toBe(false);
    expect(designContext.chat?.memoryWorkspaceHashes).toEqual([]);
    expect(plainContext.designProject).toBe(false);
    expect(memoryEnabledFor(host, plainContext)).toBe(true);

    expect(projectOf(ctx, { workspaceOverride: design.workspaceRoot }).designProject).toBe(true);
    expect(projectOf(ctx, { workspaceOverride: plain.workspaceRoot }).designProject).toBe(false);
    expect(projectOf(ctx, { workspaceOverride: null }).designProject).toBe(false);
  });

  it("follows an edit of the design fact on the next rebuild", async () => {
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Research" });
    const host = { configDir, isChatMode: true, settings: {} } as ConstructorParameters<
      typeof ProjectContexts
    >[0];
    const contexts = new ProjectContexts(host, project.workspaceRoot);
    expect((await contexts.ready(project.workspaceRoot)).designProject).toBe(false);

    updateChatProject(configDir, { id: project.id, design: { outputType: "deck" } });
    await contexts.refresh(project.workspaceRoot);
    expect(contexts.get(project.workspaceRoot).designProject).toBe(true);
    expect(
      JSON.parse(readFileSync(path.join(project.workspaceRoot, CHAT_PROJECT_MANIFEST), "utf8"))
        .design
    ).toEqual({
      outputType: "deck"
    });
  });
});
