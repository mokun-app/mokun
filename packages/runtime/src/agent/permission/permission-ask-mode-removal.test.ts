import { describe, expect, it, vi } from "vitest";

import { approvalModeRequiresAsk, type ApprovalMode } from "../../permissions/approval-mode.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { TOOL_EFFECTS } from "../../tools/tool-effects.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { executeToolCallsWithScheduler } from "../turn/tool-call/tool-executor.js";
import { runWithToolBatch } from "./permission-batch-ask.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";

type AskArgs = Parameters<PermissionController["ask"]>;

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

const remove = (id: string, path: string) => call(id, "workspace_delete", { path });
const move = (id: string, from: string, to: string) => call(id, "workspace_move", { from, to });

/** Runs a batch the way the tool executor does; `mode.current` is read live, as the chat's mode is. */
async function runBatch(calls: ProviderToolCall[], mode: { current: ApprovalMode }) {
  const asked: AskArgs[] = [];
  const controller: PermissionController = {
    parksBatches: true,
    ask: async (...args) => {
      asked.push(args);
      return true;
    }
  };
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    controller,
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    undefined,
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: mode.current
    })
  );
  const ran = vi.fn(async (tc: ProviderToolCall) => `ran ${tc.id}`);
  const runner = middleware(ran)!;
  const results = await runWithToolBatch(calls, () =>
    executeToolCallsWithScheduler(calls, (tc) => runner(tc))
  );
  return { asked, results, ran };
}

describe("ask mode asks before a file is deleted or moved", () => {
  it("asks for one delete and for one move", async () => {
    const del = await runBatch([remove("d1", "old/report.txt")], { current: "ask" });
    expect(del.asked.map(([tc]) => tc.id)).toEqual(["d1"]);
    expect(del.asked[0]![3].modeOnly).toBe(true);
    const mv = await runBatch([move("m1", "a.txt", "archive/a.txt")], { current: "ask" });
    expect(mv.asked.map(([tc]) => tc.id)).toEqual(["m1"]);
  });

  it("asks nothing in accept-edits mode", async () => {
    const { asked, results } = await runBatch(
      [remove("d1", "old/report.txt"), move("m1", "a.txt", "archive/a.txt")],
      { current: "accept-edits" }
    );
    expect(asked).toHaveLength(0);
    expect(results).toEqual(["ran d1", "ran m1"]);
  });

  it("asks once for three deletes in one turn", async () => {
    const deletes = ["a.txt", "b.txt", "c.txt"].map((path, i) => remove(`d${i}`, `old/${path}`));
    const { asked, results } = await runBatch(deletes, { current: "ask" });
    expect(asked).toHaveLength(1);
    expect(asked[0]![3].batch?.toolCallIds).toEqual(["d0", "d1", "d2"]);
    expect(results).toEqual(["ran d0", "ran d1", "ran d2"]);
  });

  it("stops asking once the chat is switched to accept edits", async () => {
    const mode = { current: "ask" as ApprovalMode };
    const first = await runBatch([remove("d1", "old/a.txt")], mode);
    expect(first.asked).toHaveLength(1);
    mode.current = "accept-edits";
    const later = await runBatch([remove("d2", "old/b.txt"), move("m1", "c.txt", "d/c.txt")], mode);
    expect(later.asked).toHaveLength(0);
  });
});

describe("ask mode follows the effects registry", () => {
  it("asks for every builtin tool whose static row writes files", () => {
    const writers = Object.entries(TOOL_EFFECTS).filter(
      ([, row]) => row.writesFiles === true && !row.resolveCall
    );
    expect(writers.map(([name]) => name)).toEqual(
      expect.arrayContaining(["workspace_delete", "workspace_move"])
    );
    for (const [name] of writers) {
      expect(approvalModeRequiresAsk("ask", name, "{}"), name).toBe(true);
      expect(approvalModeRequiresAsk("accept-edits", name, "{}"), name).toBe(false);
    }
  });
});
