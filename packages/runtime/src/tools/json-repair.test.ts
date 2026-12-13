import { describe, expect, it } from "vitest";

import {
  isJsonOrJsonc,
  parseJsonLenient,
  prepareJsonDocumentWrite,
  repairJsonLikeToolString,
  repairJsonText
} from "./json-repair.js";

describe("json-repair plane", () => {
  it("passes through valid JSON without marking repaired", () => {
    const result = parseJsonLenient('{"path":"a.ts"}');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.repaired).toBe(false);
    expect(result.value).toEqual({ path: "a.ts" });
  });

  it("repairs trailing commas in tool-call arguments", () => {
    const repaired = repairJsonText('{"path": "src/index.ts",}');
    expect(repaired).not.toBeNull();
    expect(JSON.parse(repaired!).path).toBe("src/index.ts");
  });

  it("repairs unquoted keys and truncation", () => {
    const result = parseJsonLenient('{name: "Ada", ok: true');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.repaired).toBe(true);
    expect(result.value).toEqual({ name: "Ada", ok: true });
  });

  it("extracts JSON from surrounding prose", () => {
    const result = parseJsonLenient('Sure — here you go: {"x":1} thanks!');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ x: 1 });
    expect(result.notes).toContain("extract_json_candidate");
  });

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

  it("repairs comments and single quotes via jsonrepair", () => {
    const repaired = repairJsonText("{'a': /*c*/ 1,}");
    expect(repaired).not.toBeNull();
    expect(JSON.parse(repaired!)).toEqual({ a: 1 });
  });

  it("repairs no schema key by name", () => {
    const quirk = repairJsonLikeToolString('[{"layout: section", "title":"T"}]');
    expect(quirk).not.toContain('"layout":"section"');
    const rows = '{"rows":[["a","1"]]}, {"zebra":true}';
    expect(repairJsonLikeToolString(`[${rows}]`)).toBe(`[${rows}]`);
  });

  it("returns null for irreparable input", () => {
    // jsonrepair would wrap bare prose as a JSON string — tool-call path rejects that.
    expect(repairJsonText("definitely not json at all")).toBeNull();
    expect(repairJsonText("[1,2,3]")).toBeNull(); // array root rejected for tool args
  });

  it("salvages write-shaped args when content has unescaped quotes", () => {
    const raw =
      '{"path":"css/style.css","content":"body { font-family: "Inter", sans-serif; color: red; }"}';
    const result = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "object" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.notes).toContain("write_shaped_salvage");
    expect(result.value).toEqual({
      path: "css/style.css",
      content: 'body { font-family: "Inter", sans-serif; color: red; }'
    });
  });

  it("salvages truncated write-shaped CSS with interior quotes", () => {
    const raw = '{"path":"css/style.css","content":"body { font-family: "Inter", sans-serif;';
    const result = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "object" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.value as { content: string }).content).toContain("Inter");
    expect((result.value as { path: string }).path).toBe("css/style.css");
  });

  it("does not salvage document writes via the write-shaped path", () => {
    const prepared = prepareJsonDocumentWrite(
      '{"path":"out.json","content":"body { font-family: "Inter"; }"}'
    );
    // Document plane uses expectRoot container — leave invalid JSON as-is.
    expect(prepared.repaired).toBe(false);
  });
});

describe("json-repair invalid escapes", () => {
  it("keeps an incomplete \\u escape as literal text instead of failing the whole container", () => {
    const raw = String.raw`[{"type":"paragraph","text":"Die These führt. \u207² Weiter im Text."},{"type":"paragraph","text":"Zweiter Absatz"}]`;
    const result = parseJsonLenient(raw, { expectRoot: "container" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual([
      { type: "paragraph", text: String.raw`Die These führt. \u207² Weiter im Text.` },
      { type: "paragraph", text: "Zweiter Absatz" }
    ]);
  });

  it("leaves valid escape pairs alone around an invalid one", () => {
    const raw = String.raw`{"path":"C:\\temp\\u12","note":"tab\there \q end","quote":"\u00e4"}`;
    const result = parseJsonLenient(raw, { expectRoot: "object" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      path: String.raw`C:\temp\u12`,
      note: String.raw`tab	here \q end`,
      quote: "ä"
    });
  });
});

describe("parseJsonLenient stray closing bracket", () => {
  it("drops a closer that closes nothing open at that point", () => {
    const text =
      '[{"type":"table","rows":[["Inb. Transport","1"],["Inb. Transport","2"]]],"zebra":true}]';
    const result = parseJsonLenient(text, { extractFromProse: true, expectRoot: "container" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.notes).toContain("drop_stray_closer");
      expect(result.value).toEqual([
        {
          type: "table",
          rows: [
            ["Inb. Transport", "1"],
            ["Inb. Transport", "2"]
          ],
          zebra: true
        }
      ]);
    }
  });

  it("ignores brackets inside strings and gives up when the cut does not parse", () => {
    const result = parseJsonLenient('[{"a": "x]]", "b": [1}, {"c": 2 3}]', {
      extractFromProse: true,
      expectRoot: "container"
    });
    expect(result.ok && result.notes.includes("drop_stray_closer")).toBe(false);
  });
});
