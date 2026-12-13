import { describe, expect, it } from "vitest";
import { sampleAnswer } from "./answer-preview.js";

const base = { length: "balanced", tone: "neutral", structure: true, emoji: false } as const;

describe("sampleAnswer", () => {
  it("changes with length and tone", () => {
    const brief = sampleAnswer({ ...base, length: "brief" });
    expect(brief.length).toBeLessThan(sampleAnswer(base).length);
    expect(sampleAnswer({ ...base, tone: "playful" })).toContain(
      "Good news: you already have dinner"
    );
    expect(sampleAnswer({ ...base, tone: "playful" })).toContain("Buon appetito.");
    expect(sampleAnswer({ ...base, tone: "playful", length: "brief" })).not.toContain(
      "Buon appetito"
    );
    expect(sampleAnswer({ ...base, tone: "warm" })).toContain("lovely little combination");
    expect(sampleAnswer(base)).not.toContain("lovely");
  });

  it("puts one emoji per voice on the opener (and the playful closer), none for neutral", () => {
    const playful = sampleAnswer({ ...base, tone: "playful", emoji: true });
    expect(playful.match(/🍝/gu)).toHaveLength(2);
    expect(playful).not.toContain("✨");
    const warm = sampleAnswer({ ...base, tone: "warm", emoji: true });
    expect(warm.match(/✨/gu)).toHaveLength(1);
    expect(warm).not.toContain("🍝");
    expect(sampleAnswer({ ...base, emoji: true })).toBe(sampleAnswer(base));
    expect(sampleAnswer({ ...base, tone: "playful" })).not.toMatch(/🍝/u);
  });

  it("is Markdown: headings and lists in thorough answers only while structure is on", () => {
    const structured = sampleAnswer({ ...base, length: "thorough" });
    expect(structured).toContain("### Ingredients");
    expect(structured).toContain("\n- 200 g pasta");
    expect(structured).not.toContain("•");
    const plain = sampleAnswer({ ...base, length: "thorough", structure: false });
    expect(plain).not.toContain("###");
    expect(plain).not.toContain("\n- ");
  });

  it("previews a not-yet-reported pick as the middle option", () => {
    expect(sampleAnswer({ length: null, tone: null, structure: null, emoji: null })).toBe(
      sampleAnswer(base)
    );
  });
});
