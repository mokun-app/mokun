import { describe, expect, it, vi } from "vitest";

import type { ToolDisplayCard } from "../../tools/definitions/tool-display-card.js";

const CARDS: Record<string, ToolDisplayCard> = {
  card_counts: {
    kind: "fields",
    outcome: [
      { keys: ["error_count"], phrase: "outcome.errors" },
      { keys: ["warning_count"], phrase: "outcome.warnings" }
    ]
  },
  card_length: {
    kind: "fields",
    outcome: [{ keys: ["hits", "result.hits"], phrase: "outcome.results", format: "length" }]
  },
  card_listing: {
    kind: "fields",
    outcome: [
      { keys: ["result.total"], phrase: "outcome.entries" },
      { keys: [], phrase: "outcome.entries", format: "lines" }
    ]
  },
  card_checks: {
    kind: "fields",
    items: {
      keys: ["checks"],
      title: ["check"],
      failedWhen: { key: "success", equals: [false] }
    },
    outcome: "checks"
  },
  card_no_outcome: { kind: "fields", facts: [{ keys: ["count"], label: "detail.count" }] },
  card_program: { kind: "program" },
  card_text: { kind: "text" }
};

vi.mock("../../tools/builtin-tool-display.js", () => ({
  toolDisplayCard: (name: string) => CARDS[name]
}));

const { deriveStepOutcome } = await import("./display-outcome.js");

const outcome = (toolName: string, body: unknown, failed = false) =>
  deriveStepOutcome({
    toolName,
    output: typeof body === "string" ? body : JSON.stringify(body),
    failed
  });

describe("deriveStepOutcome", () => {
  it("joins the counted phrases of a card and skips a zero beside a non-zero", () => {
    expect(outcome("card_counts", { error_count: 2, warning_count: 1 })?.text).toBe(
      "2 errors · 1 warning"
    );
    expect(outcome("card_counts", { error_count: 0, warning_count: 3 })?.text).toBe("3 warnings");
    expect(outcome("card_counts", { error_count: 0, warning_count: 0 })).toBeUndefined();
  });

  it("keeps a lone zero and carries the catalog phrase behind the text", () => {
    expect(outcome("card_counts", { error_count: 0 })).toEqual({
      text: "0 errors",
      phrase: { key: "outcome.errors", args: { count: 0 } }
    });
    expect(outcome("card_counts", { error_count: 1, warning_count: 2 })?.phrase).toEqual([
      { key: "outcome.errors", args: { count: 1 } },
      { key: "outcome.warnings", args: { count: 2 } }
    ]);
  });

  it("counts an array\x27s length through the first key that holds one", () => {
    expect(outcome("card_length", { result: { hits: [1, 2, 3] } })?.text).toBe("3 results");
    expect(outcome("card_length", { hits: "many" })).toBeUndefined();
  });

  it("counts the lines of a plain listing but reads a record by its key", () => {
    expect(outcome("card_listing", "a.md\nb.md\n[note: cut]\nc.md")?.text).toBe("3 entries");
    expect(outcome("card_listing", { result: { total: 5 } })?.text).toBe("5 entries");
  });

  it("says how many checks passed, or that all did", () => {
    const checks = (...results: boolean[]) => ({
      checks: results.map((success, index) => ({ check: `c${index}`, success }))
    });
    expect(outcome("card_checks", checks(true, false, true, true, true, true))?.text).toBe(
      "5 of 6 passed"
    );
    expect(outcome("card_checks", checks(true, true))?.text).toBe("all 2 passed");
    expect(outcome("card_checks", checks())).toBeUndefined();
  });

  it("keeps a failed run\x27s counts on a card that keeps its body", () => {
    expect(outcome("card_counts", { error_count: 1 }, true)?.text).toBe("1 error");
    expect(outcome("card_text", "a\nb", true)).toBeUndefined();
  });

  it("has none for a card without a declaration, a text result or an unknown tool", () => {
    expect(outcome("card_no_outcome", { count: 4 })).toBeUndefined();
    expect(outcome("card_text", "a\nb")).toBeUndefined();
    expect(outcome("no_such_tool", { count: 4 })).toBeUndefined();
    expect(outcome("card_counts", "")).toBeUndefined();
  });

  it("names a program\x27s exit code only when it is known and not 0", () => {
    expect(outcome("card_program", { exit_code: 1, output: "boom" }, true)?.text).toBe("exit 1");
    expect(outcome("card_program", "(exit 2: no output)", true)?.text).toBe("exit 2");
    expect(outcome("card_program", { exit_code: 0, output: "ok" })).toBeUndefined();
    expect(outcome("card_program", "plain output")).toBeUndefined();
  });
});
