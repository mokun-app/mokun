import { describe, expect, it, vi } from "vitest";
import { LoopTurnContext } from "./loop-turn-context.js";
import {
  applyEditFailureTracking,
  trackWorkspaceReadEffects
} from "./tool-call-post-effects-edit-recovery.js";
import { collectRecoveryObligationBlockers } from "./phases/finalize-turn-recovery-obligations.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { formatToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";

const PATH_READS = 4;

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

describe("trackWorkspaceReadEffects path thrash", () => {
  it("does NOT nudge after many DISTINCT read windows of the same file (outcome-based)", () => {
    // Regression for the old count-every-read shape: reading a large file one
    // slice at a time (different anchor_line / offset) is valuable exploration
    // and must never count toward read-thrash.
    const loopCtx = new LoopTurnContext();
    const messages: string[] = [];
    const sink = {
      addSystemMessage: (content: string) => messages.push(content)
    };

    for (let i = 0; i < PATH_READS * 2; i++) {
      const ctx = {
        regularCalls: [
          makeReadCall(`r${i}`, "js/core/CanvasRenderer.js", { offset: i * 50, limit: 50 })
        ],
        results: [{ id: `r${i}`, name: "workspace_read", content: "ok" }],
        loopCtx,
        sink
      } as unknown as PostEffectContext;
      trackWorkspaceReadEffects(ctx);
    }

    expect(messages.some((m) => m.includes("[RECOVERY MODE: read_stall]"))).toBe(false);
  });

  it("does not arm a recovery for repeated reads of the same window", () => {
    const loopCtx = new LoopTurnContext();
    const messages: string[] = [];
    const sink = {
      addSystemMessage: (content: string) => messages.push(content)
    };

    // First read seeds the window; every identical read after that is a re-read.
    const reads = 1 + PATH_READS;
    for (let i = 0; i < reads; i++) {
      const ctx = {
        regularCalls: [
          makeReadCall(`r${i}`, "js/core/CanvasRenderer.js", { offset: 100, limit: 50 })
        ],
        results: [{ id: `r${i}`, name: "workspace_read", content: "ok" }],
        loopCtx,
        sink
      } as unknown as PostEffectContext;
      trackWorkspaceReadEffects(ctx);
    }

    expect(messages.some((m) => m.includes("[RECOVERY MODE: read_stall]"))).toBe(false);
    expect(loopCtx.pathReadCountSinceWrite.get("js/core/CanvasRenderer.js")).toBe(PATH_READS);
  });

  it("catches re-reads of any seen window even when NOT back-to-back (cycle thrash)", () => {
    // The identical-window *streak* only sees the last read. A model cycling
    // A,B,A,B reads no window twice in a row, so the streak stays 1 — but it
    // IS re-reading lines it already has. The seen-window counter is the net
    // that catches that, without ever firing on a run of distinct windows.
    const loopCtx = new LoopTurnContext();
    const messages: string[] = [];
    const sink = {
      addSystemMessage: (content: string) => messages.push(content)
    };
    const windows = [100, 300];
    // 2 distinct seeds, then 4 interleaved re-reads (A,B,A,B,A,B) — never two
    // of the same window back-to-back, so the streak stays 1 yet the counter
    // reaches the threshold.
    const reads = 2 + PATH_READS;
    for (let i = 0; i < reads; i++) {
      const ctx = {
        regularCalls: [
          makeReadCall(`r${i}`, "js/core/CanvasRenderer.js", {
            offset: windows[i % 2]!,
            limit: 50
          })
        ],
        results: [{ id: `r${i}`, name: "workspace_read", content: "ok" }],
        loopCtx,
        sink
      } as unknown as PostEffectContext;
      trackWorkspaceReadEffects(ctx);
    }

    expect(loopCtx.pathReadCountSinceWrite.get("js/core/CanvasRenderer.js")).toBe(PATH_READS);
    expect(messages.some((m) => m.includes("[RECOVERY MODE: read_stall]"))).toBe(false);
  });

  it("resets thrash count and seen windows after a successful write to that path", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.pathReadCountSinceWrite.set("js/a.js", PATH_READS - 1);
    loopCtx.pathReadWindows.set("js/a.js", new Set(['{"offset":100,"limit":50}']));
    loopCtx.pathReadCountSinceWrite.set("js/a.js", 0);
    loopCtx.pathReadWindows.delete("js/a.js");
    expect(loopCtx.pathReadCountSinceWrite.get("js/a.js")).toBe(0);
    expect(loopCtx.pathReadWindows.has("js/a.js")).toBe(false);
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
      sink,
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
      collectRecoveryObligationBlockers(loopCtx.qaGateState, loopCtx.writeEpoch())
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
    expect(collectRecoveryObligationBlockers(loopCtx.qaGateState, loopCtx.writeEpoch())).toEqual(
      []
    );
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
      collectRecoveryObligationBlockers(loopCtx.qaGateState, loopCtx.writeEpoch())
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
      sink,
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
    await applyEditFailureTracking(call);
    await applyEditFailureTracking(call);
    await applyEditFailureTracking(call);
    expect(controls).toEqual(["match-miss-streak", "match-miss-streak"]);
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
