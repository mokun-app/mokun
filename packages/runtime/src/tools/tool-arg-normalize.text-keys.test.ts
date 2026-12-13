import { describe, expect, it } from "vitest";

describe("strings keep the text the model typed unless a number prints back the same", () => {
  it("converts a numeric string only when it prints back exactly", async () => {
    const { exactScalarFromText } = await import("./tool-arg-normalize.js");
    expect(exactScalarFromText("3")).toBe(3);
    expect(exactScalarFromText("3.5")).toBe(3.5);
    expect(exactScalarFromText("-12")).toBe(-12);
    expect(exactScalarFromText("true")).toBe(true);
    expect(exactScalarFromText("null")).toBeNull();
    for (const text of ["2.0", "1.70", "007", "12,5", "1e3", "4.2.1", "-0", "Aurora"]) {
      expect(exactScalarFromText(text), text).toBeUndefined();
    }
  });

  it("applies to XML parameters", async () => {
    const { normalizeXmlParameterRecord } = await import("./tool-arg-normalize.js");
    expect(normalizeXmlParameterRecord({ rows: '[["NebulaUI","2.0"]]' })).toEqual({
      rows: [["NebulaUI", "2.0"]]
    });
  });
});

describe("free-text keys never repair bracketed prose into lists", () => {
  // Live eval 2026-10-06: "[Datum]" became ["Datum"] and the paragraph was dropped.
  it("protects top-level text keys on the in-band XML path too", async () => {
    const { normalizeXmlParameterRecord } = await import("./tool-arg-normalize.js");
    expect(normalizeXmlParameterRecord({ text: "[Datum]", title: "2024", count: "3" })).toEqual({
      text: "[Datum]",
      title: "2024",
      count: 3
    });
  });
});

describe("lenient JSON repair needs JSON syntax, whatever the key", () => {
  it("keeps bracketed prose as text under any key, repairs broken JSON", async () => {
    const { coerceLooseJsonValue } = await import("./tool-arg-normalize.js");
    for (const prose of [
      "[Datum]",
      "[^45]",
      "[sic]",
      "[Ort, Datum]",
      "{Platzhalter}",
      "[Hinweis: siehe oben]"
    ]) {
      expect(coerceLooseJsonValue({ anything: prose, deep: [{ label: prose }] }), prose).toEqual({
        anything: prose,
        deep: [{ label: prose }]
      });
    }
    expect(coerceLooseJsonValue('["a.ts", "b.ts",]')).toEqual(["a.ts", "b.ts"]);
    expect(coerceLooseJsonValue("[{'type': 'paragraph'}]")).toEqual([{ type: "paragraph" }]);
    expect(coerceLooseJsonValue("[{type: paragraph}]")).toEqual([{ type: "paragraph" }]);
    expect(coerceLooseJsonValue("[1, 2]")).toEqual([1, 2]);
  });
});
