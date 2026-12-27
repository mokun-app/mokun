import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RuntimeOwnershipCard, TaskBudgetCard } from "./AdvancedDiagnostics.js";
import { ESTIMATED_COST_HINT } from "../../domain/usage-honesty.js";

describe("TaskBudgetCard cost rows", () => {
  it("shows a list-price cost as ≈ with the estimate hint", () => {
    render(
      <TaskBudgetCard
        mode="light"
        taskBudget={null}
        usageLedger={{
          thisSubmit: { costUsd: 0.42, costEstimated: true },
          session: { incomplete: false, costUsd: 1.5, costEstimated: true, eventCount: 2 }
        }}
      />
    );
    expect(screen.getByText("≈ $0.42")).toBeDefined();
    expect(screen.getByText("≈ $1.50")).toBeDefined();
    expect(screen.getByText("Estimated").closest("[title]")?.getAttribute("title")).toBe(
      ESTIMATED_COST_HINT
    );
    expect(screen.queryByText("Provider-reported")).toBeNull();
  });

  it("keeps a provider-reported cost exactly as before", () => {
    render(
      <TaskBudgetCard
        mode="light"
        taskBudget={null}
        usageLedger={{
          thisSubmit: { costUsd: 0.012 },
          session: { incomplete: false, costUsd: 0.012, eventCount: 1 }
        }}
      />
    );
    expect(screen.getByText("Provider-reported")).toBeDefined();
    expect(screen.getByText("Provider-reported (session)")).toBeDefined();
    expect(screen.getAllByText("$0.012")).toHaveLength(2);
    expect(screen.getByText("Provider-reported").closest("[title]")).toBeNull();
  });
});

describe("RuntimeOwnershipCard", () => {
  it("says who started the runtime, once", () => {
    render(<RuntimeOwnershipCard mode="light" />);
    expect(screen.getAllByText("Started by another Mokun client")).toHaveLength(1);
  });
});
