import { describe, expect, it } from "vitest";

import { focusedSessionIpcDeps, sessionScopedIpcDeps } from "./ipc-session-deps.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

function ctxWithFocused(focused: object, workspaceRoot = "/work/project"): GuiRuntimeContext {
  return {
    workspaceRoot,
    sessionHost: {
      focused,
      liveScopes: () => [focused, { controller: { workspaceRoot: "/other" } }]
    }
  } as unknown as GuiRuntimeContext;
}

describe("focusedSessionIpcDeps.shellTaskRoots", () => {
  it("is the focused chat's live shell root and its project, never another live chat's", () => {
    const focused = {
      controller: { workspaceRoot: "/work/project/chats/s1" },
      workspaceOverride: "/work/other-project"
    };
    const deps = focusedSessionIpcDeps(ctxWithFocused(focused));
    expect(deps.shellTaskRoots()).toEqual(["/work/project/chats/s1", "/work/other-project"]);
  });

  it("follows a root the controller was re-pointed at (worktree) and the process project", () => {
    const controller = { workspaceRoot: "/work/project" };
    const deps = focusedSessionIpcDeps(ctxWithFocused({ controller, workspaceOverride: null }));
    controller.workspaceRoot = "/work/worktrees/s1";
    expect(deps.shellTaskRoots()).toEqual(["/work/worktrees/s1", "/work/project"]);
  });
});

describe("workspaceRoot of a conversation's deps", () => {
  const projectCtx = (focused: object) =>
    ({
      isChatMode: true,
      workspaceRoot: "/work/process",
      projects: { get: (root: string) => ({ root }) },
      sessionHost: { focused, hasFocus: () => true, liveScopes: () => [focused] }
    }) as unknown as GuiRuntimeContext;

  it("is the chat's own project, not the focused chat's", () => {
    const focused = { workspaceOverride: "/work/project-a" };
    const other = {
      store: {},
      controller: {},
      workspaceOverride: "/work/project-b"
    };
    const ctx = projectCtx(focused);

    expect(sessionScopedIpcDeps(ctx, other as never).workspaceRoot).toBe("/work/project-b");
    expect(focusedSessionIpcDeps(ctx).workspaceRoot).toBe("/work/project-a");
  });

  it("falls back to the process project for a chat without an override", () => {
    const ctx = projectCtx({ workspaceOverride: null });
    expect(sessionScopedIpcDeps(ctx, { workspaceOverride: null } as never).workspaceRoot).toBe(
      "/work/process"
    );
  });
});
