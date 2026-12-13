import { describe, expect, it, vi } from "vitest";

import { RunHandleState } from "./host-run-state.js";
import { ToolSurfaceState } from "./host-tool-surface-state.js";
import { runUserInitiatedCompaction } from "./user-compaction.js";

describe("user-compaction", () => {
  it("forces compaction with epoch bypass and rehydrates when a summary is produced", async () => {
    const maybeCompactHistory = vi.fn().mockResolvedValue({
      compacted: true,
      summary: "## Goal\n- ship"
    });
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      history: {
        getHistoryLength: vi.fn().mockReturnValueOnce(40).mockReturnValueOnce(12),
        maybeCompactHistory
      },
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
  });

  it("runs the post-compaction step after a retention-only compaction too", async () => {
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      history: {
        getHistoryLength: vi.fn().mockReturnValue(10),
        maybeCompactHistory: vi.fn().mockResolvedValue({ compacted: true })
      },
      afterStructuralCompaction
    };
    await runUserInitiatedCompaction(host as never);
    expect(afterStructuralCompaction).toHaveBeenCalledWith(undefined);
  });

  it("skips the post-compaction step when nothing was compacted", async () => {
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      toolSurface: new ToolSurfaceState(),
      run: new RunHandleState(),
      history: {
        getHistoryLength: vi.fn().mockReturnValue(10),
        maybeCompactHistory: vi.fn().mockResolvedValue({ compacted: false })
      },
      afterStructuralCompaction
    };
    await runUserInitiatedCompaction(host as never);
    expect(afterStructuralCompaction).not.toHaveBeenCalled();
  });
});
