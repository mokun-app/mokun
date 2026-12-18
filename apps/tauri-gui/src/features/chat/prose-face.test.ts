import { describe, expect, it } from "vitest";
import { PROSE_BODY_CLASS, fontStacks } from "../../ui/theme/tokens.js";
import {
  PROSE_LINE_BOX_RATIO,
  SANS_LINE_BOX_RATIO,
  flowBlockTrim,
  proseLineHeight,
  textBlockTrim
} from "./markdown-prose-metrics.js";
import { bodyText, faceSize, headingFaceStyle, proseFaceFor } from "./prose-face.js";

describe("prose face (Swift ProseFace)", () => {
  it("sets the Code body in the sans and the Chat body in the serif", () => {
    expect(proseFaceFor("code")).toBe("sans");
    expect(proseFaceFor("chat")).toBe("serif");
  });

  it("sits the sans two under the serif, floored at 11", () => {
    expect(faceSize("serif", 14)).toBe(14);
    expect(faceSize("sans", 14)).toBe(12);
    expect(faceSize("sans", 19)).toBe(17);
    expect(faceSize("sans", 12)).toBe(11);
  });

  it("keeps the serif body exactly as the answer flow sets it", () => {
    const text = bodyText("serif", 14);
    expect(text.fontFamily).toBe(fontStacks.proseText);
    expect(text.className).toBe(PROSE_BODY_CLASS);
    expect(text.fontSize).toBe(14);
    expect(text.lineHeight).toBe(proseLineHeight(14));
    expect(text.lineHeight).toBe(22.47);
    expect(text.flowTrim).toBe(flowBlockTrim(14));
    expect(bodyText("serif", 19).lineHeight).toBe(30.5);
  });

  it("sets the sans body in the chrome face without the Pagella stroke class", () => {
    const text = bodyText("sans", 14);
    expect(text.fontFamily).toBe(fontStacks.chrome);
    expect(text.className).toBeUndefined();
    expect(text.fontSize).toBe(12);
    // Geist natural box + 0.28 × size, no AppKit font leading.
    expect(text.lineHeight).toBe(18.96);
    expect(text.lineHeight).toBe(Math.round((12 * SANS_LINE_BOX_RATIO + 0.28 * 12) * 100) / 100);
    expect(text.flowTrim).toBe(0);
    expect(bodyText("sans", 19).lineHeight).toBe(26.86);
  });

  it("takes the bubble's spacing and box for the user message in either face", () => {
    const options = { spacingScale: 0.38, serifBoxRatio: PROSE_LINE_BOX_RATIO };
    const serif = bodyText("serif", 14, options);
    expect(serif.lineHeight).toBe(proseLineHeight(14, 14, 0.38, PROSE_LINE_BOX_RATIO));
    expect(serif.textTrim).toBe(textBlockTrim(14, 0.38));
    const sans = bodyText("sans", 14, options);
    expect(sans.lineHeight).toBe(20.16);
    expect(sans.textTrim).toBe(2.28);
  });

  it("keeps headings serif only where the body is sans", () => {
    expect(headingFaceStyle("serif")).toBeNull();
    expect(headingFaceStyle("sans")).toEqual({
      fontFamily: fontStacks.proseText,
      className: PROSE_BODY_CLASS
    });
  });
});
