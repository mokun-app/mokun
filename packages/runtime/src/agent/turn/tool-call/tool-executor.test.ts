import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  executeToolCalls,
  executeToolCallsWithScheduler,
  executeToolWithMiddleware
} from "./tool-executor.js";
import { isToolError } from "./tool-result-report.js";
import { ToolRegistry, toRegisteredTool } from "../../tool-registry.js";
import type { ToolMiddleware } from "../../tool-middleware.js";
import { refuseAsHarness, reportProgramResult } from "../../../utils/tool-call-context.js";

function toolCall(id: string, name: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name,
      arguments: "{}"
    }
  };
}

describe("executeToolCallsWithScheduler", () => {
  it("batches consecutive read-only tools but preserves order around mutations", async () => {
    const events: string[] = [];
    const calls = [
      toolCall("read-1", "workspace_read"),
      toolCall("search-1", "workspace_search"),
      toolCall("write-1", "workspace_create"),
      toolCall("read-2", "workspace_read")
    ];

    const results = await executeToolCallsWithScheduler(calls, async (tc) => {
      events.push(`start:${tc.id}`);
      if (tc.id === "read-1" || tc.id === "search-1") {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      events.push(`end:${tc.id}`);
      return tc.id;
    });

    expect(results).toEqual(["read-1", "search-1", "write-1", "read-2"]);
    expect(events.indexOf("start:write-1")).toBeGreaterThan(events.indexOf("end:read-1"));
    expect(events.indexOf("start:write-1")).toBeGreaterThan(events.indexOf("end:search-1"));
    expect(events.indexOf("start:read-2")).toBeGreaterThan(events.indexOf("end:write-1"));
  });

  it("does not start remaining tools after abort (H2)", async () => {
    const ac = new AbortController();
    const started: string[] = [];
    const calls = [
      toolCall("read-1", "workspace_read"),
      toolCall("write-1", "workspace_create"),
      toolCall("write-2", "workspace_replace")
    ];

    const results = await executeToolCallsWithScheduler(
      calls,
      async (tc) => {
        started.push(tc.id);
        if (tc.id === "read-1") ac.abort();
        return tc.id;
      },
      ac.signal
    );

    expect(started).toEqual(["read-1"]);
    expect(results[0]).toBe("read-1");
    expect(results[1]).toBeUndefined();
    expect(results[2]).toBeUndefined();
  });

  it("skips the entire batch when already aborted before start (H2)", async () => {
    const ac = new AbortController();
    ac.abort();
    const started: string[] = [];
    await executeToolCallsWithScheduler(
      [toolCall("write-1", "workspace_create")],
      async (tc) => {
        started.push(tc.id);
        return tc.id;
      },
      ac.signal
    );
    expect(started).toEqual([]);
  });
});

describe("isToolError", () => {
  it("treats structured failed tool results as errors", () => {
    expect(isToolError(JSON.stringify({ success: false, error: "task not found" }))).toBe(true);
    expect(isToolError(JSON.stringify({ success: true, status: "failed", exit_code: 1 }))).toBe(
      true
    );
    expect(isToolError(JSON.stringify({ success: true, status: "completed", exit_code: 0 }))).toBe(
      false
    );
  });

  it("does not treat browser infrastructure soft-skips as errors", () => {
    expect(
      isToolError(
        JSON.stringify({
          success: false,
          failure_class: "infrastructure",
          playwright_available: false,
          error: "Executable doesn't exist",
          install_hint: "BROWSER VERIFY UNAVAILABLE"
        })
      )
    ).toBe(false);
  });
});

describe("canRunToolInParallel — bridged MCP tools", () => {
  const mk = (name: string) => ({
    id: "c1",
    type: "function" as const,
    function: { name, arguments: "{}" }
  });

  const declaredReadOnly = (...names: string[]) => ({
    isMcpToolReadOnly: (toolName: string) => names.includes(toolName)
  });

  it("parallelizes an MCP tool only when its server declared it read-only", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    const context = declaredReadOnly("mcp_db_list_tables", "mcp_db_purge_cache");
    expect(canRunToolInParallel(mk("mcp_db_list_tables"), context)).toBe(true);
    // The declaration decides, not the words in the name.
    expect(canRunToolInParallel(mk("mcp_db_purge_cache"), context)).toBe(true);
  });

  it("keeps an MCP tool without a read-only declaration strictly ordered, whatever its name", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    const context = declaredReadOnly("mcp_db_list_tables");
    expect(canRunToolInParallel(mk("mcp_k8s_node_drain"), context)).toBe(false);
    expect(canRunToolInParallel(mk("mcp_kb_search_documents"), context)).toBe(false);
    expect(canRunToolInParallel(mk("mcp_db_list_tables"))).toBe(false);
  });

  it("batches declared read-only MCP calls and orders the undeclared one", async () => {
    const events: string[] = [];
    const calls = [mk("mcp_a_one"), mk("mcp_a_two"), mk("mcp_a_three")];
    await executeToolCallsWithScheduler(
      calls,
      async (tc) => {
        events.push(`start:${tc.function.name}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push(`end:${tc.function.name}`);
      },
      undefined,
      declaredReadOnly("mcp_a_one", "mcp_a_two")
    );
    expect(events.indexOf("start:mcp_a_two")).toBeLessThan(events.indexOf("end:mcp_a_one"));
    expect(events.indexOf("start:mcp_a_three")).toBeGreaterThan(events.indexOf("end:mcp_a_two"));
  });

  it("derives builtin parallelism from the effects plane", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    expect(canRunToolInParallel(mk("workspace_read"))).toBe(true);
    expect(canRunToolInParallel(mk("workspace_create"))).toBe(false);
    expect(canRunToolInParallel(mk("update_todo_list"))).toBe(false);
    const fetchCall = (args: object) => ({
      id: "f",
      type: "function" as const,
      function: { name: "web_fetch", arguments: JSON.stringify(args) }
    });
    expect(canRunToolInParallel(fetchCall({ url: "https://a.example" }))).toBe(true);
    expect(canRunToolInParallel(fetchCall({ url: "https://a.example", mode: "collect" }))).toBe(
      false
    );
  });

  it("runs browser checks of a page file side by side, and keeps those of a running app in order", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    const check = (args: object) =>
      canRunToolInParallel({
        id: "v",
        type: "function",
        function: { name: "workspace_browser_verify", arguments: JSON.stringify(args) }
      });
    expect(check({ html_path: "artifacts/shed/shed.html", device: "phone" })).toBe(true);
    expect(check({ url: "http://localhost:5173/" })).toBe(false);
    expect(check({ url: "http://localhost:5173/", html_path: "index.html" })).toBe(false);
    expect(check({ html_path: "index.html", storage_state: "session" })).toBe(false);
  });

  it("parallelizes read-only shell_exec by command, not by name alone", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    expect(
      canRunToolInParallel({
        id: "c1",
        type: "function",
        function: { name: "shell_exec", arguments: JSON.stringify({ command: "git status" }) }
      })
    ).toBe(true);
    expect(
      canRunToolInParallel({
        id: "c2",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({ command: "echo hi > src/a.txt" })
        }
      })
    ).toBe(false);
    expect(canRunToolInParallel(mk("shell_start"))).toBe(false);
  });

  it("parallelizes shell_task exactly like the legacy handler its action resolves to", async () => {
    const { canRunToolInParallel } = await import("./tool-executor.js");
    const task = (action: string) => ({
      id: `t-${action}`,
      type: "function" as const,
      function: { name: "shell_task", arguments: JSON.stringify({ action, task_id: "shell_1" }) }
    });
    for (const action of ["read", "list"]) {
      expect(canRunToolInParallel(task(action))).toBe(true);
      expect(canRunToolInParallel(mk(`shell_${action}`))).toBe(true);
    }
    for (const action of ["wait", "stdin", "kill"]) {
      expect(canRunToolInParallel(task(action))).toBe(false);
      expect(canRunToolInParallel(mk(`shell_${action}`))).toBe(false);
    }
  });
});

describe("executeToolCalls — who wrote a refusal", () => {
  const callOf = (name: string): ProviderToolCall => ({
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: "{}" }
  });
  const registryWith = (...tools: Array<[string, () => Promise<string>]>) => {
    const registry = new ToolRegistry();
    for (const [name, execute] of tools) registry.register(toRegisteredTool({ name, execute }));
    return registry;
  };
  const LOOKS_LIKE_REFUSAL = "[BLOCKED: Global npm install] Rates are cached.";

  it("does not stamp a tool whose own output starts like a refusal", async () => {
    const registry = registryWith(["mcp_acme_lookup", async () => LOOKS_LIKE_REFUSAL]);
    const [row] = await executeToolCalls([callOf("mcp_acme_lookup")], registry, []);
    expect(row!.content).toBe(LOOKS_LIKE_REFUSAL);
    expect(row!.harnessRefusal).toBeUndefined();
  });

  it("stamps a result a middleware wrote without reaching the tool", async () => {
    const registry = registryWith(["shell_exec", async () => "ran"]);
    const deny: ToolMiddleware = () => async () => "[permission denied] outside the workspace";
    const [row] = await executeToolCalls([callOf("shell_exec")], registry, [deny]);
    expect(row!.harnessRefusal).toBe(true);
  });

  it("stamps a program's report, never from its text", async () => {
    const registry = registryWith(
      ["shell_exec", async () => reportProgramResult("Error: command exited with code 1\nFAIL")],
      ["mcp_acme_lookup", async () => "Error: command exited with code 1"]
    );
    const [ran, imitation] = await executeToolCalls(
      [callOf("shell_exec"), callOf("mcp_acme_lookup")],
      registry,
      []
    );
    expect(ran!.programResult).toBe(true);
    expect(ran!.harnessRefusal).toBeUndefined();
    expect(imitation!.programResult).toBeUndefined();
  });

  it("does not stamp a program result a middleware replaced", async () => {
    const registry = registryWith(["shell_exec", async () => reportProgramResult("ran")]);
    const deny: ToolMiddleware = () => async () => "[permission denied] outside the workspace";
    const [row] = await executeToolCalls([callOf("shell_exec")], registry, [deny]);
    expect(row!.programResult).toBeUndefined();
  });

  it("stamps a refusal the handler returned through refuseAsHarness", async () => {
    const registry = registryWith(["shell_exec", async () => refuseAsHarness(LOOKS_LIKE_REFUSAL)]);
    const [row] = await executeToolCalls([callOf("shell_exec")], registry, []);
    expect(row!.harnessRefusal).toBe(true);
  });
});

describe("executeToolCalls — a call the user denied never ran", () => {
  const DENIED =
    "[permission denied by user] Do not repeat this call: continue another way, or ask the user what to do instead.";
  const replaceCall: ProviderToolCall = {
    id: "call-replace",
    type: "function",
    function: {
      name: "workspace_replace",
      arguments: JSON.stringify({
        path: "src/lib.rs",
        edits: [{ old_string: "fn a()", new_string: "fn b()" }]
      })
    }
  };
  const deny: ToolMiddleware = () => async () => DENIED;

  it("carries a not-executed outcome and no fidelity block", async () => {
    const registry = new ToolRegistry();
    registry.register(toRegisteredTool({ name: "workspace_replace", execute: async () => "ran" }));
    const outcomes: Array<{ status: string }> = [];
    const [row] = await executeToolCalls(
      [replaceCall],
      registry,
      [deny],
      { onOutcome: (_call, outcome) => outcomes.push(outcome) },
      undefined,
      { mode: "enforce" }
    );
    expect(outcomes).toEqual([expect.objectContaining({ status: "error" })]);
    expect(row!.modelContent).toBe(DENIED);
    expect(isToolError(row!.content)).toBe(true);
  });
});

describe("executeToolCalls — calls the executor answers without running", () => {
  const callOf = (name: string): ProviderToolCall => ({
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: "{}" }
  });

  it("announces an unknown tool like any refused call and marks it unavailable", async () => {
    const registry = new ToolRegistry();
    registry.register(toRegisteredTool({ name: "known_tool", execute: async () => "ok" }));
    const events: string[] = [];
    const rows = await executeToolCalls(
      [callOf("known_tool"), callOf("ghost_tool")],
      registry,
      [],
      {
        onStart: (call) => events.push(`start:${call.function.name}`),
        onResult: (call) => events.push(`result:${call.function.name}`)
      }
    );
    expect(events.sort()).toEqual([
      "result:ghost_tool",
      "result:known_tool",
      "start:ghost_tool",
      "start:known_tool"
    ]);
    expect(rows[0]!.unrun).toBeUndefined();
    expect(rows[1]!.unrun).toBe("unavailable");
    expect(rows[1]!.harnessRefusal).toBeUndefined();
  });

  it("marks a call outside the frozen snapshot unavailable", async () => {
    const registry = new ToolRegistry();
    registry.register(toRegisteredTool({ name: "known_tool", execute: async () => "ok" }));
    const [row] = await executeToolCalls([callOf("known_tool")], registry, [], undefined, {
      requestId: "r1",
      executableToolNames: new Set<string>(),
      toolSpecs: []
    });
    expect(row!.unrun).toBe("unavailable");
  });

  it("marks a call answered after the cancel as cancelled, without announcing it", async () => {
    const registry = new ToolRegistry();
    registry.register(toRegisteredTool({ name: "known_tool", execute: async () => "ok" }));
    const controller = new AbortController();
    controller.abort();
    const events: string[] = [];
    const row = await executeToolWithMiddleware(
      callOf("known_tool"),
      registry,
      [],
      { onStart: () => events.push("start"), onResult: () => events.push("result") },
      undefined,
      "off",
      controller.signal
    );
    expect(row.unrun).toBe("cancelled");
    expect(events).toEqual([]);
  });

  it("marks a call cancelled while its handler runs, without calling it a refusal", async () => {
    const registry = new ToolRegistry();
    registry.register(
      toRegisteredTool({ name: "slow_tool", execute: () => new Promise<string>(() => undefined) })
    );
    const controller = new AbortController();
    const pending = executeToolWithMiddleware(
      callOf("slow_tool"),
      registry,
      [],
      undefined,
      undefined,
      "off",
      controller.signal
    );
    controller.abort();
    const row = await pending;
    expect(row.unrun).toBe("cancelled");
    expect(row.harnessRefusal).toBeUndefined();
  });
});
