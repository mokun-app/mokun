import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionWorktree, loadSession, saveSession } from "@mokun/runtime";

import {
  discardBoundSessionWorktree,
  provisionSessionWorktree
} from "./session-worktree-wiring.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

function repoFixture() {
  const host = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(host);
  const { ctx, root } = host;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  writeFileSync(path.join(root, "app.txt"), "one\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { ctx, root, git };
}

/** A saved chat (not live) bound to a real worktree. */
async function savedBoundChat(root: string, settings: Parameters<typeof saveSession>[2]) {
  const sessionId = randomUUID();
  const bound = await createSessionWorktree(root, sessionId);
  if ("error" in bound) throw new Error(bound.error);
  saveSession(
    sessionId,
    {
      messages: [
        { role: "user", text: "build a poc", createdAt: Date.now(), checkpointRunId: "run-poc" }
      ],
      repoRoot: bound.repoRoot,
      worktreePath: bound.worktreePath,
      gitBranch: bound.gitBranch
    },
    settings,
    root
  );
  return { sessionId, bound };
}

describe("discardBoundSessionWorktree", () => {
  it("removes a live chat's worktree and re-roots the chat on the project", async () => {
    const { ctx, root, git } = repoFixture();
    const scope = ctx.sessionHost.focused;
    const provisioned = await provisionSessionWorktree(ctx, scope.sessionId, { repoRoot: root });
    if ("error" in provisioned) throw new Error(provisioned.error);
    expect(scope.checkpointManager.workspaceRoot).toBe(path.resolve(provisioned.worktreePath));

    const result = await discardBoundSessionWorktree(ctx, { sessionId: scope.sessionId });

    expect(result).toMatchObject({
      success: true,
      worktreeRemoved: true,
      branch: provisioned.gitBranch,
      branchDeleted: false
    });
    expect(existsSync(provisioned.worktreePath)).toBe(false);
    expect(git("branch", "--format=%(refname:short)")).toContain(provisioned.gitBranch);
    expect(ctx.pendingWorktreeBySession.has(scope.sessionId)).toBe(false);
    expect(scope.checkpointManager.workspaceRoot).toBe(path.resolve(root));
  });

  it("closes a live chat's transcript: no restore into the removed folder, and a notice", async () => {
    const { ctx, root } = repoFixture();
    const scope = ctx.sessionHost.focused;
    await provisionSessionWorktree(ctx, scope.sessionId, { repoRoot: root });
    scope.store.applyUserMessage("build a poc", undefined, undefined, "run-poc");
    scope.store.setState((prev) => ({ ...prev, generating: false }));

    await discardBoundSessionWorktree(ctx, { sessionId: scope.sessionId });

    const [asked, notice] = scope.store.getState().messages;
    expect(asked).not.toHaveProperty("checkpointRunId");
    expect(notice).toMatchObject({
      noticeKind: "worktree_discarded",
      noticeArgs: { branchKept: true }
    });
    expect(loadSession(scope.sessionId)?.messages.at(-1)?.noticeKind).toBe("worktree_discarded");
  });

  it("unbinds a saved chat's record and deletes its branch on request", async () => {
    const { ctx, root, git } = repoFixture();
    const { sessionId, bound } = await savedBoundChat(root, ctx.settings);

    const result = await discardBoundSessionWorktree(ctx, { sessionId, deleteBranch: true });

    expect(result).toMatchObject({ success: true, branchDeleted: true });
    expect(existsSync(bound.worktreePath)).toBe(false);
    expect(git("branch", "--format=%(refname:short)")).not.toContain(bound.gitBranch);
    const record = loadSession(sessionId);
    expect(record?.worktreePath).toBeUndefined();
    expect(record?.gitBranch).toBeUndefined();
    expect(record?.repoRoot).toBeUndefined();
    // Its checkpoints went with the folder, and the chat says where it works now.
    expect(record?.messages.map((m) => [m.checkpointRunId, m.noticeKind])).toEqual([
      [undefined, undefined],
      [undefined, "worktree_discarded"]
    ]);
    expect(record?.messages[1]?.noticeArgs).toEqual({ branch: bound.gitBranch, branchKept: false });
    // A second discard has nothing left to do.
    expect(await discardBoundSessionWorktree(ctx, { sessionId })).toMatchObject({
      success: false,
      code: "no_worktree"
    });
  });

  it("refuses a dirty worktree, then discards it once forceDirty", async () => {
    const { ctx, root } = repoFixture();
    const { sessionId, bound } = await savedBoundChat(root, ctx.settings);
    writeFileSync(path.join(bound.worktreePath, "wip.txt"), "wip\n");

    const refused = await discardBoundSessionWorktree(ctx, { sessionId });
    expect(refused).toMatchObject({ success: false, code: "worktree_dirty", dirtyFiles: 1 });
    expect(existsSync(bound.worktreePath)).toBe(true);
    expect(loadSession(sessionId)?.worktreePath).toBe(bound.worktreePath);

    expect(await discardBoundSessionWorktree(ctx, { sessionId, forceDirty: true })).toMatchObject({
      success: true
    });
    expect(existsSync(bound.worktreePath)).toBe(false);
  });

  it("refuses an unknown chat, a chat without a worktree and a record pointing outside its slot", async () => {
    const { ctx, root } = repoFixture();
    expect(await discardBoundSessionWorktree(ctx, { sessionId: randomUUID() })).toMatchObject({
      success: false,
      code: "session_not_found"
    });
    expect(
      await discardBoundSessionWorktree(ctx, { sessionId: ctx.sessionHost.focused.sessionId })
    ).toMatchObject({ success: false, code: "no_worktree" });

    const sessionId = randomUUID();
    saveSession(
      sessionId,
      {
        messages: [{ role: "user", text: "hi", createdAt: Date.now() }],
        repoRoot: root,
        worktreePath: root,
        gitBranch: "main"
      },
      ctx.settings,
      root
    );
    expect(await discardBoundSessionWorktree(ctx, { sessionId })).toMatchObject({
      success: false,
      code: "not_session_worktree"
    });
    expect(existsSync(path.join(root, "app.txt"))).toBe(true);
    expect(loadSession(sessionId)?.worktreePath).toBe(root);
  });

  it("refuses while the chat's turn is running", async () => {
    const { ctx, root } = repoFixture();
    const scope = ctx.sessionHost.focused;
    const provisioned = await provisionSessionWorktree(ctx, scope.sessionId, { repoRoot: root });
    if ("error" in provisioned) throw new Error(provisioned.error);
    scope.store.setState((state) => ({ ...state, generating: true }));

    const result = await discardBoundSessionWorktree(ctx, { sessionId: scope.sessionId });

    expect(result).toMatchObject({ success: false, code: "session_running" });
    expect(existsSync(provisioned.worktreePath)).toBe(true);
  });
});
