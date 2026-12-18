import { describe, expect, it } from "vitest";

import { inferDocumentBlockType } from "./document-block-fields.js";
import { parseBlock, parseBlocks } from "./document-block-parse.js";

/** The dummy object a local model fills onto every footnote. */
const SESSION_FOOTNOTE_FILL = {
  footnote: "Wikipedia-Artikel „Preacher's Daughter\"",
  figureList: true,
  bibliography: true,
  index: true,
  code: { language: "markdown", text: "" },
  table: {
    columns: ["Spalte 1", "Spalte 2"],
    rows: [["Zelle 1", "Zelle 2"]],
    zebra: true,
    theme: { headerFill: "#f0f0f0" }
  }
};

describe("document block exclusivity", () => {
  it("infers footnote+schema-fill as a paragraph, not figureList/table", () => {
    expect(inferDocumentBlockType(SESSION_FOOTNOTE_FILL)).toBe("paragraph");
    const parsed = parseBlock(SESSION_FOOTNOTE_FILL, undefined, 1);
    expect(parsed.block).toEqual({ footnote: "Wikipedia-Artikel „Preacher's Daughter\"" });
    expect(parsed.block?.figureList).toBeUndefined();
    expect(parsed.block?.table).toBeUndefined();
    expect(parsed.ignored[0]?.keys).toEqual(
      expect.arrayContaining(["figureList", "bibliography", "index", "table", "code"])
    );
  });

  it("stitches a footnote-only sibling onto the previous paragraph", () => {
    const parsed = parseBlocks(
      [
        { paragraph: "nimmt das Debütalbum „Preacher's Daughter\"" },
        SESSION_FOOTNOTE_FILL,
        { paragraph: "Der Künstlerin, die unter dem Pseudonym Ethel Cain auftritt." }
      ],
      undefined
    );
    expect(parsed.blocks).toHaveLength(2);
    expect(parsed.blocks[0]?.paragraph).toContain("Preacher's Daughter");
    expect(parsed.blocks[0]?.footnote).toContain("Wikipedia");
    expect(parsed.blocks.some((block) => block.figureList)).toBe(false);
    expect(parsed.ignored.length).toBeGreaterThan(0);
  });

  it("keeps an explicit figureList block as figureList", () => {
    const parsed = parseBlock({ type: "figureList", figureList: true }, undefined, 0);
    expect(parsed.block).toEqual({ figureList: true });
    expect(parsed.ignored).toEqual([]);
  });

  it("honors typed heading text without treating body aliases as headings", () => {
    expect(inferDocumentBlockType({ text: "Plain body" })).toBe("paragraph");
    const heading = parseBlock({ type: "heading", text: "Einleitung", level: 1 }, undefined, 0);
    expect(heading.block).toEqual({ heading: "Einleitung", level: 1 });
  });

  it("preserves inline footnotes and localized TOC titles", () => {
    const paragraph = parseBlock(
      {
        type: "paragraph",
        runs: [{ text: "Eine Aussage", footnote: "Quelle A" }, { text: " folgt." }]
      },
      undefined,
      0
    );
    expect(paragraph.block?.runs).toEqual([
      { text: "Eine Aussage", footnote: "Quelle A" },
      { text: " folgt." }
    ]);

    const toc = parseBlock(
      { type: "toc", toc: { depth: 2, title: "Inhaltsverzeichnis" } },
      undefined,
      1
    );
    expect(toc.block?.toc).toEqual({ depth: 2, title: "Inhaltsverzeichnis" });
  });

  it("drops empty heading:true with no title", () => {
    const parsed = parseBlock({ heading: true }, undefined, 2);
    expect(parsed.block).toBeNull();
    expect(parsed.dropped[0]?.reason).toBe(
      "no block type or content (sent heading) — start each block with type"
    );
  });

  it("names what a text-less heading sent instead of its text (grammar key-order incident)", () => {
    const parsed = parseBlock(
      { type: "heading", level: 1, id: "kapitel-1", table: { columns: ["Text"], rows: [] } },
      undefined,
      15
    );
    expect(parsed.block).toBeNull();
    expect(parsed.dropped).toEqual([
      {
        index: 15,
        kind: "block",
        reason:
          'heading without text (sent level, id, table) — send {type:"heading", text:"…", level:1}'
      }
    ]);
  });

  it("strips hand-written [n] numbers from footnotes — Word numbers them", () => {
    const parsed = parseBlock(
      {
        type: "paragraph",
        text: "Satz.",
        footnote: "[8] Harding, The Bubble.",
        runs: [{ text: "Satz", footnote: "[2] Riant, 2024." }]
      },
      undefined,
      0
    );
    expect(parsed.block?.footnote).toBe("Harding, The Bubble.");
    expect(parsed.block?.runs?.[0]?.footnote).toBe("Riant, 2024.");
  });

  it("does not report a typed block's own text as an ignored paragraph", () => {
    expect(
      parseBlock({ type: "heading", text: "Einleitung", level: 1 }, undefined, 0).ignored
    ).toEqual([]);
    expect(parseBlock({ type: "quote", text: "Zitat" }, undefined, 1).ignored).toEqual([]);
    expect(
      parseBlock({ type: "heading", text: "Kapitel", paragraph: "Fließtext" }, undefined, 2).ignored
    ).toEqual([{ index: 2, keys: ["paragraph"], reason: "block type is heading" }]);
  });

  it("keeps a blank or empty paragraph as a spacer line instead of dropping it", () => {
    for (const text of [" ", ""]) {
      const parsed = parseBlock({ type: "paragraph", text, alignment: "center" }, undefined, 4);
      expect(parsed.dropped, JSON.stringify(text)).toEqual([]);
      expect(parsed.block?.paragraph).toBe(" ");
    }
    expect(
      parseBlock({ type: "paragraph", alignment: "center" }, undefined, 5).dropped
    ).toHaveLength(1);
  });

  it('reads {type:"footnote", text} as a note on the previous paragraph, not body text', async () => {
    const { parseBlocks } = await import("./document-block-parse.js");
    const parsed = parseBlocks(
      [
        { type: "paragraph", text: "Das Album erschien 2022." },
        { type: "footnote", text: "[1] Wikipedia, Preacher's Daughter." }
      ],
      undefined
    );
    expect(parsed.dropped).toEqual([]);
    expect(parsed.blocks).toEqual([
      { paragraph: "Das Album erschien 2022.", footnote: "Wikipedia, Preacher's Daughter." }
    ]);
  });
});

describe("document table cells (shared table normalizer)", () => {
  it("keeps the text the model typed and reports rows that carry no cells", () => {
    const parsed = parseBlocks(
      JSON.stringify([
        {
          type: "table",
          table: {
            columns: ["kit", "version"],
            rows: [["NebulaUI", "2.0"], ["CascadeKit", "1.70"], ["n", "3"], []]
          }
        }
      ]),
      undefined
    );
    expect(parsed.blocks[0]?.table?.rows).toEqual([
      ["NebulaUI", "2.0"],
      ["CascadeKit", "1.70"],
      ["n", 3]
    ]);
    expect(parsed.dropped).toEqual([
      { index: 3, kind: "row", reason: "row has no cells — expected 2: kit, version" }
    ]);
  });
});

describe("citation ref normalization", () => {
  it("turns the first middle dot into an anchor and survives whitespace runs", () => {
    const parsed = parseBlock({ type: "citation", ref: "  Sheet1 ·  B2 · x " }, undefined, 0);
    expect(JSON.stringify(parsed.block)).toContain("Sheet1#B2");
    const hostile = parseBlock(
      { type: "citation", ref: `a${"\t".repeat(100_000)}b` },
      undefined,
      0
    );
    expect(hostile).toBeDefined();
  });
});
