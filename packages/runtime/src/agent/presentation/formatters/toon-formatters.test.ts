import { describe, expect, it } from "vitest";

import { formatToon, formatToonTable, padToonRows, parseToonTables } from "./toon-formatters.js";

describe("formatToonTable", () => {
  it("renders uniform object arrays as a tabular block", () => {
    const out = formatToonTable([
      { title: "First", url: "https://a.example", snippet: "intro" },
      { title: "Second", url: "https://b.example", snippet: "details" }
    ]);
    expect(out).toBe(
      '[2]{title,url,snippet}:\n  First,"https://a.example",intro\n  Second,"https://b.example",details'
    );
  });

  it("quotes cells containing the delimiter, quotes, or newlines", () => {
    const out = formatToonTable([{ title: "Hello, world", note: 'has "quotes"\nand a break' }]);
    expect(out).toContain('"Hello, world"');
    expect(out).toContain('"has \\"quotes\\"\\nand a break"');
  });

  it("declares a non-comma delimiter in the header", () => {
    expect(formatToonTable([{ a: 1, b: 2 }], "|")).toBe("[1|]{a|b}:\n  1|2");
    expect(formatToonTable([{ a: 1, b: 2 }], "\t")).toBe("[1\t]{a\tb}:\n  1\t2");
  });

  it("returns null for non-uniform arrays", () => {
    expect(formatToonTable([{ a: 1 }, { b: 2 }])).toBeNull();
    expect(formatToonTable([{ a: 1 }, "plain string" as unknown as object])).toBeNull();
  });

  it("returns null when values are nested objects", () => {
    expect(formatToonTable([{ a: { nested: true } }])).toBeNull();
  });
});

describe("formatToon", () => {
  it("uses tabular form for uniform object arrays", () => {
    const out = formatToon([
      { name: "x", size: 1 },
      { name: "y", size: 2 }
    ]);
    expect(out).toBe("[2]{name,size}:\n  x,1\n  y,2");
  });

  it("uses the inline form for primitive arrays", () => {
    expect(formatToon(["a", "b", "c"])).toBe("[3]: a,b,c");
    expect(formatToon({ tags: ["x", "y"] }, "|")).toBe("tags[2|]: x|y");
  });

  it("formats empty containers", () => {
    expect(formatToon([])).toBe("[0]:");
    expect(formatToon({})).toBe("");
    expect(formatToon({ list: [], inner: {} })).toBe("list[0]:\ninner:");
    expect(formatToon(null)).toBe("null");
  });

  it("encodes objects as indented key: value lines", () => {
    expect(
      formatToon({ success: true, path: "a.ts", meta: { lines: 3, note: "line1\nline2" } })
    ).toBe('success: true\npath: a.ts\nmeta:\n  lines: 3\n  note: "line1\\nline2"');
  });

  it("uses the list form for non-uniform arrays instead of gluing objects together", () => {
    expect(formatToon({ items: [{ a: 1 }, { b: 2, c: [1, 2] }, "x", [3, 4]] })).toBe(
      ["items[4]:", "  - a: 1", "  - b: 2", "    c[2]: 1,2", "  - x", "  - [2]: 3,4"].join("\n")
    );
  });

  it("quotes strings a decoder would misread", () => {
    expect(
      formatToon({ v: ["true", "42", "05", "", " pad", "-x", "a:b", "[x]", "plain text"] })
    ).toBe('v[9]: "true","42","05",""," pad","-x","a:b","[x]",plain text');
    expect(formatToon({ "my key": 1, "a.b_c": 2 })).toBe('"my key": 1\na.b_c: 2');
  });

  it("writes canonical numbers and JSON semantics for odd values", () => {
    expect(formatToon({ big: 1e21, small: 1e-7, neg: -0, nan: Number.NaN, gone: undefined })).toBe(
      "big: 1000000000000000000000\nsmall: 0.0000001\nneg: 0\nnan: null"
    );
  });
});

describe("padToonRows", () => {
  it("gives every row the union of keys so optional fields stay tabular", () => {
    const rows = padToonRows([
      { title: "I1", url: "https://i.example/1", thumbnailUrl: "https://i.example/1t.jpg" },
      { title: "I2", url: "https://i.example/2" }
    ]);
    expect(rows[1]).toEqual({ title: "I2", url: "https://i.example/2", thumbnailUrl: "" });
    expect(formatToonTable(rows)).not.toBeNull();
  });
});

describe("parseToonTables", () => {
  const rows = [
    { title: "Hello, comma world", url: "https://a.example/x,y", snippet: 'say "hi"\nthere' },
    { title: "true", url: "https://b.example/y", snippet: "" }
  ];

  it.each([",", "\t", "|"])("round-trips encoder tables with delimiter %j", (delim) => {
    const tables = parseToonTables(formatToon(rows, delim));
    expect(tables).toHaveLength(1);
    expect(tables[0]?.fields).toEqual(["title", "url", "snippet"]);
    expect(tables[0]?.rows).toEqual(rows);
  });

  it("finds keyed and multiple tables inside surrounding text", () => {
    const text = [
      '=== Results for query 1: "a" ===',
      formatToon({ results: [{ url: "https://a.example" }] }),
      "",
      '=== Results for query 2: "b" ===',
      formatToon([{ url: "https://b.example" }])
    ].join("\n");
    const tables = parseToonTables(text);
    expect(tables.map((t) => t.key)).toEqual(["results", null]);
    expect(tables.flatMap((t) => t.rows.map((r) => r.url))).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });

  it("stops a table at its declared row count and at dedent", () => {
    const tables = parseToonTables("[1]{a}:\n  x\n  y\nnext: 1");
    expect(tables[0]?.rows).toEqual([{ a: "x" }]);
  });
});
