import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  loadProjectInstructions,
  clearProjectInstructionsCache
} from "../../project-instructions.js";
import { CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS } from "../chat-project-limits.js";
import type { KnowledgeIndex } from "../../../project-knowledge/project-knowledge-index-types.js";
import { runWithToolCallSignal } from "../../../utils/tool-call-context.js";
import { handleProjectKnowledgeTool } from "./project-knowledge-tool-handlers.js";
import { buildWorkspaceGrants } from "../../sandbox-roots.js";
import { makeTempDir } from "@mokun/core/test-support";

const SESSION = "535d7a79-1e70-42e9-9424-50604888a519";

describe("save_project_document", () => {
  async function chatProject(documents: unknown[] = []) {
    const project = await makeTempDir("mokun-pk-project-");
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ name: "Test", documents }),
      "utf8"
    );
    return project;
  }
  const manifestOf = (project: string) =>
    JSON.parse(readFileSync(path.join(project, ".mokun-chat-project.json"), "utf8")) as {
      documents: Array<{ storedPath: string; ref?: string; name: string }>;
    };

  it("adds a chat artifact to the project's files, marked In context, from the chat session root", async () => {
    const project = await chatProject();
    // The tools run in the chat session root; the manifest belongs to the project.
    const sessionRoot = path.join(project, "chats", SESSION);
    const artifact = path.join(sessionRoot, "artifacts", "documents", "paper.docx");
    mkdirSync(path.dirname(artifact), { recursive: true });
    writeFileSync(artifact, "docx-bytes");

    const saved = JSON.parse(
      (await handleProjectKnowledgeTool(
        "save_project_document",
        { path: "artifacts/documents/paper.docx", name: "Paper" },
        { workspaceRoot: sessionRoot }
      ))!
    ) as { success: boolean; message: string; path: string };
    expect(saved.success).toBe(true);
    expect(saved.message).toContain("Paper");
    const [row] = manifestOf(project).documents;
    expect(row).toMatchObject({ name: "Paper", ref: "library/paper/paper.docx" });
    expect(readFileSync(path.join(project, "library", "paper", "paper.docx"), "utf8")).toBe(
      "docx-bytes"
    );
    // The chat's own copy stays; an agent's registration claims no user origin.
    expect(readFileSync(artifact, "utf8")).toBe("docx-bytes");
    expect(existsSync(path.join(project, "library", "paper", ".mokun", "added-by-user.json"))).toBe(
      false
    );
    const listed = JSON.parse(
      (await handleProjectKnowledgeTool(
        "list_project_documents",
        {},
        { workspaceRoot: sessionRoot }
      ))!
    ) as { documents: Array<{ name: string; ref?: string }> };
    expect(listed.documents).toMatchObject([{ name: "Paper", ref: "library/paper/paper.docx" }]);
  });

  it("hands the write plane the file a new project document creates, before it exists", async () => {
    const project = await chatProject();
    const sessionRoot = path.join(project, "chats", SESSION);
    mkdirSync(path.join(sessionRoot, "artifacts"), { recursive: true });
    writeFileSync(path.join(sessionRoot, "artifacts", "notes.md"), "Notiz\n");
    const captured: Array<{ abs: string; existed: boolean }> = [];
    const saved = JSON.parse(
      (await handleProjectKnowledgeTool(
        "save_project_document",
        { path: "artifacts/notes.md" },
        {
          workspaceRoot: sessionRoot,
          writeContext: {
            beforeWrite: (abs: string) => captured.push({ abs, existed: existsSync(abs) }),
            beforeProjectDocumentReplace: () => undefined
          }
        }
      ))!
    ) as { success: boolean };
    expect(saved.success).toBe(true);
    expect(captured).toEqual([
      { abs: path.join(project, "library", "notes", "notes.md"), existed: false }
    ]);
  });

  it("replaces the content of a document Mokun saved instead of adding a second copy", async () => {
    const project = await chatProject();
    const sessionRoot = path.join(project, "chats", SESSION);
    mkdirSync(path.join(sessionRoot, "artifacts"), { recursive: true });
    writeFileSync(path.join(sessionRoot, "artifacts", "wlan.md"), "Passwort: Ahorn17\n");
    const call = (args: Record<string, unknown>, writeContext?: unknown) =>
      handleProjectKnowledgeTool("save_project_document", args, {
        workspaceRoot: sessionRoot,
        ...(writeContext ? { writeContext } : {})
      } as Parameters<typeof handleProjectKnowledgeTool>[2]).then(
        (raw) => JSON.parse(raw!) as { success: boolean; error?: string; message?: string }
      );
    expect((await call({ path: "artifacts/wlan.md", name: "WLAN Gäste" })).success).toBe(true);

    writeFileSync(path.join(sessionRoot, "artifacts", "wlan-neu.md"), "Passwort: Ahorn18\n");
    const captured: string[] = [];
    const replaced = await call(
      { path: "artifacts/wlan-neu.md", replaces: "wlan gäste" },
      { beforeProjectDocumentReplace: (abs: string) => captured.push(abs) }
    );
    expect(replaced.success).toBe(true);
    expect(replaced.message).toContain("WLAN Gäste");
    expect(manifestOf(project).documents).toHaveLength(1);
    const file = path.join(project, "library", "wlan", "wlan.md");
    expect(readFileSync(file, "utf8")).toBe("Passwort: Ahorn18\n");
    expect(captured).toEqual([file]);

    const unknown = await call({ path: "artifacts/wlan-neu.md", replaces: "Router" });
    expect(unknown.error).toContain('"WLAN Gäste"');
    writeFileSync(path.join(sessionRoot, "artifacts", "wlan.docx"), "docx");
    const otherType = await call({ path: "artifacts/wlan.docx", replaces: "WLAN Gäste" });
    expect(otherType.success).toBe(false);
  });

  it("keeps a document the user added read-only for replaces", async () => {
    const project = await chatProject([
      { id: "u1", name: "Hausordnung", ref: "library/hausordnung/hausordnung.md" }
    ]);
    mkdirSync(path.join(project, "library", "hausordnung", ".mokun"), { recursive: true });
    writeFileSync(
      path.join(project, "library", "hausordnung", "hausordnung.md"),
      "Ruhe ab 22 Uhr\n"
    );
    writeFileSync(
      path.join(project, "library", "hausordnung", ".mokun", "added-by-user.json"),
      "{}"
    );
    const sessionRoot = path.join(project, "chats", SESSION);
    mkdirSync(path.join(sessionRoot, "artifacts"), { recursive: true });
    writeFileSync(path.join(sessionRoot, "artifacts", "neu.md"), "Ruhe ab 23 Uhr\n");
    const refused = JSON.parse(
      (await handleProjectKnowledgeTool(
        "save_project_document",
        { path: "artifacts/neu.md", replaces: "Hausordnung" },
        { workspaceRoot: sessionRoot }
      ))!
    ) as { success: boolean; error?: string };
    expect(refused.success).toBe(false);
    expect(refused.error).toContain("added by the user");
    expect(
      readFileSync(path.join(project, "library", "hausordnung", "hausordnung.md"), "utf8")
    ).toBe("Ruhe ab 22 Uhr\n");
  });

  it("only marks a file that already is a project file, and refuses a 51st document", async () => {
    const project = await chatProject();
    const sessionRoot = path.join(project, "chats", SESSION);
    mkdirSync(sessionRoot, { recursive: true });
    const kept = path.join(project, "library", "plan", "plan.md");
    mkdirSync(path.dirname(kept), { recursive: true });
    writeFileSync(kept, "# plan");

    const saved = JSON.parse(
      (await handleProjectKnowledgeTool(
        "save_project_document",
        { path: kept },
        {
          workspaceRoot: sessionRoot,
          grants: buildWorkspaceGrants({ projectLibrary: path.join(project, "library") })
        }
      ))!
    ) as { success: boolean; error?: string };

    expect(saved.success).toBe(true);
    expect(manifestOf(project).documents).toMatchObject([
      { ref: "library/plan/plan.md", name: "plan.md" }
    ]);
    expect(existsSync(path.join(project, "library", "plan-2"))).toBe(false);

    const full = await chatProject(
      Array.from({ length: 50 }, (_, index) => ({
        id: `d${index}`,
        storedPath: `documents/${index}.md`
      }))
    );
    const fullSession = path.join(full, "chats", SESSION);
    mkdirSync(path.join(fullSession, "artifacts"), { recursive: true });
    writeFileSync(path.join(fullSession, "artifacts", "x.md"), "x");
    const refused = JSON.parse(
      (await handleProjectKnowledgeTool(
        "save_project_document",
        { path: "artifacts/x.md" },
        { workspaceRoot: fullSession }
      ))!
    ) as { success: boolean; error?: string };
    expect(refused).toMatchObject({ success: false, error: expect.stringContaining("50") });
    expect(existsSync(path.join(full, "library"))).toBe(false);
  });
});

describe("update_project_instructions", () => {
  it("busts the instruction cache so Epoch sees the new body immediately", async () => {
    const root = await makeTempDir("mokun-pk-instr-");
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: "notes-abc", name: "Notes", instructions: "UNIQUE_OLD_INSTRUCTION" }),
      "utf8"
    );
    clearProjectInstructionsCache();
    expect(loadProjectInstructions(root).content).toContain("UNIQUE_OLD_INSTRUCTION");

    const updated = JSON.parse(
      (await handleProjectKnowledgeTool(
        "update_project_instructions",
        { instructions: "UNIQUE_NEW_INSTRUCTION" },
        { workspaceRoot: root }
      ))!
    ) as { success: boolean };
    expect(updated.success).toBe(true);
    expect(loadProjectInstructions(root).content).toContain("UNIQUE_NEW_INSTRUCTION");
    expect(loadProjectInstructions(root).content).not.toContain("UNIQUE_OLD_INSTRUCTION");
  });

  async function projectWith(instructions: string) {
    const root = await makeTempDir("mokun-pk-instr-");
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: "notes-abc", name: "Notes", instructions }),
      "utf8"
    );
    return root;
  }
  const manifestOf = (root: string) =>
    JSON.parse(readFileSync(path.join(root, ".mokun-chat-project.json"), "utf8")) as {
      instructions: string;
      instructionsPrevious?: { text: string; replacedAt: number };
    };

  it("keeps the replaced text as the one previous version", async () => {
    const root = await projectWith("First rule set.");
    const update = (instructions: string) =>
      handleProjectKnowledgeTool(
        "update_project_instructions",
        { instructions },
        { workspaceRoot: root }
      );
    await update("Second rule set.");
    expect(manifestOf(root).instructionsPrevious).toMatchObject({ text: "First rule set." });
    await update("Third rule set.");
    expect(manifestOf(root)).toMatchObject({
      instructions: "Third rule set.",
      instructionsPrevious: { text: "Second rule set." }
    });
  });

  it("refuses an over-long text instead of cutting it", async () => {
    const root = await projectWith("Keep me.");
    const long = `${"a".repeat(CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS)}NEVER delete the backups.`;
    const result = JSON.parse(
      (await handleProjectKnowledgeTool(
        "update_project_instructions",
        { instructions: long },
        { workspaceRoot: root }
      ))!
    ) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toContain(
      `25 characters over the ${CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS} limit`
    );
    expect(manifestOf(root).instructions).toBe("Keep me.");
  });
});

describe("search_project_knowledge refresh", () => {
  function stubIndex() {
    const syncs: Array<{ signal?: AbortSignal | undefined }> = [];
    const status = { fileCount: 0, chunkCount: 0, lastIndexedAt: null, lastError: null };
    const index = {
      sync: async (_sources: unknown, options: { signal?: AbortSignal } = {}) => {
        syncs.push(options);
        return status;
      },
      status: async () => status,
      search: async () => []
    } as unknown as KnowledgeIndex;
    return { index, syncs };
  }

  it("hands the running tool call's abort signal to the pass, so Stop reaches an index on another thread", async () => {
    const root = await makeTempDir("mokun-pk-refresh-");
    const { index, syncs } = stubIndex();
    const controller = new AbortController();

    await runWithToolCallSignal(controller.signal, () =>
      handleProjectKnowledgeTool(
        "search_project_knowledge",
        { query: "Kostenstelle", refresh: true },
        { workspaceRoot: root, projectKnowledgeIndex: index }
      )
    );
    expect(syncs[0]?.signal).toBe(controller.signal);
  });

  it("passes none outside a tool call", async () => {
    const root = await makeTempDir("mokun-pk-refresh-");
    const { index, syncs } = stubIndex();
    await handleProjectKnowledgeTool(
      "search_project_knowledge",
      { query: "Kostenstelle", refresh: true },
      { workspaceRoot: root, projectKnowledgeIndex: index }
    );
    expect(syncs[0]).toEqual({});
  });
});
