import { describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { executeToolCallsWithScheduler } from "../turn/tool-call/tool-executor.js";
import { runWithToolBatch } from "./permission-batch-ask.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";
import type { PermissionResolution } from "../../permissions/permission-resolution.js";

type AskArgs = Parameters<PermissionController["ask"]>;

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

const move = (id: string, from: string, to: string) => call(id, "workspace_move", { from, to });

/** Runs a batch the way the tool executor does: one scope, the calls one after another. */
async function runBatch(
  calls: ProviderToolCall[],
  answer: (...args: AskArgs) => boolean | PermissionResolution,
  options: { approvalMode?: ApprovalMode; parksBatches?: boolean } = {}
) {
  const asked: AskArgs[] = [];
  const controller: PermissionController = {
    ...(options.parksBatches === false ? {} : { parksBatches: true as const }),
    ask: async (...args) => {
      asked.push(args);
      return answer(...args);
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
      approvalMode: options.approvalMode ?? "ask"
    })
  );
  const ran = vi.fn(async (tc: ProviderToolCall) => `ran ${tc.id}`);
  const runner = middleware(ran)!;
  const results = await runWithToolBatch(calls, () =>
    executeToolCallsWithScheduler(calls, (tc) => runner(tc))
  );
  return { asked, results, ran };
}

const moves = [
  move("m1", "a.pdf", "Rechnungen/a.pdf"),
  move("m2", "b.pdf", "Rechnungen/b.pdf"),
  move("m3", "c.png", "Bilder/c.png")
];

describe("one question for the calls the approval mode alone asks", () => {
  it("asks once for a batch of in-workspace edits and runs all of them on a yes", async () => {
    const { asked, results, ran } = await runBatch(moves, () => true);
    expect(asked).toHaveLength(1);
    const [leader, , , context] = asked[0]!;
    expect(leader.id).toBe("m1");
    expect(context.batch).toEqual({ toolCallIds: ["m1", "m2", "m3"] });
    expect(context.modeOnly).toBe(true);
    expect(context.prompt.displayReason.split("\n")).toEqual([
      "move a.pdf to Rechnungen/a.pdf",
      "move b.pdf to Rechnungen/b.pdf",
      "move c.png to Bilder/c.png"
    ]);
    expect(results).toEqual(["ran m1", "ran m2", "ran m3"]);
    expect(ran).toHaveBeenCalledTimes(3);
  });

  it("declines every call of the batch on a no, each with the normal declined result", async () => {
    const { asked, results, ran } = await runBatch(moves, () => false);
    expect(asked).toHaveLength(1);
    expect(ran).not.toHaveBeenCalled();
    expect(results).toHaveLength(3);
    for (const result of results) expect(result).toMatch(/^\[permission denied by user\]/);
  });

  it("caps a long list and states how many more there are", async () => {
    const many = Array.from({ length: 15 }, (_, i) => move(`n${i}`, `f${i}.txt`, `d/f${i}.txt`));
    const { asked } = await runBatch(many, () => true);
    expect(asked).toHaveLength(1);
    const lines = asked[0]![3].prompt.displayReason.split("\n");
    expect(lines).toHaveLength(13);
    expect(lines.at(-1)).toBe("and 3 more");
    expect(asked[0]![3].batch?.toolCallIds).toHaveLength(15);
  });

  it("keeps a call that asks for another reason on its own dialog, after the batch dialog", async () => {
    const calls = [
      moves[0]!,
      call("s1", "shell_exec", { command: "npm test" }),
      moves[1]!,
      call("o1", "workspace_create", { path: "/outside/x.txt", content: "x" })
    ];
    const { asked, results } = await runBatch(calls, () => true);
    expect(asked.map(([tc]) => tc.id)).toEqual(["m1", "s1", "o1"]);
    expect(asked[0]![3].batch?.toolCallIds).toEqual(["m1", "m2"]);
    expect(asked[0]![3].modeOnly).toBe(true);
    // A shell command or an outside write is no mode-only ask: no batch, no mode offer.
    expect(asked[1]![3].batch).toBeUndefined();
    expect(asked[1]![3].modeOnly).toBeUndefined();
    expect(asked[2]![3].batch).toBeUndefined();
    expect(asked[2]![3].modeOnly).toBeUndefined();
    expect(results).toHaveLength(4);
  });

  it("asks per call when the controller does not park group questions", async () => {
    const { asked } = await runBatch(moves, () => true, { parksBatches: false });
    expect(asked.map(([tc]) => tc.id)).toEqual(["m1", "m2", "m3"]);
    for (const [, , , context] of asked) expect(context.batch).toBeUndefined();
  });

  it("asks nothing in accept-edits mode", async () => {
    const { asked, results } = await runBatch(moves, () => false, {
      approvalMode: "accept-edits"
    });
    expect(asked).toHaveLength(0);
    expect(results).toEqual(["ran m1", "ran m2", "ran m3"]);
  });

  it("a lone mode-only ask is a plain dialog that may offer the mode", async () => {
    const { asked } = await runBatch([moves[0]!], () => true);
    expect(asked).toHaveLength(1);
    expect(asked[0]![3].modeOnly).toBe(true);
    expect(asked[0]![3].batch).toBeUndefined();
  });

  it("outside a batch scope every call asks for itself", async () => {
    const ask = vi.fn(async () => true);
    const middleware = createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      { parksBatches: true, ask },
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
        approvalMode: "ask"
      })
    );
    const runner = middleware(async () => "ran")!;
    expect(await runner(moves[0]!)).toBe("ran");
    expect(await runner(moves[1]!)).toBe("ran");
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
