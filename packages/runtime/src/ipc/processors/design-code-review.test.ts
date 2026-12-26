/**
 * The Canvas review of a code session's mockup pages: pins, versions, frames
 * and the refusals around them (`design-code-page.ts`, `resolveReviewPage`).
 */

import fs, { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { artifactCommentsPath } from "../../chat/artifact-comments.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleChatFilesAction } from "./chat-files-processor.js";
import { handleDesignRequestAction } from "./design-request-processor.js";
import { handleDesignPageHistoryAction } from "./design-page-history.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const MOCKUP = ".mokun/mockups/home/index.html";
const PAGE = "<!doctype html><html><head><title>Home</title></head><body><h1>Hi</h1></body></html>";

const routeRef = (abs: string): string => `@fs${abs.split(path.sep).join("/")}`;

function setup() {
  const repo = fs.realpathSync(makeTempDirSync("mokun-code-review-"));
  const worktree = fs.realpathSync(makeTempDirSync("mokun-code-review-wt-"));
  const page = path.join(worktree, MOCKUP);
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, PAGE);
  writeFileSync(path.join(worktree, "notes.html"), PAGE);
  writeFileSync(path.join(worktree, ".env"), "KEY=1");
  const manager = new CheckpointManager(worktree, SESSION);
  const state = { sessionId: SESSION, generating: false };
  const deps = {
    store: { getState: () => state },
    agentController: { workspaceRoot: worktree, recordDesignMoment: vi.fn() },
    workspaceRoot: repo,
    getPreviewRoots: () => [repo, worktree],
    checkpointManager: manager,
    notifyWorkspaceFilesChanged: vi.fn()
  } as unknown as IpcServerDeps;
  const files = async (method: string, params: Record<string, unknown>) => {
    const outcome = await handleChatFilesAction({ deps }, method, {
      sessionId: SESSION,
      ...params
    });
    return outcome.handled ? (outcome.result as Record<string, unknown>) : {};
  };
  const design = async (method: string, params: unknown) => {
    const outcome = await handleDesignRequestAction({ deps }, method, params);
    return outcome.handled ? (outcome.result as Record<string, unknown>) : {};
  };
  return { repo, worktree, page, manager, state, deps, files, design };
}

const PIN = {
  op: "add",
  text: "bigger",
  anchor: {
    selector: "h1",
    label: "h1 · Hi",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  }
};

describe("comment pins on a code session's mockup", () => {
  it("are stored beside the page, offered for a Send, and announced", async () => {
    const { page, deps, files } = setup();
    const added = await files("updateArtifactComments", {
      path: routeRef(page),
      baseRevision: 0,
      ops: [PIN]
    });
    expect(added).toMatchObject({ success: true, revision: 1 });
    expect((added.send as { ids: string[] }).ids).toHaveLength(1);
    expect(readFileSync(artifactCommentsPath(page), "utf8")).toContain("bigger");
    expect(deps.notifyWorkspaceFilesChanged).toHaveBeenCalledWith([artifactCommentsPath(page)]);

    const listed = await files("listArtifactComments", { path: routeRef(page) });
    expect(listed).toMatchObject({ success: true, revision: 1 });
    // The workspace-relative spelling names the same page.
    expect(await files("listArtifactComments", { path: MOCKUP })).toMatchObject({ revision: 1 });
    // A stale base conflicts like a chat page's.
    expect(
      await files("updateArtifactComments", { path: routeRef(page), baseRevision: 0, ops: [PIN] })
    ).toMatchObject({ success: false, conflict: true });
  });

  it("are refused for pages outside the mockups, hidden files and other folders", async () => {
    const { worktree, files } = setup();
    const outside = makeTempDirSync("mokun-code-review-out-");
    const stranger = path.join(outside, ".mokun", "mockups", "x", "y.html");
    mkdirSync(path.dirname(stranger), { recursive: true });
    writeFileSync(stranger, PAGE);
    const hidden = path.join(worktree, ".mokun", "mockups", "home", ".draft.html");
    writeFileSync(hidden, PAGE);
    const refused = { success: false, code: "page_not_found" };
    // A repo page that is no mockup, a dot page, a mockup of another folder, a missing page.
    for (const refPath of [
      routeRef(path.join(worktree, "notes.html")),
      routeRef(hidden),
      routeRef(stranger),
      routeRef(path.join(worktree, ".mokun", "mockups", "home", "none.html")),
      ".mokun/mockups/home/none.html",
      "@fs/relative.html"
    ]) {
      expect(await files("listArtifactComments", { path: refPath })).toMatchObject(refused);
    }
    // Not a page at all.
    expect(
      await files("listArtifactComments", { path: routeRef(path.join(worktree, ".env")) })
    ).toMatchObject({ success: false, code: "invalid_params" });
  });

  it("do not open the rest of the chat files to a code session", async () => {
    const { page, files } = setup();
    expect(await files("listChatFiles", {})).toMatchObject({
      success: false,
      error: "chat files are only available in chat mode"
    });
    expect(await files("promoteChatArtifact", { path: routeRef(page) })).toMatchObject({
      success: false
    });
  });

  it("do not reach a mockup through a link out of the subtree", async () => {
    const { worktree, files } = setup();
    const link = path.join(worktree, ".mokun", "mockups", "linked.html");
    fs.symlinkSync(path.join(worktree, "notes.html"), link);
    expect(await files("listArtifactComments", { path: routeRef(link) })).toMatchObject({
      success: false,
      code: "page_not_found"
    });
  });
});

describe("versions of a code session's mockup", () => {
  function agentWrites(ctx: ReturnType<typeof setup>, text: string): void {
    ctx.manager.beginRun("agent");
    ctx.manager.recordBeforeWrite(ctx.page);
    writeFileSync(ctx.page, text);
  }

  it("lists the runs that changed it and restores one as a checkpointed user change", async () => {
    const ctx = setup();
    const ref = routeRef(ctx.page);
    agentWrites(ctx, "<p>agent draft</p>");
    const listed = await ctx.design("listDesignPageVersions", { ref });
    const [version] = listed.versions as Array<{ runId: string; snapshotPath: string }>;
    expect(listed).toMatchObject({ success: true });
    expect(readFileSync(version!.snapshotPath, "utf8")).toBe(PAGE);

    const restored = await ctx.design("restoreDesignPageVersion", { ref, runId: version!.runId });
    expect(restored).toMatchObject({ success: true });
    expect(readFileSync(ctx.page, "utf8")).toBe(PAGE);
    expect(ctx.deps.notifyWorkspaceFilesChanged).toHaveBeenCalledWith([ctx.page]);
    // The restore is a run of its own: the agent's draft stays reachable.
    const after = (await ctx.design("listDesignPageVersions", { ref })).versions as unknown[];
    expect(after.length).toBeGreaterThan(1);
    ctx.manager.rewindLast();
    expect(readFileSync(ctx.page, "utf8")).toBe("<p>agent draft</p>");
  });

  it("answers typed failures", async () => {
    const ctx = setup();
    const ref = routeRef(ctx.page);
    expect(await ctx.design("restoreDesignPageVersion", { ref, runId: "nope" })).toMatchObject({
      success: false,
      code: "version_unavailable"
    });
    expect(
      await ctx.design("listDesignPageVersions", { ref: routeRef(path.join(ctx.worktree, ".env")) })
    ).toMatchObject({ success: false });
    expect(
      await ctx.design("listDesignPageVersions", {
        ref: routeRef(path.join(ctx.worktree, "notes.html"))
      })
    ).toMatchObject({ success: false, code: "page_not_found" });
    expect(readFileSync(ctx.page, "utf8")).toBe(PAGE);
  });
});

describe("editing a code session's mockup", () => {
  const STYLE = { kind: "style", selector: "h1", props: { color: "red" } };

  it("writes an edit through the user-write owner, checkpointed, and undo / redo step it", async () => {
    const ctx = setup();
    const ref = routeRef(ctx.page);
    const edited = await ctx.design("editDesignPage", { ref, edit: STYLE });
    expect(edited).toMatchObject({ success: true });
    expect(readFileSync(ctx.page, "utf8")).toContain("color: red");
    expect(ctx.deps.notifyWorkspaceFilesChanged).toHaveBeenCalledWith([ctx.page]);

    const history = await handleDesignPageHistoryAction({ deps: ctx.deps }, "designPageHistory", {
      ref
    });
    expect(history).toMatchObject({
      result: { success: true, changes: [{ source: "user", kind: "edit" }] }
    });
    const step = (method: string) =>
      handleDesignPageHistoryAction({ deps: ctx.deps }, method, { ref });
    expect(await step("undoDesignPage")).toMatchObject({ result: { success: true } });
    expect(readFileSync(ctx.page, "utf8")).toBe(PAGE);
    expect(await step("redoDesignPage")).toMatchObject({ result: { success: true } });
    expect(readFileSync(ctx.page, "utf8")).toContain("color: red");
  });

  it("refuses a stale baseline and writes nothing", async () => {
    const ctx = setup();
    const answer = await ctx.design("editDesignPage", {
      ref: routeRef(ctx.page),
      edit: STYLE,
      expectedModifiedAtMs: 1
    });
    expect(answer).toMatchObject({ success: false, code: "stale" });
    expect(readFileSync(ctx.page, "utf8")).toBe(PAGE);
  });

  it("stays closed for repo pages, hidden files and mockups of another folder", async () => {
    const ctx = setup();
    const outside = makeTempDirSync("mokun-code-edit-out-");
    const stranger = path.join(outside, ".mokun", "mockups", "x", "y.html");
    mkdirSync(path.dirname(stranger), { recursive: true });
    writeFileSync(stranger, PAGE);
    for (const target of [path.join(ctx.worktree, "notes.html"), stranger]) {
      expect(
        await ctx.design("editDesignPage", { ref: routeRef(target), edit: STYLE })
      ).toMatchObject({ success: false, code: "page_not_found" });
      expect(readFileSync(target, "utf8")).toBe(PAGE);
    }
    expect(
      await handleDesignPageHistoryAction({ deps: ctx.deps }, "undoDesignPage", {
        ref: routeRef(path.join(ctx.worktree, "notes.html"))
      })
    ).toMatchObject({ result: { success: false, code: "page_not_found" } });
  });

  it("does not undo while the session is generating", async () => {
    const ctx = setup();
    const ref = routeRef(ctx.page);
    await ctx.design("editDesignPage", { ref, edit: STYLE });
    ctx.state.generating = true;
    expect(
      await handleDesignPageHistoryAction({ deps: ctx.deps }, "undoDesignPage", { ref })
    ).toMatchObject({ result: { success: false, code: "page_busy" } });
  });
});

describe("a chat session", () => {
  it("never takes the code arm: an @fs mockup path is not one of its pages", async () => {
    const project = makeTempDirSync("mokun-chat-review-");
    const sessionRoot = chatSessionRoot(project, SESSION);
    const mockup = path.join(sessionRoot, MOCKUP);
    mkdirSync(path.dirname(mockup), { recursive: true });
    writeFileSync(mockup, PAGE);
    const deps = {
      store: { getState: () => ({ sessionId: SESSION }) },
      resolveChatProjectRoots: () => [project],
      workspaceRoot: project,
      getPreviewRoots: () => [project]
    } as unknown as IpcServerDeps;
    const outcome = await handleChatFilesAction({ deps }, "listArtifactComments", {
      sessionId: SESSION,
      path: routeRef(mockup)
    });
    expect(outcome).toMatchObject({ result: { success: false, code: "page_not_found" } });
  });
});
