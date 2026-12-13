import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designSystemLibraryDir, importDesignSystemToLibrary } from "@mokun/runtime";

import {
  createChatProject,
  getChatProject,
  listChatProjects,
  updateChatProject
} from "./chat-project-admin.js";
import { duplicateChatProject } from "./chat-project-duplicate.js";
import { findChatProject, rebuildChatProjectIndex } from "./chat-project-index.js";

const dirs: string[] = [];

function tempDir(prefix = "mokun-chat-system-"): string {
  const dir = makeTempDirSync(prefix);
  dirs.push(dir);
  return dir;
}

function stagePack(): string {
  const dir = tempDir();
  writeFileSync(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { deck: { skill: "design-deck" } },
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

async function importFjord(configDir: string): Promise<string> {
  const source = tempDir();
  writeFileSync(path.join(source, "DESIGN.md"), "# Fjord Brand\n\nInk `#2b2118`.\n");
  writeFileSync(path.join(source, "tokens.css"), ":root { --ink: #2b2118; }");
  const imported = await importDesignSystemToLibrary(source, designSystemLibraryDir(configDir));
  if (!imported.ok) throw new Error(imported.error);
  return imported.system.id;
}

const designMd = (root: string): string | null => {
  const file = path.join(root, "DESIGN.md");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
};

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a chat project's design system", () => {
  it("writes a pack system into the project root and names it in the summary", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Quarterly reports" });
    expect(project.designSystem).toBeUndefined();

    const set = updateChatProject(configDir, { id: project.id, designSystem: "minimal" });
    expect(set?.designSystem).toBe("minimal");
    expect(designMd(project.workspaceRoot)).toBe("# minimal\n");
    expect(listChatProjects(configDir).find((p) => p.id === project.id)?.designSystem).toBe(
      "minimal"
    );
    expect(getChatProject(configDir, project.id)?.designSystem).toBe("minimal");

    // A fresh read of the manifest alone (index lost) still names it.
    rebuildChatProjectIndex(configDir);
    expect(findChatProject(configDir, project.id)?.designSystem).toBe("minimal");
  });

  it("copies a library system by title and replaces it with a pack system later", async () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const id = await importFjord(configDir);
    const project = createChatProject(configDir, { name: "Brand pages" });

    const set = updateChatProject(configDir, { id: project.id, designSystem: id });
    expect(set?.importedDesignSystem).toBe("Fjord Brand");
    expect(set?.designSystem).toBeUndefined();
    expect(designMd(project.workspaceRoot)).toContain("Fjord Brand");
    expect(existsSync(path.join(project.workspaceRoot, "design-system", "tokens.css"))).toBe(true);

    const swapped = updateChatProject(configDir, { id: project.id, designSystem: "editorial" });
    expect(swapped?.designSystem).toBe("editorial");
    expect(swapped?.importedDesignSystem).toBeUndefined();
    expect(designMd(project.workspaceRoot)).toBe("# editorial\n");
    expect(existsSync(path.join(project.workspaceRoot, "design-system"))).toBe(false);
  });

  it("replaces a hand-written DESIGN.md when a system is chosen", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Own look" });
    writeFileSync(path.join(project.workspaceRoot, "DESIGN.md"), "my own rules");
    updateChatProject(configDir, { id: project.id, designSystem: "minimal" });
    expect(designMd(project.workspaceRoot)).toBe("# minimal\n");
  });

  it("clears the system a choice wrote, and leaves a file nobody chose alone", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Clearing" });
    writeFileSync(path.join(project.workspaceRoot, "DESIGN.md"), "my own rules");
    const untouched = updateChatProject(configDir, { id: project.id, designSystem: null });
    expect(untouched?.designSystem).toBeUndefined();
    expect(designMd(project.workspaceRoot)).toBe("my own rules");

    updateChatProject(configDir, { id: project.id, designSystem: "minimal" });
    mkdirSync(path.join(project.workspaceRoot, "design-system"), { recursive: true });
    const cleared = updateChatProject(configDir, { id: project.id, designSystem: null });
    expect(cleared?.designSystem).toBeUndefined();
    expect(designMd(project.workspaceRoot)).toBeNull();
    expect(existsSync(path.join(project.workspaceRoot, "design-system"))).toBe(false);
    expect(getChatProject(configDir, project.id)?.designSystem).toBeUndefined();
  });

  it("refuses an id that is in neither the pack nor the library, changing nothing", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Strict" });
    updateChatProject(configDir, { id: project.id, designSystem: "minimal" });
    expect(() => updateChatProject(configDir, { id: project.id, designSystem: "gone" })).toThrow(
      /unknown design system: gone/
    );
    expect(designMd(project.workspaceRoot)).toBe("# minimal\n");
    expect(getChatProject(configDir, project.id)?.designSystem).toBe("minimal");
  });

  it("leaves a design project to its design fact", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const design = createChatProject(configDir, {
      name: "Pitch",
      design: { outputType: "deck", designSystem: "minimal" }
    });
    expect(design.designSystem).toBeUndefined();
    expect(() =>
      updateChatProject(configDir, { id: design.id, designSystem: "editorial" })
    ).toThrow(/design fact/);
    expect(designMd(design.workspaceRoot)).toBe("# minimal\n");
    expect(getChatProject(configDir, design.id)?.design?.designSystem).toBe("minimal");
    // Editing other fields never touches either.
    expect(updateChatProject(configDir, { id: design.id, name: "Pitch v2" })?.design).toEqual({
      outputType: "deck",
      designSystem: "minimal",
      ownDesignSystem: true
    });
  });

  it("keeps the choice when the project is copied", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const project = createChatProject(configDir, { name: "Original" });
    updateChatProject(configDir, { id: project.id, designSystem: "editorial" });
    const copy = duplicateChatProject(configDir, project.id, new Set(["Original"]));
    expect(copy?.designSystem).toBe("editorial");
    expect(designMd(findChatProject(configDir, copy!.id)!.rootPath)).toBe("# editorial\n");
  });
});
