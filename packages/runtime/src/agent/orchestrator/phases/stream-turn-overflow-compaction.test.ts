import { describe, expect, it, vi } from "vitest";

import { compactAfterProviderRejection } from "./stream-turn-overflow-compaction.js";
import { resolveOverflowCompactionTargetTokens } from "../../turn/history/prompt-compaction-policy.js";

function fakeHistory(compaction: { compacted: boolean; summary?: string }) {
  return {
    maybeCompactHistory: vi.fn().mockResolvedValue(compaction),
    retainRecentMessagesForPayload: vi.fn(),
    shrinkMessagesForProviderPayload: vi.fn()
  };
}

const base = {
  role: "main" as const,
  contextBudget: 100_000,
  attempt: 1,
  reason: "overflow"
};

describe("provider rejection compaction", () => {
  it("targets a fraction of the window the provider accepts", () => {
    expect(resolveOverflowCompactionTargetTokens(100_000)).toBe(70_000);
    expect(resolveOverflowCompactionTargetTokens(100_000, 40_000)).toBe(28_000);
    expect(resolveOverflowCompactionTargetTokens(100_000, 400_000)).toBe(70_000);
  });

  it("overflow: compacts to the lower target and skips the hard cut when that fits", async () => {
    const history = fakeHistory({ compacted: true, summary: "## Goal\n- ship" });
    const outcome = await compactAfterProviderRejection({
      ...base,
      history,
      overflow: true,
      learnedLimit: 40_000,
      estimateRequestTokens: async () => 20_000
    });
    expect(history.maybeCompactHistory).toHaveBeenCalledWith(
      "main",
      28_000,
      expect.objectContaining({ force: true, bypassEpochGate: true, estimatedTokens: 28_001 })
    );
    // Re-hydration may fill what the compaction left under its 28,000 target.
    expect(outcome).toEqual({
      bridgeSummary: "## Goal\n- ship",
      hardCut: false,
      rehydrationRoomTokens: 8_000
    });
    expect(history.retainRecentMessagesForPayload).not.toHaveBeenCalled();
    expect(history.shrinkMessagesForProviderPayload).not.toHaveBeenCalled();
  });

  it("overflow: hard-cuts only when the compaction cannot get under the target", async () => {
    const history = fakeHistory({ compacted: true, summary: "bridge" });
    const outcome = await compactAfterProviderRejection({
      ...base,
      history,
      overflow: true,
      estimateRequestTokens: async () => 90_000
    });
    expect(outcome.hardCut).toBe(true);
    expect(outcome.bridgeSummary).toBe("bridge");
    // Still over the 70,000 target after the cut: nothing may be added back.
    expect(outcome.rehydrationRoomTokens).toBe(0);
    expect(history.retainRecentMessagesForPayload).toHaveBeenCalledWith("overflow", 10, {
      minMessages: 8
    });
    expect(history.shrinkMessagesForProviderPayload).toHaveBeenCalledWith(12_000);
  });

  it("payload (bytes) rejection keeps the positional cut, harder on a later attempt", async () => {
    const history = fakeHistory({ compacted: true });
    const estimate = vi.fn();
    const outcome = await compactAfterProviderRejection({
      ...base,
      history,
      overflow: false,
      attempt: 2,
      estimateRequestTokens: estimate
    });
    expect(history.maybeCompactHistory).not.toHaveBeenCalled();
    expect(estimate).not.toHaveBeenCalled();
    expect(outcome).toEqual({ hardCut: true });
    expect(history.retainRecentMessagesForPayload).toHaveBeenCalledWith("overflow", 6, {
      minMessages: 4
    });
    expect(history.shrinkMessagesForProviderPayload).toHaveBeenCalledWith(4_000);
  });
});
