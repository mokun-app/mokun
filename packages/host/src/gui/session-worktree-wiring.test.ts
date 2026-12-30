import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckpointManager, IpcServer } from "@mokun/runtime";

import { buildIpcServerDeps, type BuildIpcServerDepsExtras } from "./build-ipc-server-deps.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { workingCopyRootOf } from "./ipc-deps-inspector.js";
import type { SessionScope } from "./session-scope.js";
import {
  applySessionWorktreeBinding,
  chatProjectRootFor,
  getEffectiveWorkspaceRoot
} from "./session-worktree-wiring.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const servers: IpcServer[] = [];
const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

function fixture() {
  const host = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(host);
  const { ctx, root: repoRoot } = host;
  const worktreePath = path.join(path.dirname(repoRoot), "worktrees", "feature");
  mkdirSync(worktreePath, { recursive: true });
  writeFileSync(path.join(repoRoot, "app.ts"), "repo original");
  writeFileSync(path.join(worktreePath, "app.ts"), "worktree original");

  // A worktree provisioned for the focused chat (before its first save).
  const bindWorktree = (scope: SessionScope = ctx.sessionHost.focused) => {
    ctx.pendingWorktreeBySession.set(scope.sessionId, {
      repoRoot,
      worktreePath,
      gitBranch: "mokun/feature",
      worktreeSlot: path.relative(repoRoot, worktreePath)
    });
    applySessionWorktreeBinding(ctx, scope, null);
  };

  const writeFile = (scope: SessionScope, content: string) =>
    scope.executeBuiltinTool({
      id: `call-${content}`,
      type: "function",
      function: { name: "workspace_create", arguments: JSON.stringify({ path: "app.ts", content }) }
    });

  return { ctx, repoRoot, worktreePath, bindWorktree, writeFile };
}

async function startIpc(ctx: GuiRuntimeContext) {
  const server = new IpcServer(buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras));
  servers.push(server);
  const port = await server.start();
  return async (method: string, params: Record<string, unknown>) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mokun-Token": server.getAuthToken() },
      body: JSON.stringify({ id: "request", method, params })
    });
    return (await response.json()) as {
      result?: { success: boolean; reason?: string; runsUndone?: number };
    };
  };
}

describe("a worktree bound to a live chat re-roots that chat's handles", () => {
  it("re-roots its checkpoints and controller in place", () => {
    const f = fixture();
    const scope = f.ctx.sessionHost.focused;
    const manager = scope.checkpointManager;
    f.bindWorktree();
    expect(scope.checkpointManager).toBe(manager);
    expect(manager.workspaceRoot).toBe(path.resolve(f.worktreePath));
  });

  it("controller runs, tool writes and IPC rewind all land in the worktree", async () => {
    const f = fixture();
    const ipc = await startIpc(f.ctx);
    f.bindWorktree();
    const scope = f.ctx.sessionHost.focused;

    const runId = scope.checkpointManager.beginRun("edit the worktree app");
    await f.writeFile(scope, "agent edit");
    expect(readFileSync(path.join(f.worktreePath, "app.ts"), "utf8")).toBe("agent edit");
    expect(scope.checkpointManager.listRuns().map((run) => run.runId)).toEqual([runId]);
    // The rewind store is keyed by project root: the run belongs to the worktree, not the repo.
    expect(new CheckpointManager(f.repoRoot).listRuns().map((run) => run.runId)).not.toContain(
      runId
    );

    expect((await ipc("rewindTo", { runId })).result?.success).toBe(true);
    expect(readFileSync(path.join(f.worktreePath, "app.ts"), "utf8")).toBe("worktree original");
    expect(readFileSync(path.join(f.repoRoot, "app.ts"), "utf8")).toBe("repo original");
  });

  it("Files Changed Undo over IPC reverts a worktree write", async () => {
    const f = fixture();
    const ipc = await startIpc(f.ctx);
    f.bindWorktree();
    const scope = f.ctx.sessionHost.focused;

    const runId = scope.checkpointManager.beginRun("undo one file");
    await f.writeFile(scope, "to be undone");

    const reverted = await ipc("revertCheckpointFile", { runId, path: "app.ts" });
    expect(reverted.result?.success).toBe(true);
    expect(readFileSync(path.join(f.worktreePath, "app.ts"), "utf8")).toBe("worktree original");
  });

  it("IPC follows focus: rewind acts on the focused chat's checkpoints only", async () => {
    const f = fixture();
    const ipc = await startIpc(f.ctx);
    const chatA = f.ctx.sessionHost.focused;
    const runA = chatA.checkpointManager.beginRun("chat A edit");
    await chatA.executeBuiltinTool({
      id: "call-a",
      type: "function",
      function: {
        name: "workspace_create",
        arguments: JSON.stringify({ path: "chat-a.txt", content: "from chat A" })
      }
    });
    expect(existsSync(path.join(f.repoRoot, "chat-a.txt"))).toBe(true);

    f.ctx.doCreateSession();
    // Chat A is idle and unfocused now; the focused chat B owns no such run.
    expect((await ipc("rewindTo", { runId: runA })).result?.runsUndone).toBe(0);
    expect(existsSync(path.join(f.repoRoot, "chat-a.txt"))).toBe(true);
  });
});

describe("a tool call runs in the conversation its executor belongs to", () => {
  it("a background chat's executor writes its own workplan while another chat is focused", async () => {
    const f = fixture();
    const background = f.ctx.sessionHost.focused;
    // Keep it live in the background: a pending question makes it busy.
    background.store.setState((prev) => ({
      ...prev,
      pendingUserInput: { id: "q", steps: [], resolve: () => {} } as never
    }));
    f.ctx.doCreateSession();
    expect(f.ctx.sessionHost.get(background.sessionId)).toBe(background);

    await background.executeBuiltinTool({
      id: "call-plan",
      type: "function",
      function: {
        name: "workplan",
        arguments: JSON.stringify({ action: "plan", title: "Background plan" })
      }
    });
    const sessions = path.join(f.repoRoot, ".mokun", "sessions");
    expect(existsSync(path.join(sessions, background.sessionId, "workplan.json"))).toBe(true);
    expect(existsSync(path.join(sessions, f.ctx.sessionId, "workplan.json"))).toBe(false);
  });
});

describe("the working copy the git views show", () => {
  it("is the chat's worktree, and the project folder without one", () => {
    const { ctx, repoRoot, worktreePath, bindWorktree } = fixture();
    const chat = ctx.sessionHost.focused.sessionId;
    expect(workingCopyRootOf(ctx, chat)).toBe(repoRoot);
    bindWorktree();
    expect(workingCopyRootOf(ctx, chat)).toBe(worktreePath);
    expect(workingCopyRootOf(ctx)).toBe(repoRoot);
    expect(workingCopyRootOf(ctx, "a-chat-nobody-knows")).toBe(repoRoot);
  });
});

function chatCtx(): GuiRuntimeContext {
  return {
    isChatMode: true,
    workspaceRoot: "/projects/chat",
    pendingWorktreeBySession: new Map()
  } as unknown as GuiRuntimeContext;
}

describe("chat session workspace root", () => {
  it("runs a chat session in its own folder of the process project", () => {
    expect(
      getEffectiveWorkspaceRoot(chatCtx(), { sessionId: "sess-1", workspaceOverride: null })
    ).toBe(path.resolve("/projects/chat/chats/sess-1"));
  });

  it("follows the session's own project when it differs from the process root (companion)", () => {
    const scope = { sessionId: "sess-2", workspaceOverride: "/projects/alpha" };
    expect(chatProjectRootFor(chatCtx(), scope)).toBe("/projects/alpha");
    expect(getEffectiveWorkspaceRoot(chatCtx(), scope)).toBe(
      path.resolve("/projects/alpha/chats/sess-2")
    );
  });
});
