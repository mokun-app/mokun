// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readContextBreakdown } from "../../domain/context-breakdown.js";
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
    expect(screen.getByText("1.2K")).toBeDefined();
    expect(screen.getByText("/ 65.5K tokens")).toBeDefined();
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
    expect(screen.getByTitle(ASSUMED_CONTEXT_WINDOW_NOTE)).toBeDefined();
    expect(screen.getByText("/ 65.5K tokens (assumed)")).toBeDefined();
  });

  it("lays run and chat out as label, compact tokens and cost, one line each", () => {
    render(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        cacheHitRatio={0.99}
        taskBudget={{ totalTokens: 98_000 }}
        usageLedger={{
          thisSubmit: { costUsd: 0.0421 },
          session: {
            incomplete: false,
            promptTokens: 134_016,
            completionTokens: 1_659,
            costUsd: 1.5,
            eventCount: 2
          }
        }}
      />
    );
    expect(screen.getByText("From cache")).toBeDefined();
    expect(screen.getByText("99%")).toBeDefined();
    expect(screen.getByText("This run")).toBeDefined();
    expect(screen.getByText("98K tokens")).toBeDefined();
    expect(screen.getByText("$0.0421")).toBeDefined();
    expect(screen.getByText("This chat")).toBeDefined();
    const chat = screen.getByText("136K tokens", { selector: "span[title]" });
    expect(chat.getAttribute("title")).toBe("134,016 input · 1,659 output");
    expect(screen.getAllByTitle("Provider-reported")).toHaveLength(2);
    expect(screen.queryByText(/prompt/)).toBeNull();
  });

  it("marks a list-price cost as an estimate in the cost tooltip", () => {
    render(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        usageLedger={{
          thisSubmit: { costUsd: 0.42, costEstimated: true },
          session: { incomplete: false, costUsd: 1.5, costEstimated: true, eventCount: 2 }
        }}
      />
    );
    const estimate = "Estimated from list prices — not reported by the provider";
    expect(screen.getByText("≈ $0.42").getAttribute("title")).toBe(estimate);
    expect(screen.getByText("≈ $1.50").getAttribute("title")).toBe(estimate);
    expect(screen.queryByTitle("Provider-reported")).toBeNull();
  });

  it("says Incomplete for the chat total and keeps the reason in its tooltip", () => {
    render(
      <ComposerContextPopover
        mode="light"
        meter={meter(null, null)}
        usageLedger={{ session: { incomplete: true, incompleteReason: "Turn 2 has no usage" } }}
      />
    );
    expect(screen.getByText("Incomplete").getAttribute("title")).toBe("Turn 2 has no usage");
  });

  describe("with a breakdown", () => {
    const breakdown = readContextBreakdown({
      totalTokens: 54_800,
      compactAtTokens: 102_400,
      parts: [
        { kind: "system", tokens: 4_100, items: [{ key: "rules", tokens: 4_100 }] },
        {
          kind: "tools",
          tokens: 19_600,
          items: [
            { key: "builtin", tokens: 15_200, count: 41 },
            { key: "mcp:notes", tokens: 4_400, count: 9 }
          ]
        },
        {
          kind: "toolResults",
          tokens: 31_100,
          items: [
            { key: "tool:read_file", tokens: 20_000, count: 14 },
            { key: "otherTools", tokens: 11_100, count: 3 }
          ]
        }
      ]
    });

    it("lists the parts, opens tools and tool results, and closes on a click", () => {
      render(
        <ComposerContextPopover
          mode="light"
          meter={meter(54_800, 128_000)}
          contextBreakdown={breakdown}
        />
      );
      const tools = screen.getByRole("button", { name: /^Tools/ });
      expect(tools.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("MCP · notes")).toBeDefined();
      expect(screen.getByText("read_file")).toBeDefined();
      expect(screen.getByText("3 more")).toBeDefined();
      const system = screen.getByRole("button", { name: /^System prompt/ });
      expect(system.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(system);
      expect(screen.getByText("Mokun’s rules")).toBeDefined();
      fireEvent.click(tools);
      expect(screen.queryByText("MCP · notes")).toBeNull();
      expect(screen.getByText("Compacts at 102K")).toBeDefined();
      expect(screen.getByText("47.6K left")).toBeDefined();
      expect(screen.getByText("Free")).toBeDefined();
      expect(screen.getByText("Parts are estimated.")).toBeDefined();
    });

    it("sends the compact control, and says so when a run is in progress", () => {
      let sent = 0;
      const { rerender } = render(
        <ComposerContextPopover
          mode="light"
          meter={meter(54_800, 128_000)}
          contextBreakdown={breakdown}
          onCompact={() => (sent += 1)}
        />
      );
      fireEvent.click(screen.getByRole("button", { name: "Compact now" }));
      expect(sent).toBe(1);
      rerender(
        <ComposerContextPopover
          mode="light"
          meter={meter(54_800, 128_000)}
          contextBreakdown={breakdown}
          generating
          onCompact={() => (sent += 1)}
        />
      );
      expect(screen.getByRole("button", { name: "Compact after this run" })).toBeDefined();
    });

    it("shows no list, button or footnote before the first request", () => {
      render(
        <ComposerContextPopover mode="light" meter={meter(0, 128_000)} onCompact={() => {}} />
      );
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByText("Parts are estimated.")).toBeNull();
    });

    it("puts From cache first in Usage only when the runtime reported a ratio", () => {
      const usageLedger = { thisSubmit: { costUsd: 0.1 } };
      const { rerender } = render(
        <ComposerContextPopover
          mode="light"
          meter={meter(10, 100)}
          usageLedger={usageLedger}
          cacheHitRatio={0.87}
        />
      );
      expect(screen.getByText("From cache").nextElementSibling?.textContent).toBe("87%");
      rerender(
        <ComposerContextPopover mode="light" meter={meter(10, 100)} usageLedger={usageLedger} />
      );
      expect(screen.queryByText("From cache")).toBeNull();
    });
  });
});
