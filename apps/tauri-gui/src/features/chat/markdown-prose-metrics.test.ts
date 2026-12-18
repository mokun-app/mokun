import { describe, expect, it } from "vitest";
import {
  FLOW_LINE_BOX_RATIO,
  PROSE_LINE_BOX_RATIO,
  SANS_LINE_BOX_RATIO,
  flowBlockTrim,
  footerGlyphEm,
  footerIconSize,
  footerLabelSize,
  headingFontSize,
  headingTopPadding,
  markdownSpacing,
  proseLineHeight,
  textBlockTrim
} from "./markdown-prose-metrics.js";

describe("markdown prose metrics (Swift MarkdownText)", () => {
  it("adds SwiftUI lineSpacing on top of the natural Palatino box", () => {
    // AppKit flow: 1.295 box + 0.03 leading per point + 0.28 × 18 answer lineSpacing.
    expect(proseLineHeight(18)).toBe(28.89);
    expect(flowBlockTrim(18)).toBe(0.27);
    // SwiftUI `Text` (user bubble, tables) keeps the 1.11 box.
    expect(proseLineHeight(18, 18, 0.28, PROSE_LINE_BOX_RATIO)).toBe(25.56);
    expect(textBlockTrim(18)).toBe(2.79);
    expect(proseLineHeight(18, 22)).toBe(34.19);
    expect(textBlockTrim(18, undefined, 22)).toBe(2.85);
  });

  it("sets the sans on its own natural box and no font leading", () => {
    // Geist 1.3 box + 0.28 × size; the serif's 1.295 box + 0.03 leading does not apply.
    expect(SANS_LINE_BOX_RATIO).toBe(1.3);
    expect(proseLineHeight(12, 12, 0.28, FLOW_LINE_BOX_RATIO, "sans")).toBe(18.96);
    expect(proseLineHeight(17, 17, 0.28, FLOW_LINE_BOX_RATIO, "sans")).toBe(26.86);
    expect(proseLineHeight(14)).toBe(22.47);
    expect(flowBlockTrim(17, "sans")).toBe(0);
    expect(textBlockTrim(12, 0.38, 12, "sans")).toBe(2.28);
  });

  it("mirrors HeadingBlock sizes and padding", () => {
    expect(headingFontSize(1, 14)).toBe(22);
    expect(headingFontSize(2, 18)).toBe(22);
    expect(headingFontSize(2, 14)).toBe(18);
    expect(headingFontSize(3, 18)).toBe(19);
    expect(headingTopPadding(1)).toBe(6);
    expect(headingTopPadding(2)).toBe(3);
  });

  it("sizes the assistant footer like MokunIconSize.chat / chatChrome", () => {
    expect(footerIconSize(18)).toBe(15);
    expect(footerIconSize(14)).toBe(12);
    expect(footerGlyphEm(18)).toBe(19);
    expect(footerLabelSize(18)).toBe(12);
    expect(footerLabelSize(14)).toBe(11);
  });

  it("derives block and list-item gaps from the chat size", () => {
    expect(markdownSpacing(18)).toEqual({ block: 13.5, listItem: 5.4 });
    expect(markdownSpacing(14).block).toBe(10.5);
  });
});
