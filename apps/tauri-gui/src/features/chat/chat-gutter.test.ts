import { describe, expect, it } from "vitest";
import { thinkingPreviewText } from "./chat-gutter.js";

describe("thinkingPreviewText", () => {
  it("strips fences, collapses whitespace, and caps length", () => {
    expect(thinkingPreviewText("hello   world")).toBe("hello world");
    expect(thinkingPreviewText("before ```code``` after")).toBe("before after");
    const long = "x".repeat(120);
    expect(thinkingPreviewText(long).endsWith("…")).toBe(true);
    expect(thinkingPreviewText(long).length).toBeLessThanOrEqual(93);
  });
});
