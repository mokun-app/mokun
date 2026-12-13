import { describe, expect, it } from "vitest";

import { hasXmlToolCallMarkup, stripXmlToolCallMarkup } from "./xml-tool-markup.js";

describe("stripXmlToolCallMarkup", () => {
  it("removes complete orphaned function blocks", () => {
    const input = [
      "Creating auth helper.",
      "<function=workspace_create>",
      "<parameter=path>src/lib/auth.ts</parameter>",
      "<parameter=content>export const x = 1;</parameter>",
      "</function>"
    ].join("\n");

    expect(stripXmlToolCallMarkup(input)).toBe("Creating auth helper.");
  });

  it("hides incomplete trailing tool xml while streaming", () => {
    const input = [
      "Creating auth helper.",
      "<function=workspace_create>",
      "<parameter=path>",
      "src/lib/auth.ts",
      "</parameter>",
      "<parameter=content>",
      "import { prisma }"
    ].join("\n");

    expect(stripXmlToolCallMarkup(input)).toBe("Creating auth helper.");
  });

  it("detects xml tool markup leaks", () => {
    expect(hasXmlToolCallMarkup("<function=workspace_create>")).toBe(true);
    expect(hasXmlToolCallMarkup("<channel>analysis<message>thinking")).toBe(true);
    expect(hasXmlToolCallMarkup("All done.")).toBe(false);
  });

  it("hides Gemma-style thought channel markup from visible assistant text", () => {
    expect(stripXmlToolCallMarkup("<channel>thought\nI should search first")).toBe("");
    expect(
      stripXmlToolCallMarkup("<channel>thought\nI should search first\n<channel>final\nAnswer")
    ).toBe("Answer");
    expect(
      stripXmlToolCallMarkup(
        "<channel>analysis<message>I should search first</message></channel><channel>final<message>Answer</message></channel>"
      )
    ).toBe("Answer");
  });
});
