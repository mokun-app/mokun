import { writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { parseEditSelector } from "./design-edit-selector.js";
import { applyDesignEdit } from "../../design/design-edits.js";
import { selectOneElement } from "./design-html-select.js";
import { parseHtmlTree } from "../../utils/html-tree.js";
import {
  readDeckSlideLayouts,
  readDeckSlideNotes,
  readPageDeckSlideNotes
} from "./design-deck-notes.js";

const DECK = `<!doctype html><html><head><title>Harbor Co. update</title>
<style data-deck-stage>[data-deck] [data-notes] { display: none !important; }</style></head>
<body>
<div data-deck data-slide-class="active">
  <section data-slide class="cover">
    <h1>Harbor   <em>Co.</em> &amp; Partners</h1>
    <p>Quarterly update</p>
    <aside data-notes>Welcome everyone.
      Thank the hosts.</aside>
  </section>
  <section data-slide>
    <aside data-notes><h2>Hidden heading</h2></aside>
    <div><h2>Revenue grew 12%</h2></div>
    <aside data-notes>
      <p>Lead with the chart.</p>
      <ul><li>Mention Q2 &quot;dip&quot;</li><li>Ask for questions</li></ul>
    </aside>
    <aside data-notes>Second note block</aside>
  </section>
  <section data-slide><p>No heading, no notes</p></section>
  <section><h1>Not a slide</h1></section>
  <script>const x = "<h1>script text</h1>";</script>
</div>
</body></html>`;

describe("deck slide notes", () => {
  it("lists the stage's slides in order with title and notes", () => {
    expect(readDeckSlideNotes(DECK)).toMatchObject([
      {
        index: 0,
        title: "Harbor Co. & Partners",
        notes: "Welcome everyone. Thank the hosts."
      },
      {
        index: 1,
        title: "Revenue grew 12%",
        notes: [
          "Hidden heading",
          "Lead with the chart.",
          'Mention Q2 "dip"',
          "Ask for questions",
          "Second note block"
        ].join("\n")
      },
      { index: 2, title: "", notes: "" }
    ]);
  });

  it("returns no slides for a page without a deck stage", () => {
    const page =
      "<body><section data-slide><h1>One</h1><aside data-notes>n</aside></section></body>";
    expect(readDeckSlideNotes(page)).toEqual([]);
    expect(readDeckSlideNotes("")).toEqual([]);
  });

  it("bounds long notes without splitting a character", () => {
    const long = "Wort ".repeat(2000);
    const deck = `<div data-deck><section data-slide><h1>${"T".repeat(500)}</h1><aside data-notes>${long}</aside></section></div>`;
    const [slide] = readDeckSlideNotes(deck);
    expect(slide!.notes.endsWith("…")).toBe(true);
    expect(slide!.notes.length).toBeLessThanOrEqual(4001);
    expect(slide!.title.length).toBeLessThanOrEqual(201);
  });

  it("reads a page file", async () => {
    const dir = await makeTempDir("mokun-deck-notes-");
    const file = path.join(dir, "deck.html");
    await writeFile(file, DECK);
    expect(readPageDeckSlideNotes(file).map((slide) => slide.index)).toEqual([0, 1, 2]);
  });
});

describe("deck slide layouts", () => {
  it("lists the layout each slide declares, as the browser reads it", () => {
    const page = `<div data-deck>
      <section data-slide data-layout="Title Slide"><h1>One</h1></section>
      <section data-slide data-layout="Agenda &amp; Notes"><h1>Two</h1></section>
      <section data-slide><h1>Three</h1></section>
      <section data-slide data-layout=""><h1>Four</h1></section>
      <section data-layout="Not a slide"></section>
    </div>`;
    expect(readDeckSlideLayouts(page)).toEqual([
      "Title Slide",
      "Agenda & Notes",
      undefined,
      undefined
    ]);
    expect(readDeckSlideLayouts("<section data-slide data-layout='A'></section>")).toEqual([]);
  });
});

describe("deck slide identity", () => {
  const deck = (first: string, second = "") => `<div data-deck data-slide-class="active">
    <section data-slide ${first}><h1>Plan</h1></section>
    <section data-slide data-slide-id="s-b"><h1>Budget</h1>${second}</section>
  </div>`;

  it("reports the id, empty without one", () => {
    const slides = readDeckSlideNotes(deck('data-slide-id="s-a"'));
    expect(slides.map((slide) => slide.id)).toEqual(["s-a", "s-b"]);
    expect(readDeckSlideNotes(deck("")).map((slide) => slide.id)).toEqual(["", "s-b"]);
  });

  it("keeps the hash through the stage's runtime state and a renamed id", () => {
    const [base] = readDeckSlideNotes(deck('class="cover"'));
    const [shown] = readDeckSlideNotes(deck('class="cover active" data-current'));
    const [renamed] = readDeckSlideNotes(deck('class="cover" data-slide-id="s-z"'));
    expect(base!.hash).toMatch(/^[0-9a-f]{12}$/);
    expect(shown!.hash).toBe(base!.hash);
    expect(renamed!.hash).toBe(base!.hash);
  });

  it("moves the hash when a slide's content changes, and only that slide's", () => {
    const before = readDeckSlideNotes(deck('class="cover"'));
    const after = readDeckSlideNotes(deck('class="cover"', "<p>New line</p>"));
    expect(after[0]!.hash).toBe(before[0]!.hash);
    expect(after[1]!.hash).not.toBe(before[1]!.hash);
  });
});

describe("deck slide selectors", () => {
  const MIXED = `<!doctype html><html><body>
<header><h1>Chrome</h1></header>
<main>
  <div class="wrap"><div id="stage" data-deck>
    <section data-slide id="intro"><h1>Intro</h1></section>
    <article data-slide><h1>Body</h1></article>
    <section data-slide class="x"><h1>Two</h1></section>
    <div data-slide id="intro"><h1>Duplicate id</h1></div>
    <section data-slide id="odd.id:1"><h1>Odd</h1></section>
    <section data-slide><h1>Last</h1></section>
  </div></div>
</main>
</body></html>`;

  const NESTED = `<body><div data-deck>
<section data-slide><h1>A</h1></section><section data-slide><h1>B</h1></section>
</div></body>`;

  for (const [name, html] of [
    ["mixed tags, ids and a nested stage", MIXED],
    ["a fragment without body wrapper", NESTED],
    [
      "a stage under a unique id",
      `<body><div id="s" data-deck><p data-slide>1</p><p data-slide>2</p></div></body>`
    ]
  ] as const) {
    it(`reports a selector that parses and selects exactly its slide: ${name}`, () => {
      const slides = readDeckSlideNotes(html);
      expect(slides.length).toBeGreaterThan(1);
      const root = parseHtmlTree(html);
      const picked = slides.map((slide) => {
        expect(parseEditSelector(slide.selector)).not.toBeNull();
        return selectOneElement(root, slide.selector);
      });
      expect(new Set(picked).size).toBe(slides.length);
      picked.forEach((el, index) =>
        expect(el?.attrs.has("data-slide"), `slide ${index}`).toBe(true)
      );
    });
  }

  it("prefers a unique id and never relies on a duplicated one", () => {
    const [intro, body, , dup] = readDeckSlideNotes(MIXED);
    expect(body!.selector).toBe("#stage > article");
    expect(intro!.selector).toBe("#stage > section:nth-of-type(1)");
    expect(dup!.selector).toBe("#stage > div");
    expect(readDeckSlideNotes(MIXED)[4]!.selector).toBe("#odd\\.id\\:1");
  });

  it("reorders slides through the selectors it reports", () => {
    const slides = readDeckSlideNotes(MIXED);
    const result = applyDesignEdit(MIXED, {
      kind: "reorder",
      selector: slides[3]!.selector,
      relativeTo: slides[1]!.selector,
      position: "before"
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(readDeckSlideNotes(result.html).map((slide) => slide.title)).toEqual([
      "Intro",
      "Duplicate id",
      "Body",
      "Two",
      "Odd",
      "Last"
    ]);
    for (const slide of readDeckSlideNotes(result.html)) {
      expect(slide.selector).not.toBe("");
    }
  });
});
