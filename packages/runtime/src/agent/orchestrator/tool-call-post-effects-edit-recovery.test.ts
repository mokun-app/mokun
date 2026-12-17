import { describe, expect, it, vi } from "vitest";
import { LoopTurnContext } from "./loop-turn-context.js";
import { readFailed } from "../../tools/definitions/handlers/workspace-read-content.js";
import {
  applyEditFailureTracking,
  trackWorkspaceReadEffects
} from "./tool-call-post-effects-edit-recovery.js";
import { collectRecoveryObligationBlockers } from "./phases/finalize-turn-recovery-obligations.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { formatToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";
import { armingStructuredControl } from "./run-control-test-support.js";

function makeReadCall(id: string, path: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    type: "function" as const,
    function: {
      name: "workspace_read",
      arguments: JSON.stringify({ path, ...extra })
    }
  };
}

describe("trackWorkspaceReadEffects read windows", () => {
  it("books each distinct window once, however often it is re-read", () => {
    const loopCtx = new LoopTurnContext();
    const sink = { addSystemMessage: () => undefined };
    const offsets = [100, 300, 100, 300, 100];
    offsets.forEach((offset, i) => {
      trackWorkspaceReadEffects({
        regularCalls: [makeReadCall(`r${i}`, "js/core/CanvasRenderer.js", { offset, limit: 50 })],
        results: [{ id: `r${i}`, name: "workspace_read", content: "ok" }],
        loopCtx,
        sink
      } as unknown as PostEffectContext);
    });
    expect(loopCtx.pathReadWindows.get("js/core/CanvasRenderer.js")?.size).toBe(2);
  });
});

describe("trackWorkspaceReadEffects read booking", () => {
  const run = (
    loopCtx: LoopTurnContext,
    name: string,
    args: unknown,
    content = "ok",
    openedFiles?: string[]
  ): void =>
    trackWorkspaceReadEffects({
      regularCalls: [
        { id: "r", type: "function", function: { name, arguments: JSON.stringify(args) } }
      ],
      results: [{ id: "r", name, content, ...(openedFiles ? { openedFiles } : {}) }],
      loopCtx,
      sink: { addSystemMessage: () => undefined }
    } as unknown as PostEffectContext);

  it("books a file only after its read succeeded", () => {
    const loopCtx = new LoopTurnContext();
    run(loopCtx, "workspace_read", { path: "src/missing.ts" }, readFailed("file not found"));
    expect([...loopCtx.filesReadThisSession]).toEqual([]);
    run(loopCtx, "workspace_read", { path: "src/a.ts" });
    run(loopCtx, "run_analysis", { file: "data/x.csv" });
    expect([...loopCtx.filesReadThisSession]).toEqual(["src/a.ts", "data/x.csv"]);
  });

  it("books nothing for a list of files when the tool names none as opened", () => {
    const loopCtx = new LoopTurnContext();
    run(loopCtx, "workspace_read", { paths: ["src/a.ts", "src/b.ts"] });
    expect([...loopCtx.filesReadThisSession]).toEqual([]);
  });

  it("books exactly the files of a list that were opened", () => {
    const loopCtx = new LoopTurnContext();
    run(loopCtx, "workspace_read", { paths: ["src/a.ts", "src/gone.ts", "src/b.ts"] }, "ok", [
      "src/a.ts",
      "src/b.ts"
    ]);
    expect([...loopCtx.filesReadThisSession]).toEqual(["src/a.ts", "src/b.ts"]);
    expect(loopCtx.pathReadWindows.has("src/gone.ts")).toBe(false);
    expect(loopCtx.pathReadWindows.has("src/a.ts")).toBe(true);
  });

  it("keeps the stale-write obligation open when the guarded file of a list failed to open", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "src/stale.ts";
    run(loopCtx, "workspace_read", { paths: ["src/a.ts", "src/stale.ts"] }, "ok", ["src/a.ts"]);
    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(true);
  });
});

describe("trackWorkspaceReadEffects anchor recovery", () => {
  it.each([
    ["paths", { paths: ["src/other.ts", "src/stale.ts"] }],
    ["file", { file: "src/stale.ts" }],
    ["ref", { ref: "src/stale.ts#L1" }]
  ])("resolves the stale-write obligation for a read spelled with %s", (_spelling, args) => {
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "src/stale.ts";
    trackWorkspaceReadEffects({
      regularCalls: [
        {
          id: "r1",
          type: "function",
          function: { name: "workspace_read", arguments: JSON.stringify(args) }
        }
      ],
      results: [{ id: "r1", name: "workspace_read", content: "ok" }],
      loopCtx,
      sink: { addSystemMessage: () => undefined }
    } as unknown as PostEffectContext);
    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(false);
  });
});

describe("stale-write guard obligation", () => {
  const STALE = (path: string) =>
    `Error: Safety Guard: File "${path}" was modified outside the agent. Call workspace_read before editing.`;

  function makeSink() {
    return {
      addSystemMessage: () => undefined,
      addStructuredControl: vi.fn(),
      retireRunControl: vi.fn()
    };
  }

  async function refuseWrite(loopCtx: LoopTurnContext, sink: ReturnType<typeof makeSink>) {
    await applyEditFailureTracking({
      regularCalls: [
        {
          id: "w1",
          type: "function" as const,
          function: {
            name: "workspace_replace",
            arguments: JSON.stringify({ path: "src/app.ts", old_string: "a", new_string: "b" })
          }
        }
      ],
      results: [{ id: "w1", name: "workspace_replace", content: STALE("src/app.ts") }],
      loopCtx,
      sink: {
        ...sink,
        addStructuredControl: armingStructuredControl(loopCtx, sink.addStructuredControl)
      },
      resolveModelProfile: async () => ({ preferredEditFormat: "replace" })
    } as unknown as PostEffectContext);
  }

  function read(loopCtx: LoopTurnContext, sink: ReturnType<typeof makeSink>, path: string) {
    trackWorkspaceReadEffects({
      regularCalls: [makeReadCall("r1", path)],
      results: [{ id: "r1", name: "workspace_read", content: "ok" }],
      loopCtx,
      sink
    } as unknown as PostEffectContext);
  }

  it("opens an obligation on the guarded path when the write is refused", async () => {
    const loopCtx = new LoopTurnContext();
    await refuseWrite(loopCtx, makeSink());
    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(true);
    expect(loopCtx.qaGateState.anchorRecoveryPath).toBe("src/app.ts");
    expect(
      collectRecoveryObligationBlockers(
        loopCtx.qaGateState,
        loopCtx.evidenceLedger,
        loopCtx.writeEpoch()
      )
    ).toHaveLength(1);
  });

  it("resolves the obligation when the guarded path is read", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    await refuseWrite(loopCtx, sink);
    expect(loopCtx.activeRecoveryMode?.kind).toBe("write_recovery");

    read(loopCtx, sink, "src/app.ts");

    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(false);
    expect(loopCtx.qaGateState.anchorRecoveryPath).toBeUndefined();
    expect(loopCtx.activeRecoveryMode).toBeNull();
    expect(sink.retireRunControl).toHaveBeenCalledWith("write-recovery");
    expect(
      collectRecoveryObligationBlockers(
        loopCtx.qaGateState,
        loopCtx.evidenceLedger,
        loopCtx.writeEpoch()
      )
    ).toEqual([]);
  });

  it("keeps the obligation open when a different path is read", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    await refuseWrite(loopCtx, sink);

    read(loopCtx, sink, "src/other.ts");

    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(true);
    expect(loopCtx.qaGateState.anchorRecoveryPath).toBe("src/app.ts");
    expect(sink.retireRunControl).not.toHaveBeenCalled();
    expect(
      collectRecoveryObligationBlockers(
        loopCtx.qaGateState,
        loopCtx.evidenceLedger,
        loopCtx.writeEpoch()
      )
    ).toHaveLength(1);
  });
});

describe("match_miss streak accounting", () => {
  const sink = {
    addSystemMessage: () => undefined,
    addStructuredControl: vi.fn(),
    retireRunControl: vi.fn()
  };

  async function failReplace(loopCtx: LoopTurnContext, content: string) {
    await applyEditFailureTracking({
      regularCalls: [
        {
          id: "w1",
          type: "function" as const,
          function: {
            name: "workspace_replace",
            arguments: JSON.stringify({
              path: "src/app.ts",
              old_string: "total",
              new_string: "sum"
            })
          }
        }
      ],
      results: [{ id: "w1", name: "workspace_replace", content }],
      loopCtx,
      sink: {
        ...sink,
        addStructuredControl: armingStructuredControl(loopCtx, sink.addStructuredControl)
      },
      resolveModelProfile: async () => ({ preferredEditFormat: "replace" })
    } as unknown as PostEffectContext);
  }

  const envelope = (cls: "match_miss" | "ambiguous_match") =>
    formatToolDiagnosticEnvelope({
      kind: "diagnostic",
      class: cls,
      severity: "error",
      message: "failed",
      nextAction: cls === "match_miss" ? "targeted_workspace_read" : "set_replace_all"
    });

  it("counts a real match_miss toward the streak", async () => {
    const loopCtx = new LoopTurnContext();
    await failReplace(loopCtx, envelope("match_miss"));
    expect(loopCtx.editRecovery.consecutiveMatchMissByPath.get("src/app.ts")).toBe(1);
  });

  it("does not count an ambiguous match (replace_all is the remedy)", async () => {
    const loopCtx = new LoopTurnContext();
    await failReplace(loopCtx, envelope("ambiguous_match"));
    expect(loopCtx.editRecovery.consecutiveMatchMissByPath.has("src/app.ts")).toBe(false);
  });

  it("serves one recovery voice when the second miss arms the streak mode", async () => {
    const loopCtx = new LoopTurnContext();
    const controls: string[] = [];
    const structuredSink = {
      addSystemMessage: () => undefined,
      retireRunControl: vi.fn(),
      addStructuredControl: (key: string) => controls.push(key)
    };
    const call = {
      regularCalls: [
        {
          id: "w1",
          type: "function" as const,
          function: {
            name: "workspace_replace",
            arguments: JSON.stringify({
              path: "src/app.ts",
              old_string: "total",
              new_string: "sum"
            })
          }
        }
      ],
      results: [{ id: "w1", name: "workspace_replace", content: envelope("match_miss") }],
      loopCtx,
      sink: structuredSink,
      resolveModelProfile: async () => ({ preferredEditFormat: "search_replace" })
    } as unknown as PostEffectContext;
    for (let miss = 0; miss < 4; miss++) await applyEditFailureTracking(call);
    expect(controls).toEqual(["match-miss-streak"]);
  });

  it("does not count an external-modification refusal", async () => {
    const loopCtx = new LoopTurnContext();
    await failReplace(
      loopCtx,
      'Error: Safety Guard: File "src/app.ts" was modified outside the agent. Call workspace_read before editing.'
    );
    expect(loopCtx.editRecovery.consecutiveMatchMissByPath.has("src/app.ts")).toBe(false);
  });
});

describe("precision-edit failures of a call that named no file", () => {
  it("arms no precision_edit mode for parallel replaces that lost their path", async () => {
    const loopCtx = new LoopTurnContext();
    const controls: string[] = [];
    const calls = ["w1", "w2", "w3"].map((id) => ({
      id,
      type: "function" as const,
      function: {
        name: "workspace_replace",
        arguments: JSON.stringify({ edits: [{ old_string: "total", new_string: "sum" }] })
      }
    }));
    await applyEditFailureTracking({
      regularCalls: calls,
      results: calls.map((call) => ({
        id: call.id,
        name: "workspace_replace",
        content: JSON.stringify({ success: false, error: "edits[0] names no file" })
      })),
      loopCtx,
      sink: {
        addSystemMessage: () => undefined,
        retireRunControl: vi.fn(),
        addStructuredControl: (key: string) => controls.push(key)
      },
      resolveModelProfile: async () => ({ preferredEditFormat: "replace" })
    } as unknown as PostEffectContext);

    expect(loopCtx.activeRecoveryMode).toBeNull();
    expect(controls).toEqual([]);
    expect(loopCtx.editRecovery.pathFailureCounts.size).toBe(0);
  });
});
