import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { handleGitTool } from "../../tools/definitions/handlers/git-tool-handlers.js";
import { checkGitControl, gateGitControl } from "../../workspace/host-git.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";
import { askPhrases } from "./permission-owed-asks.js";
import { renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";

const call = (name: string, args: Record<string, unknown>) => ({
  id: `owed-${name}`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});
const statusCall = call("git", { action: "status" });

function makeRepo(): string {
  const root = makeTempDirSync("owed-ask-");
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}

function plantHook(root: string): void {
  mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
}

function makeMiddleware(root: string, ask: PermissionController["ask"]) {
  return createPermissionMiddleware(
    new PermissionPolicyEngine([{ id: "allow-all", decision: "allow" }]),
    { ask },
    { git: "low", workspace_read: "low" },
    undefined,
    undefined,
    undefined,
    root
  );
}

describe("git control asks: running what the agent wrote into git's control files is the user's call", () => {
  it("asks as a forced dialog that names what changed, and carries the approval to the call", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    plantHook(root);
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const gates: (string | null)[] = [];
    const run = vi.fn(async () => {
      gates.push(gateGitControl(root));
      return "ran";
    });

    expect(await makeMiddleware(root, ask)(run)!(statusCall)).toBe("ran");

    expect(ask).toHaveBeenCalledTimes(1);
    const [, reason, , context] = ask.mock.calls[0]!;
    expect(reason).toContain("+ hooks/pre-commit");
    expect(context?.forceDialog).toBe(true);
    expect(gates).toEqual([null]);
    expect(checkGitControl(root)).toBeNull();
  });

  it("does not run the call when the user declines, and the handler stays closed", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    plantHook(root);
    const run = vi.fn(async () => "ran");

    const result = await makeMiddleware(root, async () => false)(run)!(statusCall);

    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("denied");
    expect(gateGitControl(root)).toContain("hooks/pre-commit");
  });

  it("takes the upstream of a shell command the user allowed, not of one that ran unasked", async () => {
    const upstreamAfter = async (
      args: Record<string, unknown>,
      rules: ConstructorParameters<typeof PermissionPolicyEngine>[0] = []
    ) => {
      const root = makeRepo();
      const git = (...words: string[]) => execFileSync("git", words, { cwd: root });
      git("remote", "add", "origin", "https://example.invalid/team/app.git");
      expect(checkGitControl(root)).toBeNull();
      const ask = vi.fn<PermissionController["ask"]>(async () => true);
      const middleware = createPermissionMiddleware(
        new PermissionPolicyEngine(rules),
        { ask },
        { shell_exec: "medium" },
        undefined,
        undefined,
        undefined,
        root,
        undefined,
        undefined,
        () => ({ osSandboxActive: true, shellAutoApprove: true, allowedCommands: [] })
      );
      const run = async () => {
        git("config", "branch.main.remote", "origin");
        return "ran";
      };
      await middleware(run)!(call("shell_exec", args));
      return { asked: ask.mock.calls.length, settled: checkGitControl(root) === null };
    };
    expect(await upstreamAfter({ command: "git push --force -u origin main" })).toEqual({
      asked: 1,
      settled: true
    });
    expect(await upstreamAfter({ command: "npm test" })).toEqual({ asked: 0, settled: false });
    expect(
      await upstreamAfter({ command: "git push -u origin main", escalate: true }, [
        { id: "allow-all", decision: "allow" }
      ])
    ).toEqual({ asked: 0, settled: false });
  });

  it("asks nothing for an unchanged repository or for a tool that is not git", async () => {
    const changed = makeRepo();
    expect(checkGitControl(changed)).toBeNull();
    plantHook(changed);
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const run = vi.fn(async () => "ran");

    expect(await makeMiddleware(changed, ask)(run)!(call("workspace_read", { path: "a" }))).toBe(
      "ran"
    );
    const clean = makeRepo();
    expect(await makeMiddleware(clean, ask)(run)!(statusCall)).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("askPhrases", () => {
  it("is one phrase, in order, and nothing when no reason is owed", () => {
    expect(askPhrases(undefined, undefined)).toBeUndefined();
    const only = textPhrase("a");
    expect(askPhrases(undefined, only)).toBe(only);
    const both = askPhrases(textPhrase("first"), undefined, textPhrase("second"));
    expect(renderBasePhrase(both!)).toBe("first\n\nsecond");
  });
});

describe("git commit runs on the host only after the permission plane let it through", () => {
  /** A repository whose commit runs a pre-commit hook on the host, unless `hooked` is false. */
  function repoWithChange(hooked = true): string {
    const root = makeRepo();
    execFileSync("git", ["config", "user.email", "dev@example.invalid"], { cwd: root });
    execFileSync("git", ["config", "user.name", "Dev"], { cwd: root });
    if (hooked) {
      const hook = path.join(root, ".git", "hooks", "pre-commit");
      writeFileSync(hook, "#!/bin/sh\nexit 0\n");
      chmodSync(hook, 0o755);
    }
    writeFileSync(path.join(root, "a.txt"), "a\n");
    expect(checkGitControl(root)).toBeNull();
    return root;
  }
  const commitCall = call("git", { action: "commit", message: "add a", paths: ["a.txt"] });
  const askingMiddleware = (root: string, ask: PermissionController["ask"]) =>
    createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      { ask },
      { git: "medium" },
      undefined,
      undefined,
      undefined,
      root,
      undefined,
      undefined,
      () => ({
        osSandboxActive: true,
        shellAutoApprove: true,
        allowedCommands: [],
        commitsAllowed: true
      })
    );
  const runHandler = (root: string) => (toolCall: typeof commitCall) =>
    handleGitTool("git", root, JSON.parse(toolCall.function.arguments)).then((out) => out ?? "");

  it("asks once with the ordinary dialog, then commits", async () => {
    const root = repoWithChange();
    const ask = vi.fn<PermissionController["ask"]>(async () => true);

    const out = JSON.parse(await askingMiddleware(root, ask)(runHandler(root))!(commitCall));

    expect(out).toMatchObject({ success: true });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![3]?.forceDialog).toBeUndefined();
    expect(execFileSync("git", ["log", "--format=%s"], { cwd: root, encoding: "utf8" })).toBe(
      "add a\n"
    );
  });

  it("commits without a prompt where commits are allowed and git starts nothing of the repository", async () => {
    const root = repoWithChange(false);
    const ask = vi.fn<PermissionController["ask"]>(async () => true);

    const out = JSON.parse(await askingMiddleware(root, ask)(runHandler(root))!(commitCall));

    expect(out).toMatchObject({ success: true });
    expect(ask).not.toHaveBeenCalled();
    expect(execFileSync("git", ["log", "--format=%s"], { cwd: root, encoding: "utf8" })).toBe(
      "add a\n"
    );
  });

  it("commits nothing when the user declines", async () => {
    const root = repoWithChange();
    const run = vi.fn(runHandler(root));

    const result = await askingMiddleware(root, async () => false)(run)!(commitCall);

    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("denied");
  });

  it("refuses the same call in a run without the middleware, and asks nothing for a read", async () => {
    const root = repoWithChange();
    const bare = JSON.parse(await runHandler(root)(commitCall));
    expect(bare.success).toBe(false);
    expect(bare.error).toContain("no permission channel");

    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    await askingMiddleware(root, ask)(runHandler(root))!(statusCall);
    expect(ask).not.toHaveBeenCalled();
  });
});
