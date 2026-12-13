import { describe, expect, it } from "vitest";
import { sanitizeUserVisibleAssistantText } from "./presentation/sanitize-user-visible-assistant.js";
import {
  capCumulativeStreamWire,
  diffStreamingReasoningWire,
  liveReasoningRailPreview,
  liveReasoningRailPreviewFromSanitized,
  MAX_CUMULATIVE_STREAM_WIRE_CHARS,
  MAX_LIVE_REASONING_RAIL_CHARS
} from "./live-reasoning-rail.js";

describe("liveReasoningRailPreview", () => {
  it("passes short reasoning through", () => {
    expect(liveReasoningRailPreview("scan the workspace")).toBe("scan the workspace");
  });

  it("keeps a stable head when capping long reasoning", () => {
    const body = `HEAD_MARKER${"a".repeat(MAX_LIVE_REASONING_RAIL_CHARS)}`;
    const preview = liveReasoningRailPreview(body);
    expect(preview.startsWith("HEAD_MARKER")).toBe(true);
    expect(preview.endsWith("…")).toBe(true);
    expect(preview.length).toBe(MAX_LIVE_REASONING_RAIL_CHARS);
    // Growth past the budget never moves the collapsed line.
    expect(liveReasoningRailPreview(`${body} more tokens streamed later`)).toBe(preview);
  });

  it("strips empty/control-only text", () => {
    expect(liveReasoningRailPreview("   ")).toBe("");
  });
});

describe("liveReasoningRailPreviewFromSanitized", () => {
  const bodies = [
    "scan the workspace",
    "   padded thought   ",
    `${"plan the change carefully. ".repeat(20)}TAIL_MARKER`,
    "[AUTO VERIFY] passed\n\nNow I will read src/app.ts before editing.",
    "Checking the layout.\n<system-reminder>internal</system-reminder>\nThen the tests.",
    `${"reasoning line\n".repeat(40)}**[AUTO VERIFY]** read first\n\nfinal step: edit the file`,
    "[TOOL CONTEXT] only chrome"
  ];

  it("matches the sanitizing preview when handed the flush's sanitized body", () => {
    for (const body of bodies) {
      const sanitized = sanitizeUserVisibleAssistantText(body).trim();
      expect(liveReasoningRailPreviewFromSanitized(sanitized)).toBe(liveReasoningRailPreview(body));
    }
  });

  it("is the head of the sanitized body without re-running the sanitizer", () => {
    const sanitized = `HEAD_MARKER${"x".repeat(160_000)}`;
    const preview = liveReasoningRailPreviewFromSanitized(sanitized);
    expect(preview).toBe(`${sanitized.slice(0, MAX_LIVE_REASONING_RAIL_CHARS - 1)}…`);
    expect(liveReasoningRailPreviewFromSanitized("  ")).toBe("");
  });
});

describe("capCumulativeStreamWire", () => {
  it("returns the same string under the cap and the tail above it", () => {
    const short = "still thinking";
    expect(capCumulativeStreamWire(short)).toBe(short);
    expect(capCumulativeStreamWire(null)).toBeNull();
    const body = `${"a".repeat(MAX_CUMULATIVE_STREAM_WIRE_CHARS)}TAIL`;
    const capped = capCumulativeStreamWire(body);
    expect(capped.endsWith("TAIL")).toBe(true);
    expect(capped).toHaveLength(MAX_CUMULATIVE_STREAM_WIRE_CHARS);
  });
});

describe("diffStreamingReasoningWire", () => {
  it("returns none when unchanged", () => {
    expect(diffStreamingReasoningWire("a", "a")).toEqual({ kind: "none" });
    expect(diffStreamingReasoningWire(null, null)).toEqual({ kind: "none" });
  });

  it("replaces on first chunk and clear", () => {
    expect(diffStreamingReasoningWire(null, "hello")).toEqual({
      kind: "replace",
      value: "hello"
    });
    expect(diffStreamingReasoningWire("hello", null)).toEqual({
      kind: "replace",
      value: null
    });
  });

  it("appends when next is a pure prefix extension", () => {
    expect(diffStreamingReasoningWire("hello", "hello world")).toEqual({
      kind: "append",
      delta: " world"
    });
  });

  it("replaces when the body is rewritten rather than extended", () => {
    expect(diffStreamingReasoningWire("hello", "hallo")).toEqual({
      kind: "replace",
      value: "hallo"
    });
  });
});
