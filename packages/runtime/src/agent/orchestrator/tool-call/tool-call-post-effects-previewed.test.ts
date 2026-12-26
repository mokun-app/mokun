/**
 * A previewed call reaches the post-effects as a success: it resolves what a
 * successful call resolves, and no fact about the workspace is read from it.
 */
import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  buildExploreRecoveryMode,
  buildWriteRecoveryMode
} from "../../policy/recovery/recovery-mode.js";
import { LoopGuard } from "../loop-guards.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { applyRegularToolPostEffects } from "./tool-call-post-effects.js";

const PREVIEW = "[dry run] not run: the user is previewing this agent.";

type Call = readonly [string, Record<string, unknown>];

const BATCH: readonly Call[] = [
  ["workspace_create", { path: "src/a.ts", content: "x" }],
  ["workspace_verify_project", {}],
  ["run_analysis", { path: "data.csv", code: "rows.length" }]
];

async function previewedBatch(batch: readonly Call[] = BATCH) {
  const workspaceRoot = await makeTempDir("mokun-previewed-effects-");
  const loopCtx = new LoopTurnContext();
  const calls = batch.map(([name, args], index) => ({
    id: `call-${index}`,
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  }));
  const results = calls.map((call) => ({
    id: call.id,
    name: call.function.name,
    content: PREVIEW,
    simulated: true as const,
    provenance: undefined as never
  }));
  const addSystemMessage = vi.fn();
  const retireRunControl = vi.fn();
  const loopGuard = new LoopGuard();
  const notch = vi.spyOn(loopGuard, "notchWorkspaceMutation");
  const run = () =>
    applyRegularToolPostEffects({
      regularCalls: calls,
      results,
      compactedResults: results.map((r) => ({ ...r, compactedContent: r.content })),
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot,
      history: { addSystemNoticeOnce: vi.fn(), addMessage: vi.fn() } as never,
      loopGuard,
      requestLoopRecovery: vi.fn(() => ({ allowed: true, attempt: 1, limit: 3 })) as never,
      resolveModelProfile: vi.fn() as never,
      runLoopRecovery: vi.fn(),
      sink: { addSystemMessage, addStructuredControl: vi.fn(), retireRunControl }
    });
  return { loopCtx, run, addSystemMessage, retireRunControl, notch };
}

describe("post-effects of a previewed batch", () => {
  it("books no write, read or evidence", async () => {
    const { loopCtx, run, addSystemMessage, notch } = await previewedBatch();
    await expect(run()).resolves.toBe("none");
    expect([...loopCtx.files.filesModifiedThisSession.keys()]).toEqual([]);
    expect([...loopCtx.files.sessionCreatedPaths]).toEqual([]);
    expect([...loopCtx.files.filesReadThisSession]).toEqual([]);
    expect(loopCtx.evidenceLedger.all()).toEqual([]);
    expect(addSystemMessage).not.toHaveBeenCalled();
    expect(notch).not.toHaveBeenCalled();
  });

  it("repairs a stale write as a successful write does", async () => {
    const { loopCtx, run, retireRunControl } = await previewedBatch();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "src/a.ts";
    loopCtx.armRecoveryMode(buildWriteRecoveryMode("src/a.ts", "replace"));
    expect(loopCtx.activeRecoveryMode).toBeTruthy();
    await run();
    expect(loopCtx.activeRecoveryMode).toBeFalsy();
    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(false);
    expect(retireRunControl).toHaveBeenCalledWith("write-recovery");
  });

  it.each([
    ["a tool that names its target in its arguments", "workspace_create"],
    ["a tool that reports its target in its result", "create_document"]
  ])("resolves a repair bound to no path: %s", async (_, name) => {
    const { loopCtx, run } = await previewedBatch([[name, { path: "a.docx" }]]);
    loopCtx.armRecoveryMode(buildExploreRecoveryMode(6));
    expect(loopCtx.activeRecoveryMode).toBeTruthy();
    await run();
    expect(loopCtx.activeRecoveryMode).toBeFalsy();
  });

  it("leaves a path-bound repair standing without its path", async () => {
    const { loopCtx, run } = await previewedBatch([["create_document", { title: "Plan" }]]);
    loopCtx.armRecoveryMode(buildWriteRecoveryMode("src/a.ts", "replace"));
    await run();
    expect(loopCtx.activeRecoveryMode?.kind).toBe("write_recovery");
  });

  it("leaves the repair standing for a call that writes nothing", async () => {
    const { loopCtx, run } = await previewedBatch([["shell_exec", { command: "ls" }]]);
    loopCtx.armRecoveryMode(buildExploreRecoveryMode(6));
    await run();
    expect(loopCtx.activeRecoveryMode).toBeTruthy();
  });
});
