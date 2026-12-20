import { describe, expect, it, vi } from "vitest";

import { RunHandleState } from "./host-run-state.js";
import { ToolSurfaceState } from "./host-tool-surface-state.js";
import { runUserInitiatedCompaction } from "./user-compaction.js";

/** What the post-compaction context read touches: the stored history and the event stream. */
function contextHost(history: Record<string, unknown>) {
  return {
    id: "orch-1",
    systemPrompt: "You are a planner assistant.",
    eventEmitter: { emit: vi.fn() },
    history: {
      getHistory: () => [
        { role: "user", content: "Plan the seed beds." },
        { role: "assistant", content: "Beds A and B get carrots." }
      ],
      noticeOriginOf: () => undefined,
      ...history
    }
  };
}

describe("user-compaction", () => {
  it("forces compaction with epoch bypass and rehydrates when a summary is produced", async () => {
    const maybeCompactHistory = vi.fn().mockResolvedValue({
      compacted: true,
      summary: "## Goal\n- ship"
    });
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      ...contextHost({
        getHistoryLength: vi.fn().mockReturnValueOnce(40).mockReturnValueOnce(12),
        maybeCompactHistory
      }),
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      afterStructuralCompaction
    };

    const outcome = await runUserInitiatedCompaction(host as never);
    expect(outcome.compacted).toBe(true);
    expect(outcome.messageCountBefore).toBe(40);
    expect(outcome.messageCountAfter).toBe(12);
    expect(maybeCompactHistory).toHaveBeenCalledWith(
      "main",
      1,
      expect.objectContaining({
        force: true,
        tokenPressure: true,
        bypassEpochGate: true
      })
    );
    expect(afterStructuralCompaction).toHaveBeenCalledWith("## Goal\n- ship");
    // The meter learns the smaller prompt now, not at the next turn.
    const [event] = host.eventEmitter.emit.mock.calls[0]! as [
      {
        type: string;
        promptTokens: number;
        contextBreakdown: { compactAtTokens: number; parts: { kind: string }[] };
      }
    ];
    expect(event.type).toBe("stream_telemetry");
    expect(event.promptTokens).toBeGreaterThan(0);
    expect(event.contextBreakdown.parts.map((p) => p.kind)).toEqual(["system", "conversation"]);
    expect(event.contextBreakdown.compactAtTokens).toBe(0);
  });

  it("runs the post-compaction step after a retention-only compaction too", async () => {
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      ...contextHost({
        getHistoryLength: vi.fn().mockReturnValue(10),
        maybeCompactHistory: vi.fn().mockResolvedValue({ compacted: true })
      }),
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      afterStructuralCompaction
    };
    await runUserInitiatedCompaction(host as never);
    expect(afterStructuralCompaction).toHaveBeenCalledWith(undefined);
  });

  it("skips the post-compaction step when nothing was compacted", async () => {
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      ...contextHost({
        getHistoryLength: vi.fn().mockReturnValue(10),
        maybeCompactHistory: vi.fn().mockResolvedValue({ compacted: false })
      }),
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      afterStructuralCompaction
    };
    await runUserInitiatedCompaction(host as never);
    expect(afterStructuralCompaction).not.toHaveBeenCalled();
    expect(host.eventEmitter.emit).not.toHaveBeenCalled();
  });
});
