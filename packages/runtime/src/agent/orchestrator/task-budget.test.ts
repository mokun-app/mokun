import { describe, expect, it } from "vitest";
import {
  TURN_ACTIVE_MS_CAP,
  createTaskBudgetState,
  observeTurnCost,
  snapshotTaskBudget
} from "./task-budget.js";

describe("observeTurnCost", () => {
  it("accumulates usage and always stays ok", () => {
    const state = createTaskBudgetState();
    const verdict = observeTurnCost(state, { promptTokens: 1000, completionTokens: 500 }, 4_000);
    expect(verdict.kind).toBe("ok");
    expect(state.completionTokens).toBe(500);
    expect(state.promptTokens).toBe(1000);
    expect(state.processedTokens).toBe(1500);
    expect(state.turns).toBe(1);
    expect(state.warned).toBe(false);
    expect(state.halted).toBe(false);
  });

  it("never warns or halts no matter how large the cost", () => {
    const state = createTaskBudgetState();
    for (let i = 0; i < 200; i++) {
      const verdict = observeTurnCost(
        state,
        { promptTokens: 40_000, completionTokens: 50_000 },
        1_024,
        { turnElapsedMs: TURN_ACTIVE_MS_CAP }
      );
      expect(verdict.kind).toBe("ok");
    }
    expect(state.halted).toBe(false);
    expect(state.warned).toBe(false);
    expect(state.turns).toBe(200);
    expect(state.activeMs).toBe(200 * TURN_ACTIVE_MS_CAP);
  });

  it("resets when a fresh state is created (new submit)", () => {
    const a = createTaskBudgetState();
    observeTurnCost(a, { completionTokens: 1_000_000 }, 1_024, {
      turnElapsedMs: TURN_ACTIVE_MS_CAP
    });
    expect(a.completionTokens).toBe(1_000_000);
    const b = createTaskBudgetState();
    expect(observeTurnCost(b, { completionTokens: 10 }, 1_024).kind).toBe("ok");
    expect(b.completionTokens).toBe(10);
    expect(b.activeMs).toBe(0);
  });

  it("snapshots a meter with no leash thresholds", () => {
    const state = createTaskBudgetState();
    observeTurnCost(state, { promptTokens: 2_000, completionTokens: 100 }, 2_048, {
      turnElapsedMs: 12_000
    });
    const snap = snapshotTaskBudget(state, 2_048);
    expect(snap.warnAt).toBe(0);
    expect(snap.haltAt).toBe(0);
    expect(snap.activeWarnMs).toBe(0);
    expect(snap.activeHaltMs).toBe(0);
    expect(snap.warned).toBe(false);
    expect(snap.halted).toBe(false);
    expect(snap.completionTokens).toBe(100);
    expect(snap.activeMs).toBe(12_000);
    expect(snap.turns).toBe(1);
  });
});

describe("observeTurnCost active-time meter", () => {
  const LOCAL_BUDGET = 131_072;

  it("caps one turn's contribution so a permission wait cannot inflate the meter", () => {
    const state = createTaskBudgetState();
    observeTurnCost(state, {}, LOCAL_BUDGET, { turnElapsedMs: 4 * 60 * 60_000 });
    expect(state.activeMs).toBe(TURN_ACTIVE_MS_CAP);
  });

  it("ignores missing or negative turn timings", () => {
    const state = createTaskBudgetState();
    observeTurnCost(state, {}, LOCAL_BUDGET);
    observeTurnCost(state, {}, LOCAL_BUDGET, { turnElapsedMs: -5_000 });
    expect(state.activeMs).toBe(0);
  });

  it("leaves a long productive run alone for hours", () => {
    const state = createTaskBudgetState();
    // ~4 hours of capped turn work — previously the unattended halt.
    const turns = (4 * 60 * 60_000) / TURN_ACTIVE_MS_CAP;
    for (let i = 0; i < turns; i++) {
      const verdict = observeTurnCost(
        state,
        { promptTokens: 20_000, completionTokens: 400 },
        LOCAL_BUDGET,
        { turnElapsedMs: TURN_ACTIVE_MS_CAP }
      );
      expect(verdict.kind).toBe("ok");
    }
    expect(state.halted).toBe(false);
    expect(state.activeMs).toBe(turns * TURN_ACTIVE_MS_CAP);
  });

  it("reports prompt tokens in processedTokens without gating the run", () => {
    const state = createTaskBudgetState();
    // 578k cumulative prompt against 10.6k completion — the measured 54:1 ratio.
    for (let i = 0; i < 43; i++) {
      observeTurnCost(state, { promptTokens: 13_400, completionTokens: 247 }, LOCAL_BUDGET, {
        turnElapsedMs: 1_000
      });
    }
    expect(state.processedTokens).toBeGreaterThan(500_000);
    expect(state.halted).toBe(false);
    expect(snapshotTaskBudget(state, LOCAL_BUDGET).processedTokens).toBe(state.processedTokens);
  });
});
