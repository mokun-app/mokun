import { describe, expect, it, vi } from "vitest";

import { approvalModeRequiresAsk, type ApprovalMode } from "../../permissions/approval-mode.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { lookupMcpToolRisk } from "../../tools/mcp-tool-policy.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { executeToolCallsWithScheduler } from "../turn/tool-call/tool-executor.js";
import { runWithToolBatch } from "./permission-batch-ask.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";

type AskArgs = Parameters<PermissionController["ask"]>;

function call(id: string, name: string, args: Record<string, unknown> = {}): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

const MCP_READER = "mcp_pantry_list_jars";
const MCP_WRITER = "mcp_pantry_fill_jar";

/** Runs a batch the way the tool executor does; bridged MCP risk comes from the live read-only declaration. */
async function runBatch(calls: ProviderToolCall[], approvalMode: ApprovalMode) {
  const asked: AskArgs[] = [];
  const controller: PermissionController = {
    parksBatches: true,
    ask: async (...args) => {
      asked.push(args);
      return true;
    }
  };
  const isMcpToolReadOnly = (name: string) => name === MCP_READER;
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    controller,
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    (name, context) => lookupMcpToolRisk(name, undefined, context?.isMcpToolReadOnly),
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode,
      isMcpToolReadOnly
    })
  );
  const ran = vi.fn(async (tc: ProviderToolCall) => `ran ${tc.id}`);
  const runner = middleware(ran)!;
  const results = await runWithToolBatch(calls, () =>
    executeToolCallsWithScheduler(calls, (tc) => runner(tc))
  );
  return { asked, results };
}

const RUNS_PROJECT_CODE = [
  "workspace_verify_project",
  "workspace_web_smoke",
  "workspace_browser_verify",
  "workspace_environment_check",
  "workspace_package_security_check"
];
const MOKUN_INTERNAL = [
  "extract_memory",
  "scip_index_workspace",
  "send_session_message",
  "shell_kill"
];

describe("ask mode asks before a tool runs the user's project code", () => {
  it.each(RUNS_PROJECT_CODE)("asks for %s, once, with the mode's own answer", async (name) => {
    const { asked, results } = await runBatch([call("c1", name)], "ask");
    expect(asked.map(([tc]) => tc.id)).toEqual(["c1"]);
    expect(asked[0]![3].modeOnly).toBe(true);
    expect(results).toEqual(["ran c1"]);
    expect(asked[0]![3].prompt.displayReason, "a plain label, not the tool id").not.toContain("_");
  });

  it("asks once for a verifier and an edit in one turn", async () => {
    const calls = [
      call("e1", "workspace_replace", { path: "a.ts", old_string: "x", new_string: "y" }),
      call("v1", "workspace_verify_project")
    ];
    const { asked } = await runBatch(calls, "ask");
    expect(asked).toHaveLength(1);
    expect(asked[0]![3].batch?.toolCallIds).toEqual(["e1", "v1"]);
  });

  it.each([...RUNS_PROJECT_CODE, ...MOKUN_INTERNAL, "workspace_replace"])(
    "asks nothing for %s in accept-edits mode",
    async (name) => {
      const { asked } = await runBatch([call("c1", name)], "accept-edits");
      expect(asked).toHaveLength(0);
    }
  );
});

describe("ask mode leaves Mokun-internal bookkeeping alone", () => {
  it.each(MOKUN_INTERNAL)("asks nothing for %s", async (name) => {
    const { asked, results } = await runBatch([call("c1", name)], "ask");
    expect(asked).toHaveLength(0);
    expect(results).toEqual(["ran c1"]);
  });
});

describe("ask mode and bridged MCP tools", () => {
  it("asks for an MCP tool whose server declared no read-only hint", async () => {
    const { asked } = await runBatch([call("m1", MCP_WRITER)], "ask");
    expect(asked.map(([tc]) => tc.id)).toEqual(["m1"]);
  });

  it("does not ask for an MCP tool declared read-only", async () => {
    const { asked } = await runBatch([call("m1", MCP_READER)], "ask");
    expect(asked).toHaveLength(0);
  });
});

describe("ask mode fails closed", () => {
  it("asks for a tool no declaration covers", () => {
    expect(approvalModeRequiresAsk("ask", "some_future_tool", "{}")).toBe(true);
    expect(approvalModeRequiresAsk("accept-edits", "some_future_tool", "{}")).toBe(false);
  });
});
