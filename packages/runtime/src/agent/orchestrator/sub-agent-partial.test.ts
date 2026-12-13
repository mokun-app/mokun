import { describe, expect, it } from "vitest";
import {
  classifySubAgentResult,
  isSubAgentResultFailed,
  isSubAgentResultPartial
} from "./sub-agent-partial.js";

describe("sub-agent result outcome classification", () => {
  it("detects a max-turn marker in a long result's tail before truncation", () => {
    const body = "x".repeat(25_000);
    const raw = `${body}\nReached maximum turn limit`;
    expect(isSubAgentResultPartial(raw)).toBe(true);
    // Truncate-then-inspect would miss this — the marker is past 20k.
    expect(isSubAgentResultPartial(raw.slice(0, 20_000))).toBe(false);
  });

  it("detects bracketed abort markers in the tail", () => {
    expect(isSubAgentResultPartial("work\n[sub-agent aborted by parent]\n")).toBe(true);
    expect(isSubAgentResultPartial("clean successful result")).toBe(false);
  });

  it("does not treat parent result-text capping as partial", () => {
    expect(isSubAgentResultPartial("done work\n…[result text capped for parent]")).toBe(false);
    expect(isSubAgentResultPartial("done work\n…[output truncated]")).toBe(false);
    expect(classifySubAgentResult("done work\n…[result text capped for parent]")).toBe("completed");
  });

  it("classifies harness failure markers only — not free-text error/failed", () => {
    expect(isSubAgentResultFailed("[sub-agent Glyph failed]\n\nError: boom")).toBe(true);
    expect(isSubAgentResultFailed("[error] spawn_subagent requires a 'goal' parameter.")).toBe(
      true
    );
    expect(
      isSubAgentResultFailed(
        "[sub-agent coder completed]\nTests: no page errors\nIssues: handled errors"
      )
    ).toBe(false);
    expect(
      classifySubAgentResult(
        "[sub-agent coder completed]\nSummary: board-404 failed only because leftover file"
      )
    ).toBe("completed");
  });

  it("prefers failed over partial when both markers appear", () => {
    expect(classifySubAgentResult("[sub-agent Glyph failed]\nReached maximum turn limit")).toBe(
      "failed"
    );
  });

  it("treats cancelled trailer as partial (incompleteness marker)", () => {
    expect(isSubAgentResultPartial("wrote files\n[sub-agent cancelled]")).toBe(true);
    expect(classifySubAgentResult("wrote files\n[sub-agent cancelled]")).toBe("partial");
  });
});
