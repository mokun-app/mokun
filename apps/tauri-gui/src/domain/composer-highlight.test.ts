import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  composerHighlightSegments,
  composerHighlightTokens,
  type ComposerHighlightToken
} from "./composer-highlight.js";

// `contracts/composer-highlight.json` is the cross-client table: Swift
// `ComposerTokenHighlightTests` asserts the same cases.
const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/composer-highlight.json", import.meta.url), "utf8")
) as {
  cases: { name: string; text: string; tokens: ComposerHighlightToken[] }[];
};

describe("contracts/composer-highlight.json", () => {
  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(composerHighlightTokens(c.text)).toEqual(c.tokens);
  });
});

describe("quoted #file references", () => {
  const file = (start: number, length: number) => ({ kind: "file", start, length });

  it('spans #"…" through the closing quote', () => {
    expect(composerHighlightTokens('open #"Kunden/Nordlicht GmbH/Angebot.docx" now')).toEqual([
      file(5, 37)
    ]);
  });

  it("falls back to the plain run without a closing quote on the line", () => {
    expect(composerHighlightTokens('#"a b')).toEqual([file(0, 3)]);
    expect(composerHighlightTokens('#"a b\nc"')).toEqual([file(0, 3)]);
  });

  it("handles a quoted and a plain reference in one draft", () => {
    expect(composerHighlightTokens('see #"x y" and #z.md')).toEqual([file(4, 6), file(15, 5)]);
  });

  it("needs a word start and at least one character inside the quotes", () => {
    expect(composerHighlightTokens('C#"a b"')).toEqual([]);
    expect(composerHighlightTokens('#"" x')).toEqual([file(0, 3)]);
  });
});

describe("composerHighlightSegments", () => {
  it("covers the whole draft in order", () => {
    const text = "/review #lib/x.ts now";
    const segments = composerHighlightSegments(text, composerHighlightTokens(text));
    expect(segments).toEqual([
      { text: "/review ", kind: null },
      { text: "#lib/x.ts", kind: "file" },
      { text: " now", kind: null }
    ]);
    expect(segments.map((segment) => segment.text).join("")).toBe(text);
  });

  it("returns one plain run without tokens", () => {
    expect(composerHighlightSegments("hi", [])).toEqual([{ text: "hi", kind: null }]);
  });
});
