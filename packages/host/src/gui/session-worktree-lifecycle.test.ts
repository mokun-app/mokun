import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadSessionWorktree,
  mergeBoundSessionWorktree,
  startSessionWorktree
} from "./session-worktree-lifecycle.js";
import { scopeWorkingCopyRoot } from "./session-worktree-wiring.js";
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

async function startedChat() {
  const host = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(host);
  const { ctx, root } = host;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  writeFileSync(path.join(root, "beds.txt"), "one\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  const scope = ctx.sessionHost.focused;
  const { sessionId } = scope;
  const started = await startSessionWorktree(ctx, { sessionId, branchName: "frost-warning" });
  expect(started).toEqual({ success: true, branch: "frost-warning" });
  const tree = scopeWorkingCopyRoot(ctx, scope)!;
  return { ctx, root, git, scope, sessionId, tree };
}

describe("a chat's own worktree", () => {
  it("is given once, and only to a new chat", async () => {
    const { ctx, sessionId, tree, root } = await startedChat();
    expect(tree.startsWith(path.resolve(root) + path.sep)).toBe(false);
    expect(await startSessionWorktree(ctx, { sessionId })).toMatchObject({ success: false });
  });

  it("commits what is left, merges and goes on in the project folder", async () => {
    const { ctx, root, git, scope, sessionId, tree } = await startedChat();
    scope.store.applyUserMessage("warn about frost", undefined, undefined, "run-frost");
    scope.store.setState((prev) => ({ ...prev, generating: false }));
    writeFileSync(path.join(tree, "beds.txt"), "two\n");
    expect(await loadSessionWorktree(ctx, { sessionId })).toMatchObject({
      success: true,
      base: "main",
      commits: 0,
      files: 1,
      uncommitted: ["beds.txt"]
    });
    expect(await mergeBoundSessionWorktree(ctx, { sessionId })).toMatchObject({
      success: false,
      code: "uncommitted"
    });

    const merged = await mergeBoundSessionWorktree(ctx, { sessionId, message: "Warn about frost" });

    expect(merged).toMatchObject({ success: true, base: "main", worktreeRemoved: true });
    expect(readFileSync(path.join(root, "beds.txt"), "utf8")).toBe("two\n");
    expect(git("log", "-1", "--format=%s").trim()).toBe("Warn about frost");
    expect(existsSync(tree)).toBe(false);
    expect(git("branch", "--format=%(refname:short)").trim()).toBe("main");
    expect(scopeWorkingCopyRoot(ctx, scope)).toBeNull();
    const [asked, notice] = scope.store.getState().messages;
    expect(asked).not.toHaveProperty("checkpointRunId");
    expect(notice).toMatchObject({ noticeKind: "worktree_merged", noticeArgs: { base: "main" } });
  });

  it("commits nothing for a merge the project folder's own changes stand in the way of", async () => {
    const { ctx, root, git, sessionId, tree } = await startedChat();
    writeFileSync(path.join(tree, "beds.txt"), "two\n");
    writeFileSync(path.join(root, "beds.txt"), "my own edit\n");
    const before = git("rev-parse", "frost-warning");
    expect(
      await mergeBoundSessionWorktree(ctx, { sessionId, message: "Warn about frost" })
    ).toMatchObject({ success: false, code: "project_changes", files: ["beds.txt"] });
    expect(git("rev-parse", "frost-warning")).toBe(before);
    expect(readFileSync(path.join(tree, "beds.txt"), "utf8")).toBe("two\n");
  });

  it("keeps the worktree when a credential file in it stays uncommitted", async () => {
    const { ctx, git, sessionId, tree } = await startedChat();
    writeFileSync(path.join(tree, "beds.txt"), "two\n");
    writeFileSync(path.join(tree, ".env"), "PLACEHOLDER=1\n");

    expect(
      await mergeBoundSessionWorktree(ctx, { sessionId, message: "Warn about frost" })
    ).toMatchObject({ success: true, worktreeRemoved: false });
    expect(existsSync(path.join(tree, ".env"))).toBe(true);
    expect(git("ls-files")).not.toContain(".env");
  });
});
