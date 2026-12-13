import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const removed = vi.hoisted(() => ({ roots: [] as string[] }));
vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  deleteChatProjectData: vi.fn(async (options: { workspaceRoot: string }) => {
    removed.roots.push(options.workspaceRoot);
    return { deletedSessionIds: [] };
  })
}));
vi.mock("./chat-project-index.js", () => ({
  readChatProjectIndex: () => ({ projects: [] }),
  deletedChatProjectIds: () => new Set<string>(),
  isOrphanProjectRoot: () => false,
  projectFolderIdOfRoot: () => null,
  removeChatProjectFromIndex: vi.fn()
}));
vi.mock("./session-lifecycle.js", () => ({ refocusAfterRemoval: vi.fn() }));

import { refocusAfterRemoval } from "./session-lifecycle.js";
import { sessionRemovalIpcDeps } from "./ipc-deps-session-removal.js";

afterEach(() => {
  removed.roots.length = 0;
  vi.clearAllMocks();
});

/** A runtime that serves its own project plus one chat project with the given live chats. */
function fakeRuntime(projectRoot: string, chats: Array<{ id: string; project: string | null }>) {
  const live = new Map(
    chats.map(({ id, project }) => [
      id,
      { sessionId: id, workspaceOverride: project, store: { getState: () => ({}) } }
    ])
  );
  const focused = { id: chats[0]!.id };
  const disposed: string[] = [];
  const ctx = {
    isChatMode: true,
    workspaceRoot: "/cfg/Chat Workspace",
    configDir: "/cfg",
    workspaceHash: "own",
    memoryService: {},
    get sessionId() {
      return focused.id;
    },
    projects: { forget: vi.fn() },
    unsavedSessions: { forget: vi.fn() },
    sessionHost: {
      liveScopes: () => [...live.values()],
      get: (id: string) => live.get(id) ?? null,
      anyGenerating: () => false
    },
    doCreateSession: vi.fn(() => {
      live.set("fresh", {
        sessionId: "fresh",
        workspaceOverride: null,
        store: { getState: () => ({}) }
      });
      focused.id = "fresh";
      return { sessionId: "fresh" };
    }),
    disposeSession: (id: string) => {
      disposed.push(id);
      live.delete(id);
    }
  } as unknown as GuiRuntimeContext;
  return { ctx, disposed, live, focused, projectRoot };
}

describe("deleteProject", () => {
  it("retires the project's live chats even when they were never saved, and leaves the served folder", async () => {
    const project = path.resolve("/cfg/Chat Projects/Projects/brand-1a2b3c");
    const { ctx, disposed, live, focused } = fakeRuntime(project, [
      { id: "blank-open", project },
      { id: "blank-other", project },
      { id: "elsewhere", project: "/cfg/Chat Projects/Projects/other-4d5e6f" }
    ]);

    const result = await sessionRemovalIpcDeps(ctx).deleteProject({ workspaceRoot: project });

    expect(removed.roots).toEqual([project]);
    expect(result).toEqual({ deletedSessionIds: [] });
    expect(disposed.sort()).toEqual(["blank-open", "blank-other"]);
    expect(ctx.doCreateSession).toHaveBeenCalledWith(true, "/cfg/Chat Workspace");
    expect(focused.id).toBe("fresh");
    expect([...live.keys()].sort()).toEqual(["elsewhere", "fresh"]);
    expect(refocusAfterRemoval).toHaveBeenCalledWith(ctx, "blank-open", "/cfg/Chat Workspace");
  });

  it("keeps focus where it is when the deleted project was not on screen", async () => {
    const project = path.resolve("/cfg/Chat Projects/Projects/brand-1a2b3c");
    const { ctx, disposed, focused } = fakeRuntime(project, [
      { id: "on-screen", project: "/cfg/Chat Projects/Projects/other-4d5e6f" },
      { id: "background", project }
    ]);

    await sessionRemovalIpcDeps(ctx).deleteProject({ workspaceRoot: project });

    expect(disposed).toEqual(["background"]);
    expect(focused.id).toBe("on-screen");
    expect(ctx.doCreateSession).not.toHaveBeenCalled();
    expect(refocusAfterRemoval).not.toHaveBeenCalled();
  });
});
