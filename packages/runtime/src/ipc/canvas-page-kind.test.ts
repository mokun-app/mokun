import { mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";
import { canvasPage, canvasPageKindAnswer } from "./canvas-page-kind.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

const canvasPageKind = (deps: IpcServerDeps, sessionId: string, ref: string) =>
  canvasPage(deps, sessionId, ref)?.kind ?? null;

const SESSION = "11111111-2222-4333-8444-555555555555";
const PAGE = "<!doctype html><html><body><h1>Hi</h1></body></html>";

const routeRef = (abs: string): string => `@fs${abs.split(path.sep).join("/")}`;

function write(file: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, PAGE);
  return file;
}

describe("canvasPageKind in a code session", () => {
  function setup() {
    const worktree = realpathSync(makeTempDirSync("mokun-kind-wt-"));
    const mockup = write(path.join(worktree, ".mokun", "mockups", "home", "index.html"));
    const repoPage = write(path.join(worktree, "docs", "guide.html"));
    const hidden = write(path.join(worktree, ".mokun", "mockups", "home", ".draft.html"));
    const deps = {
      store: { getState: () => ({ sessionId: SESSION }) },
      agentController: { workspaceRoot: worktree },
      workspaceRoot: worktree,
      getPreviewRoots: () => [worktree]
    } as unknown as IpcServerDeps;
    return { worktree, mockup, repoPage, hidden, deps };
  }

  it("names a mockup of the workspace by its route path or its workspace path", () => {
    const { mockup, deps } = setup();
    expect(canvasPageKind(deps, SESSION, routeRef(mockup))).toBe("code.mockup");
    expect(canvasPageKind(deps, SESSION, ".mokun/mockups/home/index.html")).toBe("code.mockup");
  });

  it("names any other granted HTML page of the workspace a repo page", () => {
    const { repoPage, deps } = setup();
    expect(canvasPageKind(deps, SESSION, routeRef(repoPage))).toBe("repo.page");
    expect(canvasPageKind(deps, SESSION, repoPage)).toBe("repo.page");
  });

  it("names no page the preview route would refuse", () => {
    const { worktree, hidden, deps } = setup();
    const outside = write(path.join(makeTempDirSync("mokun-kind-out-"), "x.html"));
    for (const ref of [
      routeRef(hidden),
      routeRef(outside),
      routeRef(path.join(worktree, "none.html")),
      "@fs/relative.html",
      "notes.html",
      routeRef(path.join(worktree, ".env"))
    ]) {
      expect(canvasPageKind(deps, SESSION, ref)).toBeNull();
    }
  });

  it("names a granted PowerPoint file of the workspace an office file, and no other file", () => {
    const { worktree, deps } = setup();
    const deck = path.join(worktree, "docs", "review.pptx");
    mkdirSync(path.dirname(deck), { recursive: true });
    writeFileSync(deck, "deck");
    expect(canvasPageKind(deps, SESSION, routeRef(deck))).toBe("office.file");
    expect(
      canvasPageKind(deps, SESSION, routeRef(path.join(worktree, "docs", "none.pptx")))
    ).toBeNull();
    expect(canvasPageKind(deps, SESSION, routeRef(path.join(worktree, ".env.pptx")))).toBeNull();
    expect(canvasPageKindAnswer(deps, { ref: routeRef(deck) })).toEqual({
      handled: true,
      result: { success: true, kind: "office.file", modifiedAtMs: statSync(deck).mtimeMs }
    });
  });

  it("answers typed failures on the wire", () => {
    const { repoPage, worktree, deps } = setup();
    expect(canvasPageKindAnswer(deps, { ref: routeRef(repoPage) })).toEqual({
      handled: true,
      result: { success: true, kind: "repo.page", modifiedAtMs: statSync(repoPage).mtimeMs }
    });
    expect(canvasPageKindAnswer(deps, { ref: routeRef(path.join(worktree, "a.txt")) })).toEqual({
      handled: true,
      result: expect.objectContaining({ success: false, code: "invalid_params" })
    });
    expect(canvasPageKindAnswer(deps, { ref: routeRef(path.join(worktree, "none.html")) })).toEqual(
      { handled: true, result: expect.objectContaining({ success: false, code: "page_not_found" }) }
    );
  });
});

describe("canvasPageKind in a chat session", () => {
  function setup() {
    const project = realpathSync(makeTempDirSync("mokun-kind-chat-"));
    const sessionRoot = chatSessionRoot(project, SESSION);
    write(path.join(sessionRoot, "artifacts", "home", "index.html"));
    write(path.join(chatProjectLibraryRoot(project), "home", "index.html"));
    const deps = {
      store: { getState: () => ({ sessionId: SESSION }) },
      resolveChatProjectRoots: () => [project],
      workspaceRoot: project,
      getPreviewRoots: () => [project]
    } as unknown as IpcServerDeps;
    return { project, sessionRoot, deps };
  }

  it("names an artifacts page a chat page and a library page a design page", () => {
    const { deps } = setup();
    expect(canvasPageKind(deps, SESSION, "artifacts/home/index.html")).toBe("chat.page");
    expect(canvasPageKind(deps, SESSION, "library/home/index.html")).toBe("design.page");
    expect(canvasPageKind(deps, SESSION, "artifacts/home/none.html")).toBeNull();
  });

  it("names a PowerPoint file of the chat or its library an office file", () => {
    const { project, sessionRoot, deps } = setup();
    write(path.join(sessionRoot, "artifacts", "review", "deck.pptx"));
    write(path.join(chatProjectLibraryRoot(project), "deck.pptx"));
    expect(canvasPageKind(deps, SESSION, "artifacts/review/deck.pptx")).toBe("office.file");
    expect(canvasPageKind(deps, SESSION, "library/deck.pptx")).toBe("office.file");
    expect(canvasPageKind(deps, SESSION, "artifacts/review/none.pptx")).toBeNull();
    expect(canvasPageKind(deps, SESSION, "artifacts/review/deck.potx")).toBeNull();
  });

  it("does not take a mockup path of the chat's folder for a code mockup", () => {
    const { sessionRoot, deps } = setup();
    const mockup = write(path.join(sessionRoot, ".mokun", "mockups", "x", "y.html"));
    expect(canvasPageKind(deps, SESSION, routeRef(mockup))).not.toBe("code.mockup");
  });
});
