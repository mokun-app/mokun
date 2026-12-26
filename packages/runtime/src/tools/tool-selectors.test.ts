import { describe, expect, it } from "vitest";

import {
  resolveToolCallRisk,
  DEFAULT_TOOL_RISK_MAP
} from "../agent/turn/tool-call/tool-risk-map.js";
import { leavesSandbox, resolveGitCall, resolveWebFetchMode } from "./tool-selectors.js";
import { resolveToolCallEffects, toolCallIsReadOnly, toolCallWritesFiles } from "./tool-effects.js";

describe("shared selector plane — the registry classifies what the handler executes", () => {
  it("web_fetch: a null/empty mode falls through to its action alias on both sides", () => {
    for (const args of [
      { mode: null, action: "collect" },
      { mode: "", action: "collect" },
      { mode: " COLLECT " },
      { action: "Collect" }
    ]) {
      expect(resolveWebFetchMode(args), JSON.stringify(args)).toBe("collect");
      expect(toolCallWritesFiles("web_fetch", args), JSON.stringify(args)).toBe(true);
    }
    expect(resolveWebFetchMode({})).toBe("fetch");
    expect(resolveWebFetchMode({ mode: "monitor" })).toBeUndefined();
    expect(resolveWebFetchMode({ mode: 5 })).toBeUndefined();
    expect(toolCallWritesFiles("web_fetch", { mode: "monitor" })).toBe(false);
  });

  it("git: the frontdoor defaults its sub-operation, case/space-normalized like the handler", () => {
    expect(resolveGitCall("git", { action: " Pr_Review " })).toEqual({
      domain: "pr_review",
      operation: "fetch_comments"
    });
    expect(resolveGitCall("git", { action: "commit" })).toEqual({
      domain: "commit",
      operation: ""
    });
    expect(resolveGitCall("git_commit", { action: "commit" })).toBeUndefined();
  });

  it("only commit, push and a PR create leave the sandbox", () => {
    const leaves = (args: Record<string, unknown>) => leavesSandbox(resolveGitCall("git", args));
    for (const args of [
      { action: "commit" },
      { action: "push" },
      { action: "pr_review", operation: "create" }
    ]) {
      expect(leaves(args), JSON.stringify(args)).toBe(true);
    }
    for (const args of [
      { action: "status" },
      { action: "diff" },
      { action: "log" },
      { action: "pr_review" },
      { action: "pr_review", operation: "ci_logs" },
      { action: "stash" },
      {}
    ]) {
      expect(leaves(args), JSON.stringify(args)).toBe(false);
    }
  });

  it("git reads are read-only calls; commits/pushes mutate the repository", () => {
    for (const args of [
      { action: "status" },
      { action: "diff" },
      { action: "log" },
      { action: "pr_review" },
      { action: "stash" },
      {}
    ]) {
      expect(toolCallIsReadOnly("git", args), JSON.stringify(args)).toBe(true);
    }
    for (const args of [
      { action: "commit", message: "x" },
      { action: "push" },
      { action: "pr_review", operation: "create" }
    ]) {
      expect(toolCallIsReadOnly("git", args), JSON.stringify(args)).toBe(false);
      expect(resolveToolCallEffects("git", args)?.writesFiles).toBe(false);
    }
  });
});

describe("per-call permission risk", () => {
  const risk = (tool: string, args: unknown) =>
    resolveToolCallRisk(tool, JSON.stringify(args), DEFAULT_TOOL_RISK_MAP);

  it("read-only git actions are low (no prompt), mutating ones keep their tier", () => {
    expect(risk("git", { action: "status" })).toBe("low");
    expect(risk("git", { action: "log" })).toBe("low");
    expect(risk("git", { action: "commit", message: "m" })).toBe("medium");
    expect(risk("git", { action: "push" })).toBe("medium");
    expect(risk("git", { action: "pr_review", operation: "create" })).toBe("medium");
  });

  it("rows without per-call resolution answer from the map unchanged", () => {
    expect(risk("workspace_delete", { path: "a" })).toBe("low");
    expect(risk("shell_stdin", { task_id: "t", input: "x" })).toBe("medium");
    expect(risk("workspace_create", { path: "a", content: "" })).toBe("low");
    expect(risk("shell_exec", { command: "ls" })).toBe("medium");
    expect(risk("not_a_tool", {})).toBeUndefined();
  });
});
