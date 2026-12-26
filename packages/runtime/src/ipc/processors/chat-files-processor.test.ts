import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { artifactCommentsPath } from "../../chat/artifact-comments.js";
import { loadCopiesIndex } from "../../chat/artifact-copies-index.js";
import { listChatFiles } from "../../chat/chat-files.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { writeUnitLineage } from "../../design/design-unit-copy.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleChatFilesAction } from "./chat-files-processor.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const OTHER_SESSION = "99999999-2222-4333-8444-555555555555";

describe("comment pin writes", () => {
  it("reach clients through the workspace revision; refused writes do not", async () => {
    const root = makeTempDirSync("mokun-pins-revision-");
    const page = path.join(chatSessionRoot(root, SESSION), "artifacts", "a", "index.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<html><body><h1>Hi</h1></body></html>");
    const notifyWorkspaceFilesChanged = vi.fn();
    const deps = {
      resolveChatProjectRoots: () => [root],
      notifyWorkspaceFilesChanged
    } as unknown as IpcServerDeps;
    const update = (baseRevision: number) =>
      handleChatFilesAction({ deps }, "updateArtifactComments", {
        sessionId: SESSION,
        path: "artifacts/a/index.html",
        baseRevision,
        ops: [
          {
            op: "add",
            text: "bigger",
            anchor: {
              selector: "h1",
              label: "h1 · Hi",
              rect: { x: 0, y: 0, width: 10, height: 10 },
              viewport: { width: 100, height: 100 }
            }
          }
        ]
      });

    expect(await update(0)).toMatchObject({ result: { success: true, revision: 1 } });
    expect(notifyWorkspaceFilesChanged).toHaveBeenCalledWith([artifactCommentsPath(page)]);
    expect(await update(0)).toMatchObject({ result: { success: false, conflict: true } });
    expect(notifyWorkspaceFilesChanged).toHaveBeenCalledTimes(1);
  });
});

describe("listProjectArtifacts", () => {
  const OTHER = "99999999-2222-4333-8444-555555555555";

  function twoProjects() {
    const first = makeTempDirSync("mokun-library-a-");
    const second = makeTempDirSync("mokun-library-b-");
    const write = (file: string) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, "x");
    };
    write(path.join(chatSessionRoot(first, SESSION), "artifacts", "a", "a.html"));
    write(path.join(chatSessionRoot(second, OTHER), "artifacts", "b.docx"));
    const deps = {
      workspaceRoot: first,
      listProjects: () => [
        { id: "first", name: "First", workspaceRoot: first },
        { id: "second", name: "Second", workspaceRoot: second }
      ],
      listAllSessions: () => [{ id: SESSION, title: " Quarterly ", updatedAt: 1, messageCount: 2 }]
    } as unknown as IpcServerDeps;
    return { first, second, deps };
  }

  it("lists the served project by default, a named one, or every project", async () => {
    const { deps } = twoProjects();
    const served = await handleChatFilesAction({ deps }, "listProjectArtifacts", {});
    expect(served).toMatchObject({
      handled: true,
      result: {
        success: true,
        scope: "project",
        projects: [{ id: "first", name: "First" }],
        entries: [
          {
            path: "artifacts/a/a.html",
            projectId: "first",
            sessionId: SESSION,
            sessionTitle: "Quarterly"
          }
        ],
        truncated: false
      }
    });

    const named = await handleChatFilesAction({ deps }, "listProjectArtifacts", {
      projectId: "second"
    });
    const namedEntries = (named as { result: { entries: Array<Record<string, unknown>> } }).result
      .entries;
    expect(namedEntries).toHaveLength(1);
    expect(namedEntries[0]).toMatchObject({ path: "artifacts/b.docx", sessionId: OTHER });
    expect(namedEntries[0]).not.toHaveProperty("sessionTitle");

    const all = await handleChatFilesAction({ deps }, "listProjectArtifacts", { scope: "all" });
    const allResult = (all as { result: { entries: unknown[]; projects: unknown[] } }).result;
    expect(allResult.entries).toHaveLength(2);
    expect(allResult.projects).toHaveLength(2);
  });

  it("leaves designs out of the all-projects listing", async () => {
    const { first, second } = twoProjects();
    const loose = makeTempDirSync("mokun-library-design-");
    mkdirSync(path.join(chatSessionRoot(loose, SESSION), "artifacts"), { recursive: true });
    writeFileSync(path.join(chatSessionRoot(loose, SESSION), "artifacts", "poster.html"), "x");
    const deps = {
      workspaceRoot: first,
      listProjects: () => [
        { id: "first", name: "First", workspaceRoot: first },
        { id: "second", name: "Second", workspaceRoot: second },
        {
          id: "poster",
          name: "Poster",
          workspaceRoot: loose,
          design: { outputType: "prototype" }
        }
      ]
    } as unknown as IpcServerDeps;
    const all = await handleChatFilesAction({ deps }, "listProjectArtifacts", { scope: "all" });
    const result = (all as { result: { projects: Array<{ id: string }> } }).result;
    expect(result.projects.map((project) => project.id)).toEqual(["first", "second"]);
  });

  it("fails for an unknown project and outside chat mode", async () => {
    const { deps } = twoProjects();
    expect(
      await handleChatFilesAction({ deps }, "listProjectArtifacts", { projectId: "nope" })
    ).toMatchObject({ result: { success: false } });
    expect(
      await handleChatFilesAction(
        { deps: { workspaceRoot: "/tmp" } as unknown as IpcServerDeps },
        "listProjectArtifacts",
        {}
      )
    ).toMatchObject({ result: { success: false } });
  });
});

describe("getDesignDeckNotes", () => {
  function deckChat() {
    const root = makeTempDirSync("mokun-deck-notes-ipc-");
    const folder = path.join(chatSessionRoot(root, SESSION), "artifacts", "talk");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, "talk.html"),
      `<body><div data-deck><section data-slide><h1>Opening</h1><aside data-notes>Say hello.</aside></section><section data-slide><h2>Plan</h2></section></div></body>`
    );
    writeFileSync(path.join(folder, "plain.html"), "<body><h1>Not a deck</h1></body>");
    const deps = { resolveChatProjectRoots: () => [root] } as unknown as IpcServerDeps;
    const call = (page: string) =>
      handleChatFilesAction({ deps }, "getDesignDeckNotes", { sessionId: SESSION, path: page });
    return { call };
  }

  it("answers the slides of a deck page and none for a plain page", async () => {
    const { call } = deckChat();
    expect(await call("artifacts/talk/talk.html")).toMatchObject({
      handled: true,
      result: {
        success: true,
        slides: [
          {
            index: 0,
            title: "Opening",
            notes: "Say hello.",
            selector: "body > div > section:nth-of-type(1)"
          },
          {
            index: 1,
            title: "Plan",
            notes: "",
            selector: "body > div > section:nth-of-type(2)"
          }
        ]
      }
    });
    expect(await call("artifacts/talk/plain.html")).toMatchObject({
      result: { success: true, slides: [] }
    });
  });

  it("fails with a typed code for a missing page and a non-HTML path", async () => {
    const { call } = deckChat();
    expect(await call("artifacts/talk/missing.html")).toMatchObject({
      result: { success: false, code: "page_not_found" }
    });
    expect(await call("artifacts/talk/notes.txt")).toMatchObject({
      result: { success: false, code: "invalid_params" }
    });
  });
});

describe("design page methods", () => {
  it("answer typed failures for a non-HTML path, a refused pin write and an unreadable page", async () => {
    const root = makeTempDirSync("mokun-design-page-methods-");
    const page = path.join(chatSessionRoot(root, SESSION), "artifacts", "a", "index.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<html><body><h1>Hi</h1></body></html>");
    const deps = { resolveChatProjectRoots: () => [root] } as unknown as IpcServerDeps;
    const call = (method: string, file: string, extra: Record<string, unknown> = {}) =>
      handleChatFilesAction({ deps }, method, { sessionId: SESSION, path: file, ...extra });

    for (const method of [
      "getDesignPageTokens",
      "getDesignPageThumbnail",
      "getDesignDeckThumbnail",
      "listArtifactComments",
      "updateArtifactComments"
    ]) {
      expect(await call(method, "artifacts/a/notes.txt")).toMatchObject({
        result: { success: false, code: "invalid_params" }
      });
    }
    expect(
      await call("updateArtifactComments", "artifacts/a/index.html", {
        baseRevision: 0,
        ops: [{ op: "add", text: "x", anchor: { selector: "" } }]
      })
    ).toMatchObject({
      result: { success: false, conflict: false, code: "comment_no_anchor", revision: 0 }
    });
  });
});

describe("disconnectArtifactCopy", () => {
  it("cuts a copy's lineage and its index entry, keeps its files, refuses a page that is no copy", async () => {
    const root = makeTempDirSync("mokun-disconnect-");
    const source = makeTempDirSync("mokun-disconnect-source-");
    const sourceSession = chatSessionRoot(source, OTHER_SESSION);
    const unit = path.join(chatSessionRoot(root, SESSION), "artifacts", "landing");
    const original = path.join(sourceSession, "artifacts", "landing", "index.html");
    mkdirSync(path.dirname(original), { recursive: true });
    writeFileSync(original, "<h1>x</h1>");
    mkdirSync(unit, { recursive: true });
    writeFileSync(path.join(unit, "index.html"), "<h1>x</h1>");
    writeUnitLineage(sourceSession, "artifacts/landing", unit, {
      source: { kind: "chat", sessionId: OTHER_SESSION, ref: "artifacts/landing" },
      target: { kind: "design", sessionId: SESSION, ref: "artifacts/landing" }
    });
    const deps = { resolveChatProjectRoots: () => [root] } as unknown as IpcServerDeps;
    const disconnect = (ref: string) =>
      handleChatFilesAction({ deps }, "disconnectArtifactCopy", { sessionId: SESSION, ref });

    expect(listChatFiles(root, SESSION).entries[0]?.lineage).toBeDefined();
    expect(loadCopiesIndex().ofCopy(unit)).toBeDefined();
    expect(await disconnect("artifacts/landing/index.html")).toMatchObject({
      result: { success: true }
    });
    expect(listChatFiles(root, SESSION).entries[0]?.lineage).toBeUndefined();
    expect(loadCopiesIndex().ofCopy(unit)).toBeUndefined();
    expect(existsSync(path.join(unit, "index.html"))).toBe(true);
    expect(await disconnect("artifacts/landing/index.html")).toMatchObject({
      result: { success: false }
    });
  });
});
