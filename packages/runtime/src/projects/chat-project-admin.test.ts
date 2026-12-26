import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listChatProjects } from "./chat-project-admin.js";
import { readChatProjectIndex } from "../chat/chat-project-index.js";
import { createChatProject, getChatProject, updateChatProject } from "./chat-project-admin.js";
import {
  attachChatProjectReadOnlyPath,
  removeChatProjectReadOnlyPath
} from "./chat-project-read-only-paths.js";
import {
  attachChatProjectDocument,
  removeChatProjectDocument
} from "../chat/chat-project-documents.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  designSystemLibraryDir,
  importDesignSystemToLibrary
} from "../design/design-system-library.js";

const dirs: string[] = [];

function tempConfig(): string {
  const dir = makeTempDirSync("mokun-projects-");
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("listChatProjects", () => {
  it("tolerates a missing index", () => {
    expect(listChatProjects(tempConfig())).toEqual([]);
  });

  it("sorts pinned first, then most recent, and exposes the workspace root", () => {
    const configDir = tempConfig();
    mkdirSync(path.join(configDir, "Chat Projects"), { recursive: true });
    writeFileSync(
      path.join(configDir, "Chat Projects", "index.json"),
      JSON.stringify({
        schemaVersion: 3,
        projects: [
          {
            id: "a",
            name: "Alpha",
            summary: "First project",
            rootPath: "/p/a",
            createdAt: 1,
            updatedAt: 10,
            documents: [{ storedPath: "documents/brief.pdf", name: "brief.pdf" }],
            readOnlyPaths: [{ path: "/reference" }]
          },
          {
            id: "b",
            name: "Beta",
            summary: "",
            rootPath: "/p/b",
            createdAt: 1,
            updatedAt: 5,
            documents: [],
            readOnlyPaths: [],
            pinned: true
          }
        ]
      })
    );

    const listed = listChatProjects(configDir);
    expect(listed.map((project) => project.id)).toEqual(["b", "a"]);
    expect(listed[0]?.workspaceRoot).toBe("/p/b");
    expect(listed[0]?.pinned).toBe(true);
    expect(listed[1]).toEqual(
      expect.objectContaining({
        summary: "First project",
        documentCount: 1,
        readOnlyPathCount: 1,
        updatedAt: 10,
        isSharedChatSpace: false
      })
    );
  });

  it("exposes Swift instruction markers from disk or standing instructions", () => {
    const configDir = tempConfig();
    const rootA = path.join(configDir, "proj-a");
    const rootB = path.join(configDir, "proj-b");
    mkdirSync(rootA, { recursive: true });
    mkdirSync(rootB, { recursive: true });
    writeFileSync(path.join(rootA, "AGENTS.md"), "rules");
    mkdirSync(path.join(configDir, "Chat Projects"), { recursive: true });
    writeFileSync(
      path.join(configDir, "Chat Projects", "index.json"),
      JSON.stringify({
        schemaVersion: 3,
        projects: [
          {
            id: "a",
            name: "Alpha",
            summary: "",
            rootPath: rootA,
            createdAt: 1,
            updatedAt: 2,
            documents: [],
            readOnlyPaths: [],
            instructions: "ignored when disk wins"
          },
          {
            id: "b",
            name: "Beta",
            summary: "",
            rootPath: rootB,
            createdAt: 1,
            updatedAt: 1,
            documents: [],
            readOnlyPaths: [],
            instructions: "  Be concise.  "
          }
        ]
      })
    );
    const listed = listChatProjects(configDir);
    expect(listed.find((p) => p.id === "a")?.instructionMarker).toBe("AGENTS.md");
    expect(listed.find((p) => p.id === "b")?.instructionMarker).toBe("Instructions");
  });
});

describe("updateChatProject instructions", () => {
  it("keeps a long instruction text whole and cuts only past the stored limit", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Rules" });
    const late = "Always cite the contract clause.";
    const long = `${"r".repeat(20_000)}${late}`;
    updateChatProject(configDir, { id: created.id, instructions: long });
    expect(getChatProject(configDir, created.id)?.instructions).toBe(long);

    updateChatProject(configDir, { id: created.id, instructions: "z".repeat(40_000) });
    expect(getChatProject(configDir, created.id)?.instructions).toHaveLength(32_000);
  });
});

describe("updateChatProject ids", () => {
  it("refuses an id that is not one of the project folders", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    for (const id of ["../escape", "..", "a/b", "ghost-123abc"]) {
      expect(updateChatProject(configDir, { id, name: "X", instructions: "x" })).toBeNull();
    }
    expect(existsSync(path.join(configDir, "Chat Projects", "escape"))).toBe(false);
    expect(existsSync(path.join(configDir, "Chat Projects", "Projects", "ghost-123abc"))).toBe(
      false
    );
    expect(getChatProject(configDir, "../Projects/" + created.id)).toBeNull();
    expect(updateChatProject(configDir, { id: created.id, name: "Beta" })?.name).toBe("Beta");
  });

  it("lists the brief that waits for delivery", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha", brief: "  Build it  " });
    expect(created.pendingBrief).toBe("Build it");
    expect(listChatProjects(configDir).find((p) => p.id === created.id)?.pendingBrief).toBe(
      "Build it"
    );
    expect(
      listChatProjects(configDir).find((p) => p.isSharedChatSpace)?.pendingBrief
    ).toBeUndefined();
  });
});

describe("chat project assets", () => {
  it("round-trips summary/documents/readOnlyPaths with sanitization", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const linked = createChatProject(configDir, { name: "Beta" });
    updateChatProject(configDir, {
      id: created.id,
      summary: "  A summary  ",
      memoryLinks: [linked.id, linked.id, created.id, "default-chat"],
      readOnlyPaths: [
        { path: "/data/docs", label: "Docs", isDirectory: true },
        { path: "" },
        "nope"
      ],
      documents: [
        { storedPath: "documents/a.txt", name: "a.txt", sizeBytes: 12, extra: "drop" },
        { name: "missing-stored-path" }
      ]
    });
    const got = getChatProject(configDir, created.id);
    expect(got?.summary).toBe("A summary");
    expect(got?.memoryLinks).toEqual([linked.id]);
    expect(got?.readOnlyPaths).toEqual([
      {
        id: expect.any(String),
        path: "/data/docs",
        label: "Docs",
        enabled: true,
        isDirectory: true,
        createdAt: expect.any(Number)
      }
    ]);
    expect(got?.documents).toEqual([
      { storedPath: "documents/a.txt", name: "a.txt", sizeBytes: 12 }
    ]);
  });

  /** An older document: a copy under `documents/`, registered in the manifest. */
  function seedStoredDocument(configDir: string, projectId: string, root: string, name: string) {
    const stored = path.join(root, "documents", name);
    mkdirSync(path.dirname(stored), { recursive: true });
    writeFileSync(stored, "hello docs");
    updateChatProject(configDir, {
      id: projectId,
      documents: [{ storedPath: `documents/${name}`, name }]
    });
    return stored;
  }

  it("adds a picked file to the project's files marked In context, and takes it out again without deleting it", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const source = path.join(configDir, "source.txt");
    writeFileSync(source, "hello docs");

    const attached = attachChatProjectDocument(configDir, created.id, source, "notes.txt");
    expect(attached.success).toBe(true);
    expect(attached.document).toMatchObject({
      name: "notes.txt",
      storedPath: "library/notes/notes.txt",
      ref: "library/notes/notes.txt"
    });
    const stored = path.join(created.workspaceRoot, "library", "notes", "notes.txt");
    expect(readFileSync(stored, "utf-8")).toBe("hello docs");
    expect(existsSync(path.join(created.workspaceRoot, "documents", "notes.txt"))).toBe(false);
    expect(getChatProject(configDir, created.id)?.documents).toHaveLength(1);

    expect(
      removeChatProjectDocument(configDir, created.id, "library/notes/notes.txt").success
    ).toBe(true);
    expect(getChatProject(configDir, created.id)?.documents).toHaveLength(0);
    expect(existsSync(stored)).toBe(true);
  });

  it("keeps the ref of an in-context file when a client sends the document list back", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const source = path.join(configDir, "source.txt");
    writeFileSync(source, "hello docs");
    attachChatProjectDocument(configDir, created.id, source, "notes.txt");
    const documents = getChatProject(configDir, created.id)?.documents ?? [];

    updateChatProject(configDir, { id: created.id, documents });

    expect(getChatProject(configDir, created.id)?.documents).toMatchObject([
      { ref: "library/notes/notes.txt" }
    ]);
    removeChatProjectDocument(configDir, created.id, "library/notes/notes.txt");
    expect(existsSync(path.join(created.workspaceRoot, "library", "notes", "notes.txt"))).toBe(
      true
    );
  });

  it("removes an older copy with its file", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const stored = seedStoredDocument(configDir, created.id, created.workspaceRoot, "notes.txt");

    removeChatProjectDocument(configDir, created.id, "documents/notes.txt");
    expect(getChatProject(configDir, created.id)?.documents).toHaveLength(0);
    expect(existsSync(stored)).toBe(false);
  });

  it("never deletes through a symlinked directory or a linked file inside the project", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const outside = path.join(configDir, "outside");
    mkdirSync(outside, { recursive: true });
    const victim = path.join(outside, "keep.txt");
    writeFileSync(victim, "precious");
    symlinkSync(outside, path.join(created.workspaceRoot, "documents", "link"));
    symlinkSync(victim, path.join(created.workspaceRoot, "documents", "direct.txt"));

    removeChatProjectDocument(configDir, created.id, "documents/link/keep.txt");
    removeChatProjectDocument(configDir, created.id, "documents/direct.txt");
    removeChatProjectDocument(configDir, created.id, "../outside/keep.txt");

    expect(readFileSync(victim, "utf-8")).toBe("precious");
  });

  it("never deletes a project file through a document row that names it as an older copy", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const kept = path.join(created.workspaceRoot, "library", "plan", "plan.md");
    mkdirSync(path.dirname(kept), { recursive: true });
    writeFileSync(kept, "# plan");
    updateChatProject(configDir, {
      id: created.id,
      documents: [{ storedPath: "library/plan/plan.md", name: "plan.md" }]
    });

    removeChatProjectDocument(configDir, created.id, "library/plan/plan.md");

    expect(getChatProject(configDir, created.id)?.documents).toHaveLength(0);
    expect(readFileSync(kept, "utf-8")).toBe("# plan");
  });

  it("surfaces an observable cleanup error when the stored file cannot be deleted", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const stored = seedStoredDocument(configDir, created.id, created.workspaceRoot, "notes.txt");
    const documentsDir = path.dirname(stored);
    chmodSync(documentsDir, 0o555);
    try {
      const removed = removeChatProjectDocument(configDir, created.id, "documents/notes.txt");
      expect(removed.success).toBe(true);
      expect(removed.fileCleanupError).toMatch(/could not be deleted/u);
      expect(getChatProject(configDir, created.id)?.documents).toHaveLength(0);
    } finally {
      chmodSync(documentsDir, 0o755);
    }
  });

  it("appends grant-resolved read-only paths with de-dup and rejects missing paths", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const folder = path.join(configDir, "reference");
    mkdirSync(folder, { recursive: true });

    const attached = attachChatProjectReadOnlyPath(configDir, created.id, folder, "Reference");
    expect(attached.success).toBe(true);
    expect(attached.path).toBe(folder);
    const got = getChatProject(configDir, created.id);
    expect(got?.readOnlyPaths).toEqual([
      {
        id: expect.any(String),
        path: folder,
        label: "Reference",
        enabled: true,
        isDirectory: true,
        createdAt: expect.any(Number)
      }
    ]);

    // De-dupe by resolved path.
    expect(attachChatProjectReadOnlyPath(configDir, created.id, folder)).toEqual({
      success: true,
      path: folder
    });
    expect(getChatProject(configDir, created.id)?.readOnlyPaths).toHaveLength(1);

    expect(attachChatProjectReadOnlyPath(configDir, created.id, "/missing/elsewhere")).toEqual({
      success: false,
      error: "path not found"
    });
  });
});

describe("design projects", () => {
  function stagePack(): string {
    const dir = tempConfig();
    writeFileSync(
      path.join(dir, "index.json"),
      JSON.stringify({
        outputTypes: { deck: { skill: "design-deck" }, app_mockup: { skill: "design-app-mockup" } },
        templates: [
          { id: "mobile-app", outputType: "app_mockup", skill: "design-app-mockup", guide: "g" }
        ],
        designSystems: [{ id: "minimal" }, { id: "editorial" }]
      })
    );
    for (const id of ["minimal", "editorial"]) {
      mkdirSync(path.join(dir, "design-systems", id), { recursive: true });
      writeFileSync(path.join(dir, "design-systems", id, "DESIGN.md"), `# ${id}\n`);
    }
    return dir;
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts the first chat on the template's example, and only when the pack has one", () => {
    const pack = stagePack();
    const index = JSON.parse(readFileSync(path.join(pack, "index.json"), "utf8"));
    index.templates.push({
      id: "with-page",
      outputType: "app_mockup",
      skill: "design-app-mockup",
      guide: "g",
      example: "templates/with-page/example.html"
    });
    writeFileSync(path.join(pack, "index.json"), JSON.stringify(index));
    const folder = path.join(pack, "skills", "design-app-mockup", "templates", "with-page");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "example.html"), "<title>Screen</title>");
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", pack);
    const configDir = tempConfig();

    const seeded = createChatProject(configDir, {
      name: "Seeded",
      design: { outputType: "app_mockup", template: "with-page" }
    });
    const record = readChatProjectIndex(configDir).projects.find((p) => p.id === seeded.id)!;
    expect(record.seedSessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      readFileSync(
        path.join(
          seeded.workspaceRoot,
          "chats",
          record.seedSessionId!,
          "artifacts",
          "with-page",
          "with-page.html"
        ),
        "utf8"
      )
    ).toBe("<title>Screen</title>");

    const bare = createChatProject(configDir, {
      name: "Bare",
      design: { outputType: "app_mockup", template: "mobile-app" }
    });
    expect(
      readChatProjectIndex(configDir).projects.find((p) => p.id === bare.id)?.seedSessionId
    ).toBeUndefined();
  });

  it("stores the design fact, copies DESIGN.md and swaps it on an explicit change", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempConfig();
    const created = createChatProject(configDir, {
      name: "Fitness",
      design: { outputType: "app_mockup", template: "mobile-app", designSystem: "minimal" }
    });
    // The user's own pick: a design folder's system never replaces it.
    expect(created.design).toEqual({
      outputType: "app_mockup",
      template: "mobile-app",
      designSystem: "minimal",
      ownDesignSystem: true
    });
    const designMd = path.join(created.workspaceRoot, "DESIGN.md");
    expect(readFileSync(designMd, "utf8")).toBe("# minimal\n");
    expect(getChatProject(configDir, created.id)?.design?.template).toBe("mobile-app");
    expect(listChatProjects(configDir).find((p) => p.id === created.id)?.design?.outputType).toBe(
      "app_mockup"
    );

    writeFileSync(designMd, "user edits");
    updateChatProject(configDir, { id: created.id, name: "Renamed" });
    expect(readFileSync(designMd, "utf8")).toBe("user edits");
    updateChatProject(configDir, {
      id: created.id,
      design: { outputType: "app_mockup", template: "mobile-app", designSystem: "editorial" }
    });
    expect(readFileSync(designMd, "utf8")).toBe("# editorial\n");
  });

  it("copies a library system into a new project and names it by title", async () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempConfig();
    // A client cannot claim an import.
    expect(
      createChatProject(configDir, {
        name: "Claim",
        design: { outputType: "deck", designSystem: "minimal", importedDesignSystem: "Fake" }
      }).design
    ).toEqual({ outputType: "deck", designSystem: "minimal", ownDesignSystem: true });

    const source = tempConfig();
    writeFileSync(path.join(source, "DESIGN.md"), "# Acme Brand\n\nInk `#2b2118`.\n");
    writeFileSync(path.join(source, "tokens.css"), ":root { --ink: #2b2118; }");
    const imported = await importDesignSystemToLibrary(source, designSystemLibraryDir(configDir));
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.system.id).toBe("acme-brand");

    const created = createChatProject(configDir, {
      name: "Brand site",
      design: { outputType: "deck", designSystem: "acme-brand" }
    });
    expect(created.design).toEqual({
      outputType: "deck",
      importedDesignSystem: "Acme Brand",
      ownDesignSystem: true
    });
    expect(readFileSync(path.join(created.workspaceRoot, "DESIGN.md"), "utf8")).toContain(
      "Acme Brand"
    );
    expect(existsSync(path.join(created.workspaceRoot, "design-system", "tokens.css"))).toBe(true);

    // A client that sends the fact it knows (no import field) keeps the import.
    updateChatProject(configDir, { id: created.id, design: { outputType: "deck" } });
    expect(getChatProject(configDir, created.id)?.design?.importedDesignSystem).toBe("Acme Brand");
    // Picking a pack system replaces it: DESIGN.md, files and fact.
    const swapped = updateChatProject(configDir, {
      id: created.id,
      design: { outputType: "deck", designSystem: "editorial" }
    });
    expect(swapped?.design).toEqual({
      outputType: "deck",
      designSystem: "editorial",
      ownDesignSystem: true
    });
    expect(existsSync(path.join(created.workspaceRoot, "design-system"))).toBe(false);
    // And a library system chosen later replaces the pack one again.
    const back = updateChatProject(configDir, {
      id: created.id,
      design: { outputType: "deck", designSystem: "acme-brand" }
    });
    expect(back?.design).toEqual({
      outputType: "deck",
      importedDesignSystem: "Acme Brand",
      ownDesignSystem: true
    });
    expect(existsSync(path.join(created.workspaceRoot, "design-system", "tokens.css"))).toBe(true);
  });

  it("refuses a design system that is neither in the pack nor in the library", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    expect(() =>
      createChatProject(tempConfig(), {
        name: "D",
        design: { outputType: "deck", designSystem: "gone" }
      })
    ).toThrow(/unknown design system: gone/);
  });

  it("refuses a template of another output type", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    expect(() =>
      createChatProject(tempConfig(), {
        name: "Deck",
        design: { outputType: "deck", template: "mobile-app" }
      })
    ).toThrow(/not deck/);
    expect(() =>
      createChatProject(tempConfig(), { name: "X", design: { outputType: "poster" } })
    ).toThrow(/outputType/);
  });

  it("leaves plain chat projects without a design fact", () => {
    const configDir = tempConfig();
    expect(createChatProject(configDir, { name: "Plain" }).design).toBeUndefined();
  });

  it("drops only the named read-only entry and leaves the folder alone", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Alpha" });
    const first = path.join(configDir, "first");
    const second = path.join(configDir, "second");
    mkdirSync(first, { recursive: true });
    mkdirSync(second, { recursive: true });
    attachChatProjectReadOnlyPath(configDir, created.id, first);
    attachChatProjectReadOnlyPath(configDir, created.id, second);

    expect(removeChatProjectReadOnlyPath(configDir, created.id, first)).toEqual({ success: true });
    const kept = getChatProject(configDir, created.id)?.readOnlyPaths as Array<{ path: string }>;
    expect(kept.map((entry) => entry.path)).toEqual([second]);
    expect(existsSync(first)).toBe(true);

    expect(removeChatProjectReadOnlyPath(configDir, created.id, first)).toEqual({
      success: false,
      error: "path not listed"
    });
    expect(removeChatProjectReadOnlyPath(configDir, "missing", second)).toEqual({
      success: false,
      error: "project not found"
    });
  });
});
