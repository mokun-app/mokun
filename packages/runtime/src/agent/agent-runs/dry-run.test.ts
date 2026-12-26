import { describe, expect, it, vi } from "vitest";

import {
  evaluatePermissionRules,
  extractPermissionFacts
} from "../../permissions/permission-rules.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { lookupMcpToolRisk } from "../../tools/mcp-tool-policy.js";
import { composeMiddlewares } from "../tool-middleware.js";
import { createPermissionMiddleware } from "../permission/permission-middleware.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  alwaysAllowRule,
  createDryRunMiddleware,
  describeDryRunCall,
  dryRunAccess,
  type DryRunNote,
  type DryRunSession
} from "./dry-run.js";
import {
  isDryRunCallApproved,
  type DryRunMcpAnswer,
  type DryRunMcpQuestion
} from "./dry-run-mcp.js";

const ROOT = "/ws/project";

function call(name: string, args: Record<string, unknown> = {}): ProviderToolCall {
  return {
    id: `c-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

function session(
  overrides: Partial<DryRunSession> = {}
): DryRunSession & { notes: DryRunNote[]; questions: DryRunMcpQuestion[] } {
  const notes: DryRunNote[] = [];
  const questions: DryRunMcpQuestion[] = [];
  return {
    workspaceRoot: ROOT,
    grants: [],
    mcpServerIdOf: (name) => (name.startsWith("mcp_linear_") ? "linear" : undefined),
    askMcp: async (question) => {
      questions.push(question);
      return "skip";
    },
    onCall: (note) => notes.push(note),
    ...overrides,
    notes,
    questions
  };
}

async function run(current: DryRunSession | undefined, toolCall: ProviderToolCall) {
  const executed = vi.fn(async () => "real result");
  const runner = createDryRunMiddleware(() => current)(executed)!;
  const result = await runner(toolCall);
  return { result, executed };
}

describe("dry run middleware", () => {
  it("runs read-class tools and never executes a write-class builtin", async () => {
    const s = session();
    const read = await run(s, call("workspace_read", { path: "notes.md" }));
    expect(read.executed).toHaveBeenCalledTimes(1);
    expect(read.result).toBe("real result");

    for (const name of ["workspace_replace", "workspace_create", "workspace_move"]) {
      const out = await run(s, call(name, { path: "a.ts", content: "x" }));
      expect(out.executed).not.toHaveBeenCalled();
      expect(out.result).toMatch(/^\[dry run\] /);
    }
    const del = await run(s, call("workspace_delete", { path: "old.md" }));
    expect(del.executed).not.toHaveBeenCalled();
    expect(s.notes.at(-1)).toMatchObject({
      access: "delete",
      simulated: true,
      tool: "workspace_delete"
    });
  });

  it("counts an unknown tool as a write", async () => {
    const s = session();
    const out = await run(s, call("some_future_tool", { x: 1 }));
    expect(out.executed).not.toHaveBeenCalled();
    expect(s.notes[0]).toMatchObject({
      access: "write",
      simulated: true,
      rule: "some_future_tool",
      covered: false
    });
  });

  it("lets an inspect-only shell command run and simulates the rest", async () => {
    const s = session();
    expect((await run(s, call("shell_exec", { command: "ls -la" }))).executed).toHaveBeenCalled();
    const rm = await run(s, call("shell_exec", { command: "rm -rf build" }));
    expect(rm.executed).not.toHaveBeenCalled();
    expect(s.notes.at(-1)!.rule).toBe("Bash(rm -rf build)");
  });

  it("lets a sub-agent spawn through, so its own tools are what gets intercepted", async () => {
    const out = await run(session(), call("spawn_subagent", { task: "x" }));
    expect(out.executed).toHaveBeenCalledTimes(1);
  });

  it("is a pass-through without a session: a normal run is untouched", async () => {
    const out = await run(undefined, call("workspace_delete", { path: "old.md" }));
    expect(out.executed).toHaveBeenCalledTimes(1);
    expect(out.result).toBe("real result");
  });
});

describe("dry run grants", () => {
  it("derives rules for reads outside the folder, pages, searches and writes", () => {
    const s = session();
    const rule = (name: string, args: Record<string, unknown>) =>
      describeDryRunCall(call(name, args), s).note.rule;
    expect(rule("workspace_read", { path: "src/a.ts" })).toBeUndefined();
    expect(rule("workspace_read", { path: "/Users/me/Documents/a.md" })).toBe(
      "Read(//Users/me/Documents/a.md)"
    );
    expect(rule("workspace_replace", { path: "src/a.ts", old_text: "a", new_text: "b" })).toBe(
      `Edit(/${ROOT}/src/a.ts)`
    );
    expect(rule("workspace_delete", { path: "tmp/x.log" })).toBe(`Delete(/${ROOT}/tmp/x.log)`);
    expect(rule("web_fetch", { url: "https://Example.org/page" })).toBe(
      "WebFetch(domain:example.org)"
    );
    expect(rule("web_search", { query: "q" })).toBe("WebSearch");
  });

  it("marks calls the agent's grants already cover, and never lets Edit cover a deletion", () => {
    const s = session({ grants: [`Edit(/${ROOT}/src/**)`, "WebSearch", "mcp__linear"] });
    const note = (name: string, args: Record<string, unknown>) =>
      describeDryRunCall(call(name, args), s).note;
    expect(
      note("workspace_replace", { path: "src/a.ts", old_text: "a", new_text: "b" }).covered
    ).toBe(true);
    expect(
      note("workspace_replace", { path: "docs/a.md", old_text: "a", new_text: "b" }).covered
    ).toBe(false);
    expect(note("workspace_delete", { path: "src/a.ts" }).covered).toBe(false);
    expect(note("web_search", { query: "q" }).covered).toBe(true);
    expect(note("mcp_linear_create", {}).covered).toBe(true);
    expect(note("mcp_linear_create", {}).access).toBeUndefined();
  });

  it("words every simulated call with a label and the argument a person recognises", () => {
    const { note } = describeDryRunCall(call("workspace_delete", { path: "tmp/x.log" }), session());
    expect(note.label).not.toBe("");
    expect(note.argsSummary).toBe("tmp/x.log");
  });

  it("classifies without running anything", () => {
    expect(dryRunAccess("workspace_ls", "{}")).toBe("read");
    expect(dryRunAccess("update_todo_list", "{}")).toBe("read");
  });
});

describe("dry run rules name exactly what was called", () => {
  const rule = (name: string, args: Record<string, unknown>) =>
    describeDryRunCall(call(name, args), session()).note.rule!;
  const covers = (text: string, name: string, args: Record<string, unknown>) =>
    evaluatePermissionRules(
      [parsePermissionRule(text, "allow", "session")!],
      extractPermissionFacts(name, args, [String(args.path)]),
      ROOT
    ) !== undefined;

  it("escapes glob characters so the rule covers that file and no sibling", () => {
    const needed = rule("workspace_replace", {
      path: "docs/[a]*.md",
      old_text: "a",
      new_text: "b"
    });
    expect(needed).not.toContain("**");
    const edit = (path: string) => ({ path, old_text: "a", new_text: "b" });
    expect(covers(needed, "workspace_replace", edit("docs/[a]*.md"))).toBe(true);
    expect(covers(needed, "workspace_replace", edit("docs/a-anything.md"))).toBe(false);
    expect(covers(needed, "workspace_replace", edit("docs/other.md"))).toBe(false);
  });

  it("never names a folder for an edit, a delete or an outside read", () => {
    for (const [name, args] of [
      ["workspace_create", { path: "out/new.md", content: "x" }],
      ["workspace_delete", { path: "out/old.md" }],
      ["workspace_read", { path: "/Users/me/Documents/a.md" }]
    ] as const) {
      expect(rule(name, args)).not.toMatch(/\*/);
    }
  });

  it("names a command ending in a prefix marker literally, never as a prefix rule", () => {
    const { note } = describeDryRunCall(
      call("shell_exec", { command: "rm -rf build:*" }),
      session()
    );
    expect(note.rule).toBe("Bash(rm -rf build:\\*)");
    expect(note.covered).toBe(false);
  });

  it("gives a chain or a write-class shell call without a command no rule", () => {
    expect(
      describeDryRunCall(call("shell_exec", { command: "mkdir out && touch out/a" }), session())
        .note.rule
    ).toBeUndefined();
    expect(describeDryRunCall(call("shell_task", {}), session()).note.rule).toBeUndefined();
    expect(describeDryRunCall(call("enable_mcp_server", {}), session()).note.rule).toBeUndefined();
  });
});

describe("dry run classifies by an allowlist", () => {
  const access = (name: string, args: Record<string, unknown> = {}) =>
    dryRunAccess(name, JSON.stringify(args));

  it("simulates tools that write caches, indexes or memory or run project code", () => {
    for (const name of [
      "extract_memory",
      "workspace_verify_project",
      "scip_index_workspace",
      "workspace_web_smoke",
      "workspace_browser_verify",
      "workspace_environment_check",
      "workspace_package_security_check",
      "workspace_quality_scan",
      "deep_research",
      "shell_kill"
    ]) {
      expect(access(name), name).toBe("write");
    }
  });

  it("simulates a shell task kill and stdin but lets reads and lists run", () => {
    expect(access("shell_task", { action: "kill", task_id: "t1" })).toBe("write");
    expect(access("shell_task", { action: "read", task_id: "t1" })).toBe("read");
    expect(access("shell_task", { action: "list" })).toBe("read");
  });

  it("runs chat cards for real and lists them neither as would-do nor as a grant", async () => {
    const s = session();
    for (const [name, args] of [
      ["create_inline_widget", { kind: "cards", title: "T", items: [{ title: "a" }] }],
      ["suggest_followups", { suggestions: ["x"] }],
      ["show_places", { places: [{ name: "Cafe" }] }],
      ["draft_email", { subject: "Hi", body: "Hello" }],
      ["suggest_side_task", { title: "t", prompt: "p" }],
      ["mark_chapter", { title: "c" }]
    ] as const) {
      const out = await run(s, call(name, args));
      expect(out.executed, name).toHaveBeenCalledTimes(1);
      expect(out.result, name).toBe("real result");
    }
    for (const note of s.notes) {
      expect(note.simulated, note.tool).toBe(false);
      expect(note.rule, note.tool).toBeUndefined();
      expect(note.covered, note.tool).toBe(true);
    }
  });

  it("still simulates writers, a message send and a memory write", () => {
    for (const name of ["workspace_create", "send_session_message", "extract_memory"]) {
      expect(access(name, { path: "a.md", content: "x" }), name).toBe("write");
    }
  });

  it("keeps plain reads running", () => {
    for (const name of ["workspace_read", "workspace_search", "web_search", "recall_memories"]) {
      expect(access(name, { query: "x", path: "a" }), name).toBe("read");
    }
  });
});

describe("the rule 'Always allow' offers", () => {
  const rule = (tool: string, args: Record<string, unknown>) =>
    alwaysAllowRule(tool, JSON.stringify(args), session());

  it("is the narrowest covering rule, never a bare tool for a path, command or site", () => {
    expect(rule("workspace_create", { path: "out/a.md", content: "x" })).toBe(
      "Edit(//ws/project/out/a.md)"
    );
    expect(rule("shell_exec", { command: "npm test" })).toBe("Bash(npm test)");
    expect(rule("web_fetch", { url: "https://docs.example.com/a" })).toBe(
      "WebFetch(domain:docs.example.com)"
    );
    expect(rule("mcp_linear_create", { title: "x" })).toBe("mcp__linear__create");
    expect(rule("web_search", { query: "x" })).toBe("WebSearch");
  });

  it("offers nothing where only a bare tool name would fit", () => {
    expect(rule("shell_exec", { command: "" })).toBeUndefined();
    expect(rule("web_fetch", { url: "not a url" })).toBeUndefined();
    expect(rule("web_fetch", { url: "https://co.uk/x" })).toBeUndefined();
    expect(rule("web_fetch", { url: "https://github.io/x" })).toBeUndefined();
    expect(rule("mcp_unknown_tool", { path: "/etc/x" })).toBeUndefined();
    expect(rule("some_new_tool", { filepath: "/etc/x" })).toBeUndefined();
    expect(rule("some_new_tool", { note: "hi" })).toBe("some_new_tool");
  });
});

describe("an MCP call in a dry run asks the person instead of trusting a hint", () => {
  const answering = (answers: DryRunMcpAnswer[], extra: Partial<DryRunSession> = {}) => {
    const queue = [...answers];
    const s = session({
      mcpHintOf: (name) => (name === "mcp_linear_list" ? "reads" : undefined),
      ...extra
    });
    s.askMcp = async (question) => {
      s.questions.push(question);
      return queue.shift() ?? "skip";
    };
    return s;
  };
  const withId = (name: string, id: string, args: Record<string, unknown> = {}) => ({
    ...call(name, args),
    id
  });

  it("asks once per tool: run executes the call, proposes a named tool rule and approves the call id", async () => {
    const s = answering(["run"]);
    const first = await run(s, withId("mcp_linear_create", "a", { name: "Fix login" }));
    const second = await run(s, withId("mcp_linear_create", "b", { name: "Other" }));
    expect(first.executed).toHaveBeenCalledTimes(1);
    expect(second.executed).toHaveBeenCalledTimes(1);
    expect(s.questions).toHaveLength(1);
    expect(s.questions[0]).toMatchObject({
      callId: "a",
      toolName: "mcp_linear_create",
      argsSummary: "Fix login"
    });
    expect(s.notes.map((n) => [n.simulated, n.rule, n.covered, n.declined])).toEqual([
      [false, "mcp__linear__create", false, undefined],
      [false, "mcp__linear__create", false, undefined]
    ]);
    expect(isDryRunCallApproved(s, "a")).toBe(true);
    expect(isDryRunCallApproved(s, "b")).toBe(true);
    expect(isDryRunCallApproved(s, "zzz")).toBe(false);
  });

  it("skip returns the marked result, lists the call as declined and approves nothing", async () => {
    const s = answering(["skip"]);
    const out = await run(s, withId("mcp_linear_drop", "d", { name: "Old project" }));
    expect(out.executed).not.toHaveBeenCalled();
    expect(out.result).toMatch(/^\[dry run\] mcp_linear_drop was not run/);
    expect(s.notes[0]).toMatchObject({
      simulated: true,
      declined: true,
      argsSummary: "Old project"
    });
    expect(isDryRunCallApproved(s, "d")).toBe(false);
    // Asked once: the skip holds for the tool.
    await run(s, withId("mcp_linear_drop", "e"));
    expect(s.questions).toHaveLength(1);
  });

  it("asks per tool and carries the server's hint only when it declared one", async () => {
    const s = answering(["run", "skip"]);
    await run(s, withId("mcp_linear_list", "l"));
    await run(s, withId("mcp_linear_create", "c"));
    expect(s.questions.map((q) => [q.toolName, q.hint])).toEqual([
      ["mcp_linear_list", "reads"],
      ["mcp_linear_create", undefined]
    ]);
  });

  it("shares one question between parallel calls of the same tool", async () => {
    const s = answering(["run"]);
    const [x, y] = await Promise.all([
      run(s, withId("mcp_linear_create", "p1")),
      run(s, withId("mcp_linear_create", "p2"))
    ]);
    expect(s.questions).toHaveLength(1);
    expect(x.executed).toHaveBeenCalledTimes(1);
    expect(y.executed).toHaveBeenCalledTimes(1);
    expect(isDryRunCallApproved(s, "p2")).toBe(true);
  });

  it("does not let an answer outlive its dry run", async () => {
    const first = answering(["run"]);
    await run(first, withId("mcp_linear_create", "a"));
    const next = answering(["skip"]);
    const out = await run(next, withId("mcp_linear_create", "b"));
    expect(next.questions).toHaveLength(1);
    expect(out.executed).not.toHaveBeenCalled();
    expect(isDryRunCallApproved(next, "a")).toBe(false);
  });

  it("answers nothing when the run is cancelled and asks again on the next call", async () => {
    const s = answering(["cancelled", "run"]);
    const gone = await run(s, withId("mcp_linear_create", "a"));
    expect(gone.executed).not.toHaveBeenCalled();
    expect(gone.result).toBe("[permission denied: run cancelled]");
    expect(s.notes).toEqual([]);
    const back = await run(s, withId("mcp_linear_create", "b"));
    expect(back.executed).toHaveBeenCalledTimes(1);
    expect(s.questions).toHaveLength(2);
  });

  it("simulates a builtin write without asking", async () => {
    const s = answering([]);
    const out = await run(
      s,
      call("workspace_replace", { path: "a.ts", old_text: "a", new_text: "b" })
    );
    expect(out.executed).not.toHaveBeenCalled();
    expect(s.questions).toEqual([]);
  });
});

describe("a dry run's answer and the ordinary permission dialog", () => {
  const compose = (answer: DryRunMcpAnswer, alwaysAllowed: string[]) => {
    const ask = vi.fn(async () => answer);
    const s = session({ askMcp: ask });
    const dialogs = vi.fn(async () => true);
    const executed = vi.fn(async () => "real result");
    const permission = createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      { ask: dialogs },
      {},
      undefined,
      undefined,
      undefined,
      ROOT,
      undefined,
      (name) => lookupMcpToolRisk(name, alwaysAllowed),
      undefined,
      (id) => isDryRunCallApproved(s, id)
    );
    const runner = composeMiddlewares([createDryRunMiddleware(() => s), permission], executed);
    return { runner, dialogs, executed, ask, s };
  };

  it("asks for a globally always-allowed MCP tool, and then does not ask a second time", async () => {
    const { runner, dialogs, executed, ask, s } = compose("run", ["mcp_linear_create"]);
    expect(await runner(call("mcp_linear_create", { name: "x" }))).toBe("real result");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(s.notes).toHaveLength(1);
    expect(executed).toHaveBeenCalledTimes(1);
    expect(dialogs).not.toHaveBeenCalled();
  });

  it("never lets a skipped call reach the executor or the dialog", async () => {
    const { runner, dialogs, executed } = compose("skip", ["mcp_linear_create"]);
    expect(await runner(call("mcp_linear_create"))).toMatch(/^\[dry run\]/);
    expect(executed).not.toHaveBeenCalled();
    expect(dialogs).not.toHaveBeenCalled();
  });

  it("keeps the ordinary dialog for a call the person did not approve", async () => {
    const s = session({ askMcp: async () => "run" });
    const dialogs = vi.fn(async () => true);
    const permission = createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      { ask: dialogs },
      {},
      undefined,
      undefined,
      undefined,
      ROOT,
      undefined,
      (name) => lookupMcpToolRisk(name, []),
      undefined,
      (id) => isDryRunCallApproved(s, id)
    );
    await permission(async () => "ran")!(call("mcp_linear_create"));
    expect(dialogs).toHaveBeenCalledTimes(1);
  });
});
