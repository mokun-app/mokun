import { describe, expect, it } from "vitest";
import {
  ESTIMATED_COST_HINT,
  hasUsageHonesty,
  usageGridRows,
  providerReportedUsd,
  tokenPair,
  usageCostDisplay,
  usageHonestyRows
} from "./usage-honesty.js";

describe("usage-honesty", () => {
  it("formats currency and token pairs like Swift", () => {
    expect(providerReportedUsd(0.0123)).toBe("$0.0123");
    expect(providerReportedUsd(-1)).toBeNull();
    expect(tokenPair(10, 5)).toBe("15 (10 prompt + 5 completion)");
  });

  it("builds Overview rows from budget + ledger", () => {
    const rows = usageHonestyRows(
      { totalTokens: 2_400 },
      {
        thisSubmit: { costUsd: 0.01 },
        session: {
          incomplete: false,
          promptTokens: 100,
          completionTokens: 50,
          costUsd: 0.02,
          eventCount: 2
        }
      }
    );
    expect(hasUsageHonesty(rows)).toBe(true);
    expect(rows.submitTokens).toBe("2k");
    expect(rows.submitCost).toEqual({ label: "Provider-reported", value: "$0.01", hint: null });
    expect(rows.sessionTokens).toBe("150 (100 prompt + 50 completion)");
    expect(rows.sessionCost).toEqual({
      label: "Provider-reported (session)",
      value: "$0.02",
      hint: null
    });
  });

  it("shows a list-price estimate as ≈ with a hint, never as provider-reported", () => {
    expect(usageCostDisplay(0.42, true)).toEqual({
      label: "Estimated",
      value: "≈ $0.42",
      hint: ESTIMATED_COST_HINT
    });
    expect(usageCostDisplay(0.42, false)).toEqual({
      label: "Provider-reported",
      value: "$0.42",
      hint: null
    });
    expect(usageCostDisplay(undefined, true)).toBeNull();
    const rows = usageHonestyRows(null, {
      thisSubmit: { costUsd: 0.42, costEstimated: true },
      session: { incomplete: false, costUsd: 1.5, costEstimated: true, eventCount: 3 }
    });
    expect(rows.submitCost?.value).toBe("≈ $0.42");
    expect(rows.sessionCost).toEqual({
      label: "Estimated (session)",
      value: "≈ $1.50",
      hint: ESTIMATED_COST_HINT
    });
  });

  it("hides the session cost while the session ledger is incomplete", () => {
    const rows = usageHonestyRows(null, {
      thisSubmit: { costUsd: 0.1, costEstimated: true },
      session: { incomplete: true, costUsd: 0.3, costEstimated: true, eventCount: 2 }
    });
    expect(rows.sessionCost).toBeNull();
    expect(rows.submitCost?.label).toBe("Estimated");
  });

  it("builds the popover grid rows without computing anything client-side", () => {
    expect(usageGridRows(null, null)).toEqual([]);
    expect(
      usageGridRows(
        { totalTokens: 136_000 },
        {
          thisSubmit: { costUsd: 0.5, costEstimated: true },
          session: {
            incomplete: false,
            promptTokens: 100,
            completionTokens: 20,
            costUsd: 2,
            eventCount: 1
          }
        }
      )
    ).toEqual([
      {
        scope: "run",
        tokens: { kind: "total", total: 136_000 },
        cost: { value: "≈ $0.50", hint: ESTIMATED_COST_HINT }
      },
      {
        scope: "chat",
        tokens: { kind: "split", prompt: 100, completion: 20 },
        cost: { value: "$2.00", hint: "Provider-reported" }
      }
    ]);
    expect(
      usageGridRows(null, { session: { incomplete: true, costUsd: 3, eventCount: 1 } })
    ).toEqual([
      {
        scope: "chat",
        tokens: { kind: "incomplete", reason: "Incomplete — some turns have no provider usage" },
        cost: null
      }
    ]);
  });
});
