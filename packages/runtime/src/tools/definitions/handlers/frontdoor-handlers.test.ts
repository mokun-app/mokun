import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveGitCall } from "../../tool-selectors.js";
import { resolveShellTaskHandlerName } from "../../shell/shell-task-actions.js";
import { handleShellTool } from "./shell-tool-handlers.js";
import { resolveWebFetchMode } from "./web-tool-handlers.js";

describe("canonical shell_task frontdoor", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("maps every supported action to the existing handler", () => {
    expect(["read", "wait", "stdin", "kill", "list"].map(resolveShellTaskHandlerName)).toEqual([
      "shell_read",
      "shell_wait",
      "shell_stdin",
      "shell_kill",
      "shell_list"
    ]);
    expect(resolveShellTaskHandlerName(" WAIT ")).toBe("shell_wait");
  });

  it("rejects unsupported actions without creating a new task path", () => {
    expect(resolveShellTaskHandlerName("exec")).toBeUndefined();
    expect(resolveShellTaskHandlerName(undefined)).toBeUndefined();
  });

  it("runs stdin payloads through the shell package airlock before any task write", async () => {
    vi.stubEnv("MOKUN_NPM_IGNORE_SCRIPTS", "1");
    const result = await handleShellTool("shell_task", "/work/ws", {
      action: "stdin",
      task_id: "no-such-task",
      input: "npm install typescript"
    });
    // Refused by policy — not "task not found", so the payload never reached a task.
    expect(result).toContain("[BLOCKED:");
    expect(result).not.toContain("task not found");
  });
});

describe("canonical git frontdoor", () => {
  it("resolves every offered action and normalizes the selector", () => {
    expect(
      ["status", "diff", "log", "commit", "push", "pr_review"].map(
        (action) => resolveGitCall("git", { action })?.domain
      )
    ).toEqual(["status", "diff", "log", "commit", "push", "pr_review"]);
    expect(resolveGitCall("git", { action: " STATUS " })?.domain).toBe("status");
    expect(resolveGitCall("git", { action: "pr_review" })?.operation).toBe("fetch_comments");
  });

  it("rejects actions that run through the shell instead", () => {
    for (const action of ["checkout", "branch", "stash", "worktree", "add", null]) {
      expect(resolveGitCall("git", { action }), String(action)).toBeUndefined();
    }
  });
});

describe("canonical web_fetch frontdoor", () => {
  it("keeps normal fetch as the default and resolves collect/scrape modes", () => {
    expect(resolveWebFetchMode({ url: "https://example.test" })).toBe("fetch");
    expect(resolveWebFetchMode({ mode: "collect" })).toBe("collect");
    expect(resolveWebFetchMode({ action: "scrape" })).toBe("scrape");
  });

  it("rejects an unknown explicit mode", () => {
    expect(resolveWebFetchMode({ mode: "monitor" })).toBeUndefined();
  });
});
