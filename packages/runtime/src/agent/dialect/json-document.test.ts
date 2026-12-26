import { describe, expect, it } from "vitest";

import { isJsonOrJsonc, prepareJsonDocumentWrite } from "./json-document.js";

describe("json documents", () => {
  it("does not strip prose for document writes", () => {
    const prepared = prepareJsonDocumentWrite('not json {"a":1}');
    expect(prepared.repaired).toBe(false);
  });

  it("auto-repairs invalid .json file content with a note", () => {
    const prepared = prepareJsonDocumentWrite('{"a":1, "b": "cut');
    expect(prepared.repaired).toBe(true);
    expect(JSON.parse(prepared.content)).toMatchObject({ a: 1 });
    expect(prepared.note).toMatch(/repaired/i);
  });

  it.each([
    '{"a":1,}',
    '{\n  // c\n  "a": [1, 2,], /* x */\n}\n',
    '{"u": "http://x // not a comment", "t": "a,]"}'
  ])("stores JSON and JSONC as sent: %s", (text) => {
    expect(prepareJsonDocumentWrite(text)).toEqual({ content: text, repaired: false });
  });

  it("does not take a comma-less or unterminated comment for JSONC", () => {
    expect(isJsonOrJsonc('{"a": 1 "b": 2}')).toBe(false);
    expect(isJsonOrJsonc('{"a": 1 /* open }')).toBe(false);
  });

  it("does not salvage document writes via the write-shaped path", () => {
    const prepared = prepareJsonDocumentWrite(
      '{"path":"out.json","content":"body { font-family: "Inter"; }"}'
    );
    // Document plane uses expectRoot container — leave invalid JSON as-is.
    expect(prepared.repaired).toBe(false);
  });
});
