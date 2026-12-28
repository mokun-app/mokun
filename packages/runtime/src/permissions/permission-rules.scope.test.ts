import { describe, expect, it } from "vitest";

import { withholdListedBlocks } from "../agent/provenance/listed-file-blocks.js";
import { GIT_ACTIONS, GIT_OPERATIONS } from "../tools/tool-selectors.js";
import { gitCallCommandLines } from "../tools/git-call-command-lines.js";
import {
  FILE_LISTING_READ_TOOLS,
  READ_TARGET_ARGUMENTS
} from "../tools/tool-effects-read-targets.js";
import { resolveToolCallEffects, TOOL_EFFECTS } from "../tools/tool-effects.js";
import {
  deniedListingPredicate,
  evaluatePermissionRules,
  extractPermissionFacts,
  type ParsedPermissionRule,
  type PermissionRuleDecision
} from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

const ROOT = "/work/space";

function rule(raw: string, decision: PermissionRuleDecision = "deny"): ParsedPermissionRule {
  const parsed = parsePermissionRule(raw, decision, "user");
  if (!parsed) throw new Error(`rule did not parse: ${raw}`);
  return parsed;
}

function decide(
  rules: ParsedPermissionRule[],
  tool: string,
  args: Record<string, unknown>
): string | undefined {
  return evaluatePermissionRules(rules, extractPermissionFacts(tool, args), ROOT, "linux")
    ?.decision;
}

describe("a write whose path is a folder above the ruled place", () => {
  const edit = [rule("Edit(.github/workflows/**)")];

  it.each([
    ["moving the folder", "workspace_move", { from: ".github", to: "zz" }],
    ["deleting it recursively", "workspace_delete", { path: ".github", recursive: true }],
    ["deleting the workspace", "workspace_delete", { paths: ["."] }],
    ["moving a file out", "workspace_move", { from: ".github/workflows/ci.yml", to: "b" }],
    ["moving a file in", "workspace_move", { from: "a", to: ".github/workflows/ci.yml" }],
    ["writing a folder that holds it", "workspace_create", { path: ".github" }]
  ])("is denied: %s", (_label, tool, args) => {
    expect(decide(edit, tool, args)).toBe("deny");
  });

  it("asks under an ask rule", () => {
    expect(decide([rule("Edit(.github/**)", "ask")], "workspace_delete", { path: "." })).toBe(
      "ask"
    );
  });

  it("leaves a sibling folder alone", () => {
    expect(decide(edit, "workspace_delete", { path: "docs", recursive: true })).toBeUndefined();
    expect(decide(edit, "workspace_move", { from: "docs", to: "zz" })).toBeUndefined();
  });

  it("does not turn an allow rule into a match", () => {
    const allow = [rule("Edit(.github/workflows/**)", "allow")];
    expect(decide(allow, "workspace_delete", { path: ".github" })).toBeUndefined();
  });

  it("holds for a bare relative path of a glob with a wildcard first", () => {
    expect(decide([rule("Edit(**/.env)")], "workspace_delete", { path: "." })).toBe("deny");
    expect(
      decide([rule("Edit(**/.env)")], "workspace_create", { path: "src/a.ts" })
    ).toBeUndefined();
  });
});

describe("a search or listing whose scope holds a denied place", () => {
  const read = [rule("Read(secrets/**)"), rule("Read(**/.env)")];

  it.each([
    ["workspace_search", { pattern: "KEY" }],
    ["workspace_search", { pattern: "KEY", path: "." }],
    ["workspace_search", { pattern: "KEY", path: "s*" }],
    ["workspace_search_structural", { pattern: "x" }],
    ["search_project_knowledge", { query: "KEY" }],
    ["workspace_ls", { path: "." }],
    ["project_map", {}]
  ])("%s %j runs and its result is filtered", (tool, args) => {
    const facts = extractPermissionFacts(tool, args);
    expect(facts.listsResults).toBe(true);
    expect(evaluatePermissionRules(read, facts, ROOT, "linux")).toBeUndefined();
    const denied = deniedListingPredicate(
      read,
      { ...facts, toolName: "workspace_search" },
      ROOT,
      "linux"
    );
    expect(denied?.("secrets/a.txt")).toBe(true);
    expect(denied?.("pkg/.env")).toBe(true);
    expect(denied?.("src/a.ts")).toBe(false);
  });

  it("still denies a search that names the denied place", () => {
    expect(decide(read, "workspace_search", { pattern: "K", path: "secrets" })).toBe("deny");
  });

  it("runs a pathless search under an ask rule and withholds the hits there", () => {
    const ask = [rule("Read(secrets/**)", "ask")];
    expect(decide(ask, "workspace_search", { pattern: "K" })).toBeUndefined();
    const facts = extractPermissionFacts("workspace_search", { pattern: "K" });
    const asked = deniedListingPredicate(ask, facts, ROOT, "linux", "ask");
    expect(asked?.("secrets/a.txt")).toBe(true);
    expect(asked?.("src/a.ts")).toBe(false);
    expect(deniedListingPredicate(ask, facts, ROOT, "linux")).toBeUndefined();
    expect(decide(ask, "workspace_search", { pattern: "K", path: "secrets" })).toBe("ask");
    expect(decide(ask, "workspace_read", { path: "secrets/a.txt" })).toBe("ask");
  });

  it("gives only file sweeps an implicit workspace subject", () => {
    const ask = [rule("Read(**)", "ask")];
    expect(extractPermissionFacts("workspace_verify_project", {}).paths).toEqual(["."]);
    expect(extractPermissionFacts("workplan", {}).paths).toBeUndefined();
    expect(extractPermissionFacts("list_sessions", {}).listsResults).toBeUndefined();
    expect(decide(ask, "workplan", {})).toBeUndefined();
  });

  it("asks, unverifiable, for a reader whose result is not filtered", () => {
    const facts = extractPermissionFacts("workspace_read", { path: "." });
    expect(evaluatePermissionRules(read, facts, ROOT, "linux")).toMatchObject({
      decision: "ask",
      unverifiable: true
    });
  });
});

describe("the result of a search drops what lies under a denied path", () => {
  const denied = (path: string): boolean => path.startsWith("secrets/");

  it("removes hit lines and their context from text output", () => {
    const text = [
      "src/a.ts:3: const key = 1",
      "secrets/k.txt:1: KEY=abc",
      "  context under the secret",
      "src/b.ts:9: other"
    ].join("\n");
    const out = withholdListedBlocks(text, denied);
    expect(out.withheld).toBe(1);
    expect(out.content).toBe("src/a.ts:3: const key = 1\nsrc/b.ts:9: other");
  });

  it("removes hits from a JSON result and keeps its other fields", () => {
    const json = JSON.stringify({
      success: true,
      results: [
        { file: "src/a.ts", line: 3, text: "x" },
        { file: "secrets/k.txt", line: 1, text: "KEY=abc" }
      ]
    });
    const out = withholdListedBlocks(json, denied);
    expect(out.withheld).toBe(1);
    expect(JSON.parse(out.content)).toEqual({
      success: true,
      results: [{ file: "src/a.ts", line: 3, text: "x" }]
    });
  });

  it("returns a result that lists nothing denied unchanged", () => {
    const text = "src/a.ts:3: x";
    expect(withholdListedBlocks(text, denied)).toEqual({ content: text, withheld: 0 });
    expect(withholdListedBlocks("No matches found", denied).withheld).toBe(0);
  });
});

describe("rules that name a family decide on the call, not on a static tool list", () => {
  const bareEdit = [rule("Edit")];

  /** One call per row of the registry that resolves its effects per call and can write. */
  const WRITING_VARIANTS: Record<string, Record<string, unknown>> = {
    web_fetch: { url: "https://example.com", mode: "collect", path: "locked/out" },
    read_skill_file: { skill: "s", path: "x", to: "locked/y" },
    workspace_bootstrap_stack: { action: "bootstrap", path: "locked" },
    run_analysis: { code: "1", output_file: "locked/o" },
    artifact: { action: "patch", path: "locked/a.html", replacements: [] }
  };
  /** Rows that resolve per call and never write files (they act elsewhere). */
  const NEVER_WRITING = ["git", "shell_task", "browser", "session", "debug_program"];

  it("names every row with a resolveCall as writing or never writing", () => {
    const resolving = Object.entries(TOOL_EFFECTS)
      .filter(([, spec]) => spec.resolveCall)
      .map(([name]) => name);
    for (const name of resolving) {
      expect([...Object.keys(WRITING_VARIANTS), ...NEVER_WRITING], name).toContain(name);
    }
  });

  it.each(Object.entries(WRITING_VARIANTS))("%s writes and is covered by Edit", (tool, args) => {
    expect(resolveToolCallEffects(tool, args)?.writesFiles).toBe(true);
    expect(decide(bareEdit, tool, args)).toBe("deny");
    expect(decide([rule("Write")], tool, args)).toBe("deny");
  });

  it.each([
    ["web_fetch", { url: "https://example.com" }],
    ["read_skill_file", { skill: "s", path: "x" }]
  ])("%s without a write is not an edit", (tool, args) => {
    expect(decide(bareEdit, tool, args)).toBeUndefined();
  });

  it("judges the path of the write by the rule's glob", () => {
    const locked = [rule("Edit(locked/**)")];
    expect(
      decide(locked, "web_fetch", {
        url: "https://e.com",
        mode: "collect",
        notes_path: "locked/n.md"
      })
    ).toBe("deny");
    expect(
      decide(locked, "web_fetch", { url: "https://e.com", mode: "collect", path: "free/out" })
    ).toBeUndefined();
    expect(decide(locked, "read_skill_file", { skill: "s", path: "x", to: "locked/y" })).toBe(
      "deny"
    );
  });

  it("does not widen an allow grant", () => {
    const allow = [rule("Edit", "allow")];
    expect(decide(allow, "web_fetch", WRITING_VARIANTS.web_fetch!)).toBeUndefined();
  });
});

describe("every path-bearing tool meets a deny rule through an ancestor or a missing path", () => {
  const writers = Object.entries(TOOL_EFFECTS).filter(
    ([, spec]) => spec.writesFiles && (spec.pathArguments.length > 0 || spec.writeScopeArguments)
  );

  function ancestorArgs(spec: (typeof writers)[number][1]): Record<string, unknown> {
    const args: Record<string, unknown> = {};
    for (const arg of spec.pathArguments) {
      if (arg.kind === "path") args[arg.key] = ".";
      else if (arg.kind === "paths") args[arg.key] = ["."];
      else if (arg.kind === "nested") args[arg.key] = [{ [arg.pathKey]: "." }];
    }
    for (const key of spec.writeScopeArguments ?? []) args[key] = ["."];
    return args;
  }

  it.each(writers)(
    "%s: the workspace as its path is denied under Edit(locked/**)",
    (tool, spec) => {
      const args = ancestorArgs(spec);
      if (Object.keys(args).length === 0) return;
      expect(decide([rule("Edit(locked/**)")], tool, args)).toBe("deny");
    }
  );

  it("workspace_revert names the workspace when it names no path, and its paths when it does", () => {
    const locked = [rule("Edit(locked/**)")];
    expect(decide(locked, "workspace_revert", { scope: "current_submit", cause: "x" })).toBe(
      "deny"
    );
    expect(
      decide(locked, "workspace_revert", {
        scope: "current_submit",
        cause: "x",
        paths: ["locked/a"]
      })
    ).toBe("deny");
    expect(
      decide(locked, "workspace_revert", { scope: "current_submit", cause: "x", paths: ["src/a"] })
    ).toBeUndefined();
  });

  const readers = Object.keys(READ_TARGET_ARGUMENTS);
  it.each(readers)("%s: a folder read is never silently allowed under Read(locked/**)", (tool) => {
    const key = READ_TARGET_ARGUMENTS[tool]![0]!;
    const facts = extractPermissionFacts(tool, { [key]: key === "paths" ? ["."] : "." });
    const verdict = evaluatePermissionRules([rule("Read(locked/**)")], facts, ROOT, "linux");
    expect(verdict?.decision === "ask" || verdict?.decision === "deny" || facts.listsResults).toBe(
      true
    );
  });

  it.each([...FILE_LISTING_READ_TOOLS])("%s: the pathless call is filtered", (tool) => {
    const facts = extractPermissionFacts(tool, { pattern: "x", query: "x" });
    expect(facts.listsResults).toBe(true);
    expect(
      deniedListingPredicate([rule("Read(locked/**)")], { toolName: tool }, ROOT, "linux")
    ).toBeDefined();
  });
});

describe("the git frontdoor is judged as the command line it runs", () => {
  const CALLS: Array<[string, Record<string, unknown>, string]> = [
    ["status", { action: "status" }, "git status"],
    ["diff", { action: "diff", staged: true }, "git diff"],
    ["log", { action: "log" }, "git log"],
    ["commit", { action: "commit", message: "x" }, "git commit"],
    ["push", { action: "push", force: true }, "git push"],
    ["pr create", { action: "pr_review", operation: "create", title: "t" }, "gh pr create"],
    ["pr comments", { action: "pr_review", operation: "fetch_comments" }, "gh pr view"],
    ["pr checks", { action: "pr_review", operation: "checks" }, "gh pr view"],
    ["pr ci logs", { action: "pr_review", operation: "ci_logs" }, "gh run view"]
  ];

  it("has a command line for every action and operation the frontdoor offers", () => {
    for (const action of GIT_ACTIONS) {
      const operations = GIT_OPERATIONS[action] ?? [undefined];
      for (const operation of operations) {
        const lines = gitCallCommandLines("git", { action, ...(operation ? { operation } : {}) });
        expect(lines.length, `${action}/${operation}`).toBeGreaterThan(0);
      }
    }
    expect(gitCallCommandLines("git", { action: "restore" })).toEqual([]);
    expect(gitCallCommandLines("workspace_read", { action: "push" })).toEqual([]);
  });

  it.each(CALLS)("%s runs under a Bash deny rule for its command", (_label, args, prefix) => {
    const set = [rule(`Bash(${prefix}:*)`)];
    expect(decide(set, "git", args)).toBe("deny");
  });

  it("does not match a different subcommand", () => {
    expect(decide([rule("Bash(git push:*)")], "git", { action: "commit", message: "x" })).toBe(
      undefined
    );
  });

  it("asks under an ask rule and carries the pushed remote", () => {
    expect(decide([rule("Bash(git push origin:*)", "ask")], "git", { action: "push" })).toBe("ask");
    expect(
      decide([rule("Bash(git push upstream:*)", "ask")], "git", {
        action: "push",
        remote: "upstream"
      })
    ).toBe("ask");
  });

  it("a Bash allow rule grants the git tool nothing, and a bare Bash deny leaves it alone", () => {
    expect(decide([rule("Bash(git push:*)", "allow")], "git", { action: "push" })).toBeUndefined();
    expect(decide([rule("Bash")], "git", { action: "status" })).toBeUndefined();
  });

  it("still judges the staged paths of a commit", () => {
    expect(
      decide([rule("Bash(git add:*)")], "git", { action: "commit", message: "x", paths: ["a.ts"] })
    ).toBe("deny");
    expect(
      decide([rule("Bash(git add:*)")], "git", { action: "commit", message: "x", stageAll: true })
    ).toBe("deny");
  });
});
