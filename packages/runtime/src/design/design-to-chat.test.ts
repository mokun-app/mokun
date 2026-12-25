import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listChatFiles } from "../chat/chat-files.js";
import { listProjectArtifactPreviews } from "../chat/chat-artifact-previews.js";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  createChatProject,
  getChatProject,
  updateChatProject
} from "../chat/chat-project-admin.js";
import {
  buildChatWorkspaceSummary,
  renderChatWorkspaceSummary
} from "../chat/chat-project-context.js";
import { findChatProject, readChatProjectIndex } from "../chat/chat-project-index.js";
import { createDesignFolder } from "./design-folders.js";
import { handOffDesignToChatProject, openInDesign, openRepoInDesign } from "./design-to-chat.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-design-to-chat-");
  dirs.push(dir);
  return dir;
}

function stagePack(): string {
  const dir = tempDir();
  writeFileSync(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { auto: { skill: "design-auto" }, deck: { skill: "design-deck" } },
      templates: [],
      designSystems: [{ id: "minimal" }]
    })
  );
  mkdirSync(path.join(dir, "design-systems", "minimal"), { recursive: true });
  writeFileSync(path.join(dir, "design-systems", "minimal", "DESIGN.md"), "# minimal\n");
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const chatDir = (root: string, sessionId: string) => path.join(root, "chats", sessionId);

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("handOffDesignToChatProject", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;
    const design = createChatProject(configDir, {
      name: "Pitch Deck",
      design: { outputType: "deck", folderId: folder.id }
    });
    write(
      path.join(chatDir(design.workspaceRoot, "sess-a"), "artifacts", "pitch", "index.html"),
      "<p>1</p>"
    );
    const notes = createChatProject(configDir, { name: "Notes" });
    return { configDir, folder, design, notes };
  }

  it("copies the design into the chat project's library and names where it came from", async () => {
    const { configDir, design, notes } = setup();

    const result = handOffDesignToChatProject(configDir, {
      id: design.id,
      targetProjectId: notes.id
    });

    expect(result).toEqual({
      success: true,
      path: "library/Pitch Deck",
      absolutePath: path.join(notes.workspaceRoot, "library", "Pitch Deck"),
      openRef: "library/Pitch Deck/pages/pitch/index.html"
    });
    const dir = result.absolutePath!;
    expect(readFileSync(path.join(dir, "DESIGN.md"), "utf8")).toBe("# minimal\n");
    expect(existsSync(path.join(dir, "pages", "pitch", "index.html"))).toBe(true);
    const library = listChatFiles(notes.workspaceRoot, "sess-x").entries.filter(
      (entry) => entry.area === "library"
    );
    expect(library[0]?.handedOffFrom).toMatchObject({
      designProjectId: design.id,
      designName: "Pitch Deck",
      folderName: "Brand"
    });
    // The target's summary head lists the entry on its next render.
    const context = await buildChatWorkspaceSummary(notes.workspaceRoot, configDir);
    expect(renderChatWorkspaceSummary(context, notes.workspaceRoot)).toContain("Pitch Deck");

    // A repeat replaces the copy.
    write(path.join(dir, "stale.txt"), "old");
    handOffDesignToChatProject(configDir, { id: design.id, targetProjectId: notes.id });
    expect(existsSync(path.join(dir, "stale.txt"))).toBe(false);
  });

  it("refuses a design as target, the design itself, unknown projects and a design without pages", () => {
    const { configDir, design, notes } = setup();
    const other = createChatProject(configDir, { name: "Other", design: { outputType: "deck" } });
    const empty = createChatProject(configDir, { name: "Empty", design: { outputType: "deck" } });
    const code = (id: string, targetProjectId: string) => {
      const result = handOffDesignToChatProject(configDir, { id, targetProjectId });
      return result.success ? "ok" : result.code;
    };

    expect(code(design.id, other.id)).toBe("invalid_params");
    expect(code(design.id, design.id)).toBe("invalid_params");
    expect(code(design.id, "ghost-abc123")).toBe("project_not_found");
    expect(code("ghost-abc123", notes.id)).toBe("project_not_found");
    // A chat project is not a design to hand off.
    expect(code(notes.id, notes.id)).toBe("project_not_found");
    expect(code(empty.id, notes.id)).toBe("no_pages");
    expect(existsSync(path.join(notes.workspaceRoot, "library", "Empty"))).toBe(false);
  });
});

describe("openInDesign", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const chat = createChatProject(configDir, { name: "Marketing" });
    const page = path.join(
      chatDir(chat.workspaceRoot, "sess-a"),
      "artifacts",
      "landing",
      "index.html"
    );
    write(page, "<title>Spring Landing</title><h1>Hi</h1>");
    return { configDir, chat };
  }

  const input = (chat: { workspaceRoot: string }, extra: Record<string, unknown> = {}) => ({
    sessionId: "sess-a",
    projectRoots: [chat.workspaceRoot],
    ref: "artifacts/landing/index.html",
    ...extra
  });

  it("creates a design seeded with the page, its origin and a brief naming the page", () => {
    const { configDir, chat } = setup();

    const result = openInDesign(configDir, input(chat));

    expect(result.success).toBe(true);
    const project = result.project!;
    expect(project.name).toBe("Spring Landing");
    expect(project.design).toMatchObject({
      outputType: "auto",
      origin: {
        projectId: chat.id,
        sessionId: "sess-a",
        ref: "artifacts/landing/index.html",
        title: "Spring Landing"
      }
    });
    // Opening sends nothing on its own: the user's first message starts the work.
    expect(project.pendingBrief).toBeUndefined();
    const record = findChatProject(configDir, project.id)!;
    expect(record.seedSessionId).toMatch(/^[0-9a-f-]{36}$/);

    // The design's preview shows the page at once, in the chat that opens first.
    const units = listProjectArtifactPreviews(record.rootPath).units;
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ sessionId: record.seedSessionId, unit: "artifacts/landing" });
    // The chat keeps its own page.
    expect(
      existsSync(
        path.join(chatDir(chat.workspaceRoot, "sess-a"), "artifacts", "landing", "index.html")
      )
    ).toBe(true);
  });

  it("joins a folder and inherits its system; a client edit keeps the origin", () => {
    const { configDir, chat } = setup();
    const folder = createDesignFolder(configDir, {
      name: "Brand",
      designSystem: "minimal"
    }).folder!;

    const result = openInDesign(
      configDir,
      input(chat, { folderId: folder.id, name: "Landing v2", brief: "Make it bolder" })
    );

    const project = result.project!;
    expect(project.name).toBe("Landing v2");
    expect(project.pendingBrief).toBe("Make it bolder");
    expect(project.design).toMatchObject({ folderId: folder.id, designSystem: "minimal" });
    expect(readFileSync(path.join(project.workspaceRoot, "DESIGN.md"), "utf8")).toBe("# minimal\n");

    updateChatProject(configDir, {
      id: project.id,
      design: { outputType: "deck", origin: { projectId: "forged", sessionId: "sess-z" } }
    });
    expect(getChatProject(configDir, project.id)?.design?.origin).toMatchObject({
      projectId: chat.id
    });
  });

  it("offers the design the same page already made instead of a second one, until a duplicate is asked for", () => {
    const { configDir, chat } = setup();
    write(
      path.join(chatDir(chat.workspaceRoot, "sess-a"), "artifacts", "pricing", "index.html"),
      "<title>Pricing</title>"
    );
    const first = openInDesign(configDir, input(chat)).project!;

    const again = openInDesign(configDir, input(chat));
    expect(again).toMatchObject({ success: true, existingDesignId: first.id });
    expect(again.project?.id).toBe(first.id);

    const other = openInDesign(configDir, input(chat, { ref: "artifacts/pricing/index.html" }));
    expect(other.existingDesignId).toBeUndefined();
    expect(other.project?.id).not.toBe(first.id);

    const copy = openInDesign(configDir, input(chat, { duplicate: true }));
    expect(copy.existingDesignId).toBeUndefined();
    expect(copy.project?.id).not.toBe(first.id);
    expect(readChatProjectIndex(configDir).projects.filter((p) => p.design)).toHaveLength(3);
  });

  it("refuses an unknown folder or page without leaving a design behind", () => {
    const { configDir, chat } = setup();
    const before = readChatProjectIndex(configDir).projects.length;

    expect(openInDesign(configDir, input(chat, { folderId: "ghost-abc123" }))).toMatchObject({
      success: false,
      code: "project_not_found"
    });
    expect(
      openInDesign(configDir, input(chat, { ref: "artifacts/missing/index.html" }))
    ).toMatchObject({
      success: false,
      code: "page_not_found"
    });
    expect(
      openInDesign(configDir, { ...input(chat), projectRoots: [path.join(configDir, "elsewhere")] })
    ).toMatchObject({ success: false, code: "project_not_found" });
    expect(readChatProjectIndex(configDir).projects).toHaveLength(before);
  });
});

describe("openRepoInDesign", () => {
  function setup() {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const repo = path.join(tempDir(), "storefront");
    write(path.join(repo, "src", "main.ts"), "export {};\n");
    return { configDir, repo };
  }

  const designsIn = (configDir: string) =>
    readChatProjectIndex(configDir).projects.filter((project) => project.design);

  const withSystem = (root: string) => {
    write(path.join(root, "DESIGN.md"), "# Storefront system\n");
    write(path.join(root, "design-system", "tokens.css"), ":root { --brand: #d2691e; }\n");
  };

  const mockup = (repo: string) => {
    write(
      path.join(repo, ".mokun", "mockups", "checkout", "index.html"),
      '<title>Checkout</title><link rel="stylesheet" href="checkout.css"><h1>Pay</h1>'
    );
    write(path.join(repo, ".mokun", "mockups", "checkout", "checkout.css"), "h1 { color: red }");
  };

  it("attaches the repo read-only and starts an auto design without a page", () => {
    const { configDir, repo } = setup();

    const result = openRepoInDesign(configDir, { workspaceRoot: repo });

    expect(result.success).toBe(true);
    const project = result.project!;
    expect(project.name).toBe("storefront");
    expect(project.design).toEqual({
      outputType: "auto",
      origin: { kind: "workspace", path: repo }
    });
    expect(project.pendingBrief).toBeUndefined();
    const record = findChatProject(configDir, project.id)!;
    expect(record.readOnlyPaths).toMatchObject([
      { path: repo, label: "storefront", isDirectory: true, enabled: true }
    ]);
    expect(record.seedSessionId).toBeUndefined();
    expect(existsSync(path.join(record.rootPath, "DESIGN.md"))).toBe(false);
    // The repo is only read.
    expect(existsSync(path.join(repo, ".mokun"))).toBe(false);
  });

  it("offers the design a workspace page already made, per page and for the workspace alone", () => {
    const { configDir, repo } = setup();
    mockup(repo);
    write(path.join(repo, "docs", "about.html"), "<title>About</title>");
    const page = ".mokun/mockups/checkout/index.html";

    const first = openRepoInDesign(configDir, { workspaceRoot: repo, seedPage: page }).project!;
    expect(openRepoInDesign(configDir, { workspaceRoot: repo, seedPage: page })).toMatchObject({
      success: true,
      existingDesignId: first.id
    });
    const other = openRepoInDesign(configDir, { workspaceRoot: repo, seedPage: "docs/about.html" });
    expect(other.existingDesignId).toBeUndefined();
    const whole = openRepoInDesign(configDir, { workspaceRoot: repo });
    expect(whole.existingDesignId).toBeUndefined();
    expect(openRepoInDesign(configDir, { workspaceRoot: repo }).existingDesignId).toBe(
      whole.project!.id
    );
    const copy = openRepoInDesign(configDir, {
      workspaceRoot: repo,
      seedPage: page,
      duplicate: true
    });
    expect(copy.existingDesignId).toBeUndefined();
    expect(designsIn(configDir)).toHaveLength(4);
  });

  it("puts the design into the chosen folder and keeps its source through a client edit", () => {
    const { configDir, repo } = setup();
    const folder = createDesignFolder(configDir, { name: "Shop" }).folder!;

    const project = openRepoInDesign(configDir, {
      workspaceRoot: repo,
      folderId: folder.id
    }).project!;
    expect(project.design).toMatchObject({
      folderId: folder.id,
      origin: { kind: "workspace", path: repo }
    });
    updateChatProject(configDir, {
      id: project.id,
      design: { outputType: "deck", origin: { kind: "workspace", path: "/elsewhere" } }
    });
    expect(getChatProject(configDir, project.id)?.design?.origin).toEqual({
      kind: "workspace",
      path: repo
    });
    expect(
      openRepoInDesign(configDir, { workspaceRoot: repo, folderId: "ghost-abc123" })
    ).toMatchObject({
      success: false,
      code: "project_not_found"
    });
  });

  it("copies the repo's design system into the design as its own", () => {
    const { configDir, repo } = setup();
    withSystem(repo);

    const project = openRepoInDesign(configDir, { workspaceRoot: repo }).project!;

    expect(project.design).toMatchObject({
      outputType: "auto",
      importedDesignSystem: "storefront",
      ownDesignSystem: true
    });
    const root = project.workspaceRoot;
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toBe("# Storefront system\n");
    expect(existsSync(path.join(root, "design-system", "tokens.css"))).toBe(true);
    // The copy is the design's: editing it leaves the repo as it was.
    write(path.join(root, "DESIGN.md"), "# changed\n");
    expect(readFileSync(path.join(repo, "DESIGN.md"), "utf8")).toBe("# Storefront system\n");
  });

  it("ignores a DESIGN.md without design-system/ and falls back to the newest hand-off", () => {
    const { configDir, repo } = setup();
    write(path.join(repo, "DESIGN.md"), "# Notes about the repo's design docs\n");
    const plain = openRepoInDesign(configDir, { workspaceRoot: repo }).project!;
    expect(existsSync(path.join(plain.workspaceRoot, "DESIGN.md"))).toBe(false);

    withSystem(path.join(repo, ".mokun", "design-handoff", "older"));
    withSystem(path.join(repo, ".mokun", "design-handoff", "newer"));
    write(path.join(repo, ".mokun", "design-handoff", "newer", "DESIGN.md"), "# Newer\n");
    const later = new Date(Date.now() + 60_000);
    utimesSync(path.join(repo, ".mokun", "design-handoff", "newer", "DESIGN.md"), later, later);

    const project = openRepoInDesign(configDir, { workspaceRoot: repo, duplicate: true }).project!;
    expect(readFileSync(path.join(project.workspaceRoot, "DESIGN.md"), "utf8")).toBe("# Newer\n");
  });

  it("seeds the first chat with a page written in the repo and takes the chosen output type", () => {
    const { configDir, repo } = setup();
    mockup(repo);

    const result = openRepoInDesign(configDir, {
      workspaceRoot: repo,
      seedPage: ".mokun/mockups/checkout/index.html",
      outputType: "deck"
    });

    const project = result.project!;
    expect(project.name).toBe("Checkout");
    expect(project.design).toMatchObject({ outputType: "deck" });
    expect(project.pendingBrief).toBeUndefined();
    const record = findChatProject(configDir, project.id)!;
    expect(record.seedSessionId).toMatch(/^[0-9a-f-]{36}$/);
    const units = listProjectArtifactPreviews(record.rootPath).units;
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ sessionId: record.seedSessionId, unit: "artifacts/checkout" });
    const seeded = path.join(
      chatDir(record.rootPath, record.seedSessionId!),
      "artifacts",
      "checkout"
    );
    expect(existsSync(path.join(seeded, "checkout.css"))).toBe(true);
    // The page stays where the code session wrote it.
    expect(existsSync(path.join(repo, ".mokun", "mockups", "checkout", "index.html"))).toBe(true);
  });

  it("names a loose page after the page and honours the caller's name", () => {
    const { configDir, repo } = setup();
    write(path.join(repo, "docs", "pricing.html"), "<h1>Plans</h1>");

    const project = openRepoInDesign(configDir, {
      workspaceRoot: repo,
      seedPage: "docs/pricing.html",
      name: "Pricing"
    }).project!;

    expect(project.name).toBe("Pricing");
    expect(project.pendingBrief).toBeUndefined();
  });

  it("refuses an unknown output type before anything is created", () => {
    const { configDir, repo } = setup();

    expect(
      openRepoInDesign(configDir, { workspaceRoot: repo, outputType: "poster3000" })
    ).toMatchObject({ success: false, code: "invalid_params" });
    expect(designsIn(configDir)).toEqual([]);
  });

  it("refuses a page that is not an HTML file inside the repo and leaves no design behind", () => {
    const { configDir, repo } = setup();
    const outside = path.join(tempDir(), "secret.html");
    write(outside, "<p>secret</p>");
    symlinkSync(outside, path.join(repo, "link.html"));
    symlinkSync(path.dirname(outside), path.join(repo, "linked-dir"));

    for (const seedPage of [
      "missing.html",
      "src/main.ts",
      "../secret.html",
      outside,
      "link.html",
      "linked-dir/secret.html",
      "src//x.html"
    ]) {
      expect(openRepoInDesign(configDir, { workspaceRoot: repo, seedPage })).toMatchObject({
        success: false,
        code: "page_not_found"
      });
    }
    expect(designsIn(configDir)).toEqual([]);
  });

  it("refuses a folder that is not a code folder", () => {
    const { configDir, repo } = setup();
    const code = (workspaceRoot: string) => {
      const result = openRepoInDesign(configDir, { workspaceRoot });
      return result.success ? "ok" : result.code;
    };

    expect(code(path.join(repo, "nowhere"))).toBe("code_folder_missing");
    expect(code(path.join(repo, "src", "main.ts"))).toBe("code_folder_not_a_folder");
    expect(code("relative/dir")).toBe("choose_code_folder");
    // Mokun's own data (chat projects, the chat workspace) is no repo.
    mkdirSync(path.join(configDir, "Chat Projects"), { recursive: true });
    expect(code(path.join(configDir, "Chat Projects"))).toBe("code_folder_reserved");
  });
});
