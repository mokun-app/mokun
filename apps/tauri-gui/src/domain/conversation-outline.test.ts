import { describe, expect, it } from "vitest";
import {
  OUTLINE_DASH,
  OUTLINE_PROBE,
  currentOutlineIndex,
  outlineDashFor,
  outlineDashOffset,
  outlineDashTone,
  outlineDashWidth,
  outlineLensEmphasis,
  outlineFocusAt,
  outlineProbeRatio,
  outlineDashLayout,
  outlineSelectionAfterScroll,
  readChapter,
  readConversationOutline,
  readSideTask
} from "./conversation-outline.js";
import { readChatMessage } from "./presentation.js";

describe("outline readers", () => {
  it("decodes chapters, side tasks and outline entries", () => {
    expect(readChapter({ title: "Setup", summary: "" })).toEqual({ title: "Setup" });
    expect(readChapter({ title: " " })).toBeUndefined();
    expect(
      readSideTask({
        title: "Add tests",
        summary: "s",
        prompt: "p",
        status: "started",
        sessionId: "s2"
      })
    ).toEqual({
      title: "Add tests",
      summary: "s",
      prompt: "p",
      status: "started",
      sessionId: "s2"
    });
    expect(readSideTask({ title: "x", status: "bogus" })?.status).toBe("offered");
    expect(
      readConversationOutline({
        entries: [
          { anchorMessageId: "u1", title: "Hi", kind: "request" },
          { anchorMessageId: "t1", title: "Build", kind: "chapter", summary: "sum" },
          { anchorMessageId: "", title: "bad" }
        ]
      })
    ).toEqual([
      { anchorMessageId: "u1", title: "Hi", kind: "request" },
      { anchorMessageId: "t1", title: "Build", kind: "chapter", summary: "sum" }
    ]);
    expect(readConversationOutline(null)).toBeNull();
    expect(readConversationOutline({ entries: [] })).toBeNull();
  });

  it("carries chapter / sideTask on the message presentation", () => {
    const message = readChatMessage({
      id: "t1",
      order: 1,
      role: "tool",
      text: "",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Chapter",
        summary: "",
        icon: "read",
        chapter: { title: "Deploy" }
      }
    });
    expect(message?.presentation?.chapter).toEqual({ title: "Deploy" });
    expect(message?.presentation?.sideTask).toBeUndefined();
  });
});

describe("outlineDashLayout", () => {
  it("shows every dash at the full gap when they fit", () => {
    expect(outlineDashLayout(4, 400)).toEqual({ gap: OUTLINE_DASH.gapMax, indices: [0, 1, 2, 3] });
  });

  it("compresses the gap before dropping dashes", () => {
    // 20 dashes · 2 px + 19 gaps must fit 140 px → gap 5.
    const layout = outlineDashLayout(20, 140);
    expect(layout.gap).toBe(5);
    expect(layout.indices).toHaveLength(20);
  });

  it("shows every n-th dash once the minimum gap overflows", () => {
    const layout = outlineDashLayout(100, 120);
    const height =
      layout.indices.length * OUTLINE_DASH.height + (layout.indices.length - 1) * layout.gap;
    expect(layout.gap).toBe(OUTLINE_DASH.gapMin);
    expect(height).toBeLessThanOrEqual(120);
    expect(layout.indices[0]).toBe(0);
    expect(layout.indices.length).toBeLessThan(100);
  });

  it("maps the current entry onto the dash at or before it", () => {
    expect(outlineDashFor([0, 5, 10], 7)).toBe(5);
    expect(outlineDashFor([0, 5, 10], 10)).toBe(10);
    expect(outlineDashFor([0, 5, 10], -1)).toBe(-1);
  });
});

describe("currentOutlineIndex", () => {
  it("is the last anchor at or above the reading line", () => {
    // 500 px viewport → reading line at 150 px.
    expect(currentOutlineIndex([-300, 40, 200], 500)).toBe(1);
    expect(currentOutlineIndex([-300, 160, 200], 500)).toBe(0);
  });

  it("keeps the section above while the next anchor is still below the line", () => {
    expect(currentOutlineIndex([-900, -300, 400], 500)).toBe(1);
  });

  it("treats unloaded anchors as above and reports none when the reader is above every anchor", () => {
    expect(currentOutlineIndex([null, 800], 500)).toBe(0);
    expect(currentOutlineIndex([600, 800], 500)).toBe(-1);
  });

  it("lets the closing sections become current at the transcript's end", () => {
    // Last anchor at 400 px of a 500 px viewport: below the reading line…
    expect(currentOutlineIndex([-900, -300, 400], 500, 1_000)).toBe(1);
    // …but reached once the reader is at the bottom (line at 90 %).
    expect(currentOutlineIndex([-900, -300, 400], 500, 0)).toBe(2);
  });
});

describe("outlineProbeRatio", () => {
  it("slides from the reading line to the end line over the last viewport", () => {
    expect(outlineProbeRatio(5_000, 800)).toBe(OUTLINE_PROBE.reading);
    expect(outlineProbeRatio(800, 800)).toBe(OUTLINE_PROBE.reading);
    expect(outlineProbeRatio(400, 800)).toBeCloseTo(
      (OUTLINE_PROBE.reading + OUTLINE_PROBE.end) / 2
    );
    expect(outlineProbeRatio(0, 800)).toBeCloseTo(OUTLINE_PROBE.end);
    expect(outlineProbeRatio(-20, 800)).toBeCloseTo(OUTLINE_PROBE.end);
    expect(outlineProbeRatio(0, 0)).toBe(OUTLINE_PROBE.reading);
  });
});

describe("outlineDashOffset", () => {
  it("steps by one dash pitch per slot", () => {
    expect(outlineDashOffset(0, 7)).toBe(0);
    expect(outlineDashOffset(3, 7)).toBe(3 * (OUTLINE_DASH.height + 7));
    expect(outlineDashOffset(-1, 7)).toBe(0);
  });
});

describe("outlineSelectionAfterScroll", () => {
  const selection = { index: 4, at: 1_000 };

  it("keeps a clicked entry focused while its jump scrolls", () => {
    expect(outlineSelectionAfterScroll(selection, 3, 1_200)).toBe(selection);
  });

  it("releases once the probe reaches it or the reader scrolls later", () => {
    expect(outlineSelectionAfterScroll(selection, 4, 1_200)).toBeNull();
    expect(outlineSelectionAfterScroll(selection, 2, 4_000)).toBeNull();
    expect(outlineSelectionAfterScroll(null, 2, 1_000)).toBeNull();
  });
});

describe("outline lens (Swift ConversationOutlinePolicy.dashWidth)", () => {
  it("grows the focused dash and falls off smoothly and symmetrically", () => {
    expect(outlineDashWidth(4, 4, false)).toBeCloseTo(OUTLINE_DASH.peakWidth);
    expect(outlineDashWidth(4, null, false)).toBe(OUTLINE_DASH.requestWidth);
    expect(outlineDashWidth(4, null, true)).toBe(OUTLINE_DASH.chapterWidth);
    const widths = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((slot) => outlineDashWidth(slot, 4, false));
    for (let distance = 1; distance <= 4; distance += 1) {
      expect(widths[4 + distance]!).toBeLessThan(widths[4 + distance - 1]!);
      expect(widths[4 + distance]!).toBeCloseTo(widths[4 - distance]!);
    }
    expect(widths[0]! - OUTLINE_DASH.requestWidth).toBeLessThan(1);
    expect(outlineDashWidth(2, 2.5, false)).toBeCloseTo(outlineDashWidth(3, 2.5, false));
  });

  it("maps a pointer to a fractional slot clamped to the strip", () => {
    const pitch = OUTLINE_DASH.height + 9;
    const half = OUTLINE_DASH.height / 2;
    expect(outlineFocusAt(half, 9, 5)).toBeCloseTo(0);
    expect(outlineFocusAt(half + 2.5 * pitch, 9, 5)).toBeCloseTo(2.5);
    expect(outlineFocusAt(-40, 9, 5)).toBe(0);
    expect(outlineFocusAt(4000, 9, 5)).toBe(4);
    expect(outlineFocusAt(10, 9, 0)).toBeNull();
  });
});

describe("outline at rest (Swift ConversationOutlinePolicy.dashTone)", () => {
  it("darkens only the current dash at rest and follows the lens when it is up", () => {
    expect(outlineDashTone(3, null, 3)).toBe(1);
    expect(outlineDashTone(2, null, 3)).toBe(0);
    expect(outlineDashTone(2, null, -1)).toBe(0);
    expect(outlineDashTone(2, 3, 3)).toBeCloseTo(outlineLensEmphasis(2, 3));
    expect(outlineDashTone(2, 3, 3)).toBeGreaterThan(0);
  });
});
