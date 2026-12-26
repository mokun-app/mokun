import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildChatWorkspaceSummary,
  classifyChatSession,
  isGenericChatWorkspace,
  chatFolderFacts,
  renderChatWorkspaceSummary,
  type ChatWorkspaceContext
} from "./chat-project-context.js";
import { slugifyChatName } from "./chat-name-slug.js";
import { hashWorkspace } from "../utils/canonical-path.js";
import { removeChatLibraryEntry } from "./library-remove.js";
import { setFileInContext } from "./project-documents.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let tempRoots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of tempRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
  tempRoots = [];
});

/** The model-facing summary of the context's own project. */
function summaryOf(context: ChatWorkspaceContext): string {
  return renderChatWorkspaceSummary(context, context.projectRoot);
}

function makeTempRoot(): string {
  const root = makeTempDirSync("mokun-chat-context-test-");
  tempRoots.push(root);
  return root;
}

describe("slugifyChatName", () => {
  it("slugs names in every script, ASCII unchanged", () => {
    expect(slugifyChatName("My Project 2", "x")).toBe("my-project-2");
    expect(slugifyChatName("Café Über", "x")).toBe("cafe-uber");
    expect(slugifyChatName("東京 計画", "x")).toBe("東京-計画");
    expect(slugifyChatName("Проект Альфа", "x")).toBe("проект-альфа");
    expect(slugifyChatName("परियोजना", "x")).toBe("परियोजना");
    expect(slugifyChatName("— !", "fallback")).toBe("fallback");
  });
});

describe("project files In context", () => {
  function projectWithFile() {
    const root = makeTempRoot();
    fs.writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: "notes-1", name: "Notes", documents: [] })
    );
    fs.mkdirSync(path.join(root, "library", "plan"), { recursive: true });
    fs.writeFileSync(path.join(root, "library", "plan", "plan.md"), "# Launch plan\nship in May");
    fs.mkdirSync(path.join(root, "documents"), { recursive: true });
    fs.writeFileSync(path.join(root, "documents", "old.txt"), "an older attached copy");
    return root;
  }
  const sourcePaths = (context: ChatWorkspaceContext) =>
    context.knowledgeSources.map((source) => source.path);

  it("reads a marked library file for the summary and the knowledge sources, and drops it when unmarked or deleted", async () => {
    const root = projectWithFile();
    const file = path.join(root, "library", "plan", "plan.md");
    expect(setFileInContext(root, "library/plan/plan.md", true).success).toBe(true);

    const marked = await buildChatWorkspaceSummary(root);
    expect(sourcePaths(marked)).toEqual([file]);
    expect(marked.tail.join("\n")).not.toContain("ship in May");
    expect(marked.tail.join("\n")).toContain(file);
    // The library is no copy: nothing was added to the project's documents folder grant.
    expect(marked.readOnlyRoots).toEqual([]);
    expect(marked.inContextFiles).toEqual([{ path: file, name: "plan.md" }]);

    setFileInContext(root, "library/plan/plan.md", false);
    const unmarked = await buildChatWorkspaceSummary(root);
    expect(unmarked.knowledgeSources).toEqual([]);
    expect(unmarked.inContextFiles).toEqual([]);
    expect(unmarked.tail.join("\n")).not.toContain("ship in May");

    setFileInContext(root, "library/plan/plan.md", true);
    removeChatLibraryEntry(root, "sess-1", "library/plan/plan.md");
    const deleted = await buildChatWorkspaceSummary(root);
    expect(deleted.knowledgeSources).toEqual([]);
    expect(
      JSON.parse(fs.readFileSync(path.join(root, ".mokun-chat-project.json"), "utf8")).documents
    ).toEqual([]);
  });

  it("ignores a marked file that is gone or whose path leaves the library, and still reads older copies", async () => {
    const root = projectWithFile();
    const outside = path.join(makeTempRoot(), "secret.md");
    fs.writeFileSync(outside, "secret");
    fs.symlinkSync(outside, path.join(root, "library", "plan", "link.md"));
    fs.writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({
        id: "notes-1",
        name: "Notes",
        documents: [
          {
            id: "a",
            name: "gone.md",
            storedPath: "library/plan/gone.md",
            ref: "library/plan/gone.md"
          },
          {
            id: "b",
            name: "link.md",
            storedPath: "library/plan/link.md",
            ref: "library/plan/link.md"
          },
          { id: "c", name: "old.txt", storedPath: "documents/old.txt" }
        ]
      })
    );

    const context = await buildChatWorkspaceSummary(root);

    expect(sourcePaths(context)).toEqual([path.join(root, "documents", "old.txt")]);
    expect(context.readOnlyRoots).toEqual([path.join(root, "documents")]);
    expect(context.tail.join("\n")).toContain(path.join(root, "documents", "old.txt"));
    expect(context.tail.join("\n")).not.toContain("an older attached copy");
    expect(context.tail.join("\n")).not.toContain("secret");
  });
});

describe("buildChatWorkspaceSummary", () => {
  it("builds memory scopes from attached project paths and narrow legacy parents", async () => {
    const workspaceRoot = makeTempRoot();
    const documentsRoot = path.join(workspaceRoot, "Dokumente");
    vi.spyOn(os, "homedir").mockReturnValue(workspaceRoot);
    const directProjectRoot = path.join(documentsRoot, "sample-app");
    const brainRoot = path.join(documentsRoot, "brain");
    const brainProjectRoot = path.join(brainRoot, "sample-app");
    fs.mkdirSync(directProjectRoot, { recursive: true });
    fs.mkdirSync(brainProjectRoot, { recursive: true });
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({
        name: "sample-app",
        readOnlyPaths: [
          { label: "sample-app", path: directProjectRoot, enabled: true },
          { label: "sample-app", path: brainProjectRoot, enabled: true }
        ]
      })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot);

    expect(context.memoryWorkspaceHashes).toContain(hashWorkspace(workspaceRoot));
    expect(context.memoryWorkspaceHashes).toContain(hashWorkspace(directProjectRoot));
    expect(context.memoryWorkspaceHashes).toContain(hashWorkspace(brainProjectRoot));
    expect(context.memoryWorkspaceHashes).toContain(hashWorkspace(brainRoot));
    expect(context.memoryWorkspaceHashes).not.toContain(hashWorkspace(documentsRoot));
  });

  it("names the chat session folder as the working directory — no project-level folder listings", async () => {
    const workspaceRoot = makeTempRoot();
    fs.mkdirSync(path.join(workspaceRoot, "artifacts", "other-chat"), { recursive: true });
    fs.mkdirSync(path.join(workspaceRoot, "uploads", "old-chat-slug"), { recursive: true });
    fs.mkdirSync(path.join(workspaceRoot, "chats", "sess-1", "artifacts", "this-chat"), {
      recursive: true
    });
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ name: "Isolated Artifacts" })
    );

    const summary = summaryOf(await buildChatWorkspaceSummary(workspaceRoot));

    expect(chatFolderFacts(workspaceRoot, "sess-1").root).toBe(
      path.join(workspaceRoot, "chats", "sess-1")
    );
    expect(summary).not.toContain("other-chat");
    expect(summary).not.toContain("old-chat-slug");
    expect(summary).not.toContain("Storage root");
    expect(summary).not.toContain("Preferred artifact folder");
    expect(summary).not.toContain("skill_output");
    expect(summary).not.toContain("media/");
    expect(summary.length).toBeLessThan(800);
    expect(summary).not.toContain("CITATIONS:");
    expect(summary).not.toContain("file:///");
  });

  it("renders the session folder of the session asked for", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ name: "Switching" })
    );
    const context = await buildChatWorkspaceSummary(workspaceRoot);
    expect(summaryOf(context)).not.toContain(path.join(workspaceRoot, "chats"));
    expect(chatFolderFacts(workspaceRoot, "sess-a").root).toBe(
      path.join(workspaceRoot, "chats", "sess-a")
    );
    expect(chatFolderFacts(workspaceRoot, "sess-b").root).toBe(
      path.join(workspaceRoot, "chats", "sess-b")
    );
  });

  it("lists the project library by absolute path once something was promoted", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ name: "Library" })
    );
    const context = await buildChatWorkspaceSummary(workspaceRoot);
    expect(summaryOf(context)).not.toContain("Project library");
    fs.mkdirSync(path.join(workspaceRoot, "library", "dashboard"), { recursive: true });
    expect(summaryOf(context)).toContain(`- ${path.join(workspaceRoot, "library")}/dashboard/`);
  });

  it("tells the chat where the files it kept now are, and only that chat", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ name: "Kept" })
    );
    const context = await buildChatWorkspaceSummary(workspaceRoot);
    const dashboard = path.join(workspaceRoot, "library", "dashboard");
    fs.mkdirSync(dashboard, { recursive: true });
    const chat = path.join(workspaceRoot, "chats", "sess-a");
    fs.mkdirSync(path.join(chat, ".mokun"), { recursive: true });
    fs.writeFileSync(
      path.join(chat, ".mokun", "kept.json"),
      JSON.stringify({
        version: 1,
        moves: [{ from: "artifacts/dash", to: "library/dashboard", kind: "dir", at: "" }]
      })
    );
    expect(chatFolderFacts(workspaceRoot, "sess-a").keptFiles).toEqual([
      expect.objectContaining({ from: "artifacts/dash/", abs: dashboard })
    ]);
    expect(chatFolderFacts(workspaceRoot, "sess-b").keptFiles).toEqual([]);
    expect(summaryOf(context)).not.toContain("artifacts/dash/");
    fs.rmSync(dashboard, { recursive: true });
    expect(chatFolderFacts(workspaceRoot, "sess-a").keptFiles).toEqual([]);
  });

  it("grants project documents read-only and names them absolutely", async () => {
    const workspaceRoot = makeTempRoot();
    fs.mkdirSync(path.join(workspaceRoot, "documents"), { recursive: true });
    fs.writeFileSync(path.join(workspaceRoot, "documents", "brief.txt"), "brief ".repeat(2_000));
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({
        name: "Docs",
        documents: [{ name: "brief.txt", storedPath: "documents/brief.txt" }]
      })
    );
    const context = await buildChatWorkspaceSummary(workspaceRoot);
    expect(context.readOnlyRoots).toContain(path.join(workspaceRoot, "documents"));
    expect(summaryOf(context)).toContain(path.join(workspaceRoot, "documents", "brief.txt"));
    expect(summaryOf(context)).toContain("brief.txt (");
    expect(summaryOf(context)).toContain("12 KB)");
    expect(summaryOf(context)).not.toContain("brief brief");
  });

  it("keeps memory enabled for real chat projects", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "my-project-a1b2c3", name: "My Project" })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot);

    expect(context.memoryEnabled).toBe(true);
    expect(context.memoryWorkspaceHashes.length).toBeGreaterThan(0);
    expect(summaryOf(context)).toContain("Memory: on.");
    expect(summaryOf(context)).toContain("[MOKUN_CHAT_PROJECT_HISTORY]");
    expect(summaryOf(context)).toContain("[MOKUN_CHAT_PROJECT_MANIFEST]");
    expect(summaryOf(context)).not.toContain("search_project_knowledge first");
  });

  it("declares no project manifest for a chat folder without one", async () => {
    const context = await buildChatWorkspaceSummary(makeTempRoot());

    expect(context.hasProjectManifest).toBe(false);
    expect(summaryOf(context)).not.toContain("[MOKUN_CHAT_PROJECT_MANIFEST]");
  });

  it("includes linked project memory scopes from the manifest", async () => {
    const configDir = makeTempRoot();
    const workspaceRoot = path.join(configDir, "Chat Projects", "Projects", "alpha-111");
    const linkedRoot = path.join(configDir, "Chat Projects", "Projects", "beta-222");
    fs.mkdirSync(workspaceRoot, { recursive: true });
    fs.mkdirSync(linkedRoot, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, "Chat Projects", "index.json"),
      JSON.stringify({
        projects: [
          { id: "alpha-111", name: "Alpha", rootPath: workspaceRoot },
          { id: "beta-222", name: "Beta", rootPath: linkedRoot }
        ]
      })
    );
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({
        id: "alpha-111",
        name: "Alpha",
        memoryLinks: ["beta-222"]
      })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot, configDir);

    expect(context.memoryWorkspaceHashes).toContain(hashWorkspace(linkedRoot));
    expect(context.memoryWorkspaceLabels[hashWorkspace(linkedRoot)]).toBe("Beta");
    expect(summaryOf(context)).toContain("Linked project memories (read-only): Beta");
  });

  it("disables memory for the generic default-chat workspace", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "default-chat", name: "Mokun Chat" })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot);

    expect(context.memoryEnabled).toBe(false);
    expect(context.memoryWorkspaceHashes).toEqual([]);
    expect(context.memoryWorkspaceLabels).toEqual({});
    expect(summaryOf(context)).toContain("Memory: off.");
    expect(summaryOf(context)).not.toContain("[MOKUN_CHAT_PROJECT_HISTORY]");
    expect(summaryOf(context)).not.toContain("extract_memory");
    expect(summaryOf(context)).not.toContain("suggest creating a dedicated project");
  });

  it("turns memory on in the default-chat workspace once the runtime's gate says so", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "default-chat", name: "Mokun Chat" })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot, undefined, {
      memoryEnabled: true
    });

    expect(context.memoryEnabled).toBe(true);
    expect(context.memoryWorkspaceHashes.length).toBeGreaterThan(0);
    expect(summaryOf(context)).toContain("Memory: on.");
  });

  it("does not paste manifest instructions into the env summary", async () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({
        id: "notes-abc",
        name: "Notes",
        instructions: "UNIQUE_MANIFEST_INSTRUCTION_BODY never dump this in env"
      })
    );

    const context = await buildChatWorkspaceSummary(workspaceRoot);

    expect(summaryOf(context)).not.toContain("UNIQUE_MANIFEST_INSTRUCTION_BODY");
    expect(summaryOf(context)).not.toContain(
      "PROJECT INSTRUCTIONS (user-authored for this project"
    );
  });
});

describe("isGenericChatWorkspace", () => {
  it("detects the default chat by manifest id", () => {
    const workspaceRoot = makeTempRoot();
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "default-chat", name: "Mokun Chat" })
    );
    expect(isGenericChatWorkspace(workspaceRoot)).toBe(true);
  });

  it("treats manifests with a real project id as non-generic even under Chat Workspace", () => {
    const configDir = makeTempRoot();
    const workspaceRoot = path.join(configDir, "Chat Workspace");
    fs.mkdirSync(workspaceRoot, { recursive: true });
    fs.writeFileSync(
      path.join(workspaceRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "notes-abc123", name: "Notes" })
    );
    expect(isGenericChatWorkspace(workspaceRoot, configDir)).toBe(false);
  });

  it("falls back to the Chat Workspace path when no manifest id exists", () => {
    const configDir = makeTempRoot();
    const workspaceRoot = path.join(configDir, "Chat Workspace");
    fs.mkdirSync(workspaceRoot, { recursive: true });
    expect(isGenericChatWorkspace(workspaceRoot, configDir)).toBe(true);

    const projectRoot = path.join(configDir, "Chat Projects", "Projects", "notes");
    fs.mkdirSync(projectRoot, { recursive: true });
    expect(isGenericChatWorkspace(projectRoot, configDir)).toBe(false);
  });
});

describe("classifyChatSession", () => {
  it("maps the generic Chat Workspace to Mokun Chat / default-chat", () => {
    const configDir = makeTempRoot();
    const workspaceRoot = path.join(configDir, "Chat Workspace");
    fs.mkdirSync(workspaceRoot, { recursive: true });
    expect(classifyChatSession(workspaceRoot, configDir)).toEqual({
      kind: "chat",
      projectId: "default-chat",
      projectName: "Mokun Chat"
    });
  });

  it("reads a chat that has no workspace yet as the generic Mokun Chat", () => {
    const configDir = makeTempRoot();
    expect(classifyChatSession(undefined, configDir)).toEqual({
      kind: "chat",
      projectId: "default-chat",
      projectName: "Mokun Chat"
    });
  });

  it("resolves a real chat project's friendly name + id from its manifest", () => {
    const configDir = makeTempRoot();
    const projectRoot = path.join(configDir, "Chat Projects", "Projects", "my-notes");
    fs.mkdirSync(projectRoot, { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, ".mokun-chat-project.json"),
      JSON.stringify({ id: "notes-abc123", name: "My Notes" })
    );
    expect(classifyChatSession(projectRoot, configDir)).toEqual({
      kind: "chat",
      projectId: "notes-abc123",
      projectName: "My Notes"
    });
  });

  it("falls back to the folder name for a manifest-less chat project", () => {
    const configDir = makeTempRoot();
    const projectRoot = path.join(configDir, "Chat Projects", "Projects", "research");
    fs.mkdirSync(projectRoot, { recursive: true });
    const result = classifyChatSession(projectRoot, configDir);
    expect(result.kind).toBe("chat");
    expect(result.projectName).toBe("research");
  });

  it("classifies an arbitrary repo root as code, keyed by its workspace hash", () => {
    const configDir = makeTempRoot();
    const repoRoot = makeTempRoot();
    const result = classifyChatSession(repoRoot, configDir);
    expect(result.kind).toBe("code");
    expect(result.projectId).toBe(hashWorkspace(repoRoot));
    expect(result.projectName).toBe(path.basename(repoRoot));
  });
});
