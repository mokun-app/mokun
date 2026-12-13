// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ComposerContextPopover } from "./ComposerContextPopover.js";
import { ASSUMED_CONTEXT_WINDOW_NOTE, contextMeterInput } from "./ContextMeter.js";

const meter = (tokens: number | null, max: number | null, assumed = false) =>
  contextMeterInput({
    contextTokens: tokens,
    maxContextTokens: max,
    contextWindowAssumed: assumed
  });

describe("ComposerContextPopover", () => {
  it("shows the window as used / total, or Idle while the window is unknown", () => {
    const { rerender } = render(
      <ComposerContextPopover mode="light" meter={meter(1_200, 65_536)} />
    );
    expect(screen.getByText("1.2K / 65.5K")).toBeDefined();
    rerender(<ComposerContextPopover mode="light" meter={meter(null, null)} />);
    expect(screen.getByText("Idle")).toBeDefined();
  });

  it("holds nothing but Context and Usage", () => {
    render(<ComposerContextPopover mode="light" meter={meter(10, 100)} />);
    expect(screen.getAllByRole("region").map((card) => card.getAttribute("aria-label"))).toEqual([
      "Context"
    ]);
    for (const gone of ["Runtime", "Messages", "Integrations", "Provider", "Editor"]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
  });

  it("explains an assumed context window next to the meter", () => {
    const { rerender } = render(
      <ComposerContextPopover mode="light" meter={meter(1_200, 65_536)} />
    );
    expect(screen.queryByTitle(/assumed/)).toBeNull();
    rerender(<ComposerContextPopover mode="light" meter={meter(1_200, 65_536, true)} />);
    expect(
      screen.getByTitle(new RegExp(`\\(assumed\\) — ${ASSUMED_CONTEXT_WINDOW_NOTE}`))
    ).toBeDefined();
    expect(screen.getByText(/\(assumed\)/)).toBeDefined();
  });

  it("marks a list-price cost as an estimate and keeps provider-reported cost plain", () => {
    const { rerender } = render(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        usageLedger={{
          thisSubmit: { costUsd: 0.42, costEstimated: true },
          session: { incomplete: false, costUsd: 1.5, costEstimated: true, eventCount: 2 }
        }}
      />
    );
    expect(screen.getByText("Estimated")).toBeDefined();
    expect(screen.getByText("Estimated (session)")).toBeDefined();
    expect(screen.queryByText("Provider-reported")).toBeNull();
    expect(
      screen.getByTitle("≈ $0.42 — Estimated from list prices — not reported by the provider")
    ).toBeDefined();

    rerender(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        usageLedger={{
          thisSubmit: { costUsd: 0.42 },
          session: { incomplete: false, costUsd: 1.5, eventCount: 2 }
        }}
      />
    );
    expect(screen.getByText("Provider-reported")).toBeDefined();
    expect(screen.queryByText("Estimated")).toBeNull();
  });

  it("names why the session total is incomplete instead of a number", () => {
    render(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        usageLedger={{ session: { incomplete: true, incompleteReason: "Turn 2 has no usage" } }}
      />
    );
    expect(screen.getByText("Turn 2 has no usage")).toBeDefined();
  });
});
