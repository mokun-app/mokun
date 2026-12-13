import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  kitUseFindings,
  loadDesignKit,
  measureKitUse,
  readDeckPageFacts
} from "./design-page-kit-use.js";

const COMPASS =
  '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor"/><path d="M9 15l2-6 4 0z"/>';
const ANCHOR = '<path d="M12 3v14M6 13c0 4 3 6 6 6s6-2 6-6"/>';

function kit() {
  const dir = makeTempDirSync("design-kit-use-");
  mkdirSync(path.join(dir, "assets", "icons"), { recursive: true });
  const icons = [
    ["compass", COMPASS],
    ["anchor", ANCHOR]
  ] as const;
  for (const [name, body] of icons) {
    writeFileSync(
      path.join(dir, "assets", "icons", `${name}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`
    );
  }
  writeFileSync(
    path.join(dir, "icons.json"),
    JSON.stringify(icons.map(([name]) => ({ name, file: `assets/icons/${name}.svg`, aliases: [] })))
  );
  return loadDesignKit(dir)!;
}

const deck = (body: string): string =>
  `<html><body><section data-slide><h1>Plan</h1>${body}</section></body></html>`;

const SPRITE = `<svg style="display:none" aria-hidden="true">
  <symbol id="i-compass" viewBox="0 0 24 24">${COMPASS}</symbol>
  <symbol id="i-own" viewBox="0 0 24 24"><path d="M1 1h5v5z"/></symbol>
</svg>`;

const use = (html: string) => measureKitUse(readDeckPageFacts(html)!, kit());

describe("a <use> of a symbol on the page", () => {
  it("counts as the system's icon when the symbol has the geometry of an icon file", () => {
    const html = deck(
      `${SPRITE}<svg width="32" height="32"><use href="#i-compass"/></svg>` +
        `<svg width="32" height="32" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#i-compass"/></svg>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 2, ownIcons: 0 });
  });

  it("counts as an own icon when the symbol is a foreign drawing, sized by the symbol's viewBox", () => {
    const html = deck(
      `${SPRITE}<svg width="32" height="32"><use href="#i-own"/></svg><svg><use href="#i-own"/></svg>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 0, ownIcons: 2 });
  });

  it("is resolved through any element of the page and through a use of a use", () => {
    const html = deck(
      `<svg width="0" height="0"><defs><g id="g-anchor">${ANCHOR}</g><g id="again"><use href="#g-anchor"/></g></defs></svg>` +
        `<svg width="24" height="24"><use href="#again"/></svg>` +
        `<svg width="24" height="24" viewBox="0 0 24 24"><path id="solo" d="M0 0h3v3z"/></svg>` +
        `<svg width="24" height="24"><use href="#solo"/></svg>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 1 });
    // The path drawn directly and the one used from it are two foreign icons.
    expect(use(html).ownIcons).toBe(2);
  });

  it("draws nothing for a sprite, a reference to nowhere or a loop", () => {
    const html = deck(
      `${SPRITE}<svg width="24" height="24"><use href="#missing"/></svg>` +
        `<svg width="24" height="24"><use href="icons.svg#i-compass"/></svg>` +
        `<svg width="24" height="24"><g id="loop"><use href="#loop"/></g></svg>`
    );
    expect(use(html)).toEqual({
      componentsUsed: 0,
      unbuilt: [],
      onKitLayout: [],
      systemIcons: 0,
      ownIcons: 0
    });
  });

  it("keeps the direct inline drawing and the img rules as they were", () => {
    const html = deck(
      `<svg width="24" height="24" viewBox="0 0 24 24">${ANCHOR}</svg>` +
        `<img src="design-system/assets/icons/compass.svg" width="24" height="24">`
    );
    expect(use(html)).toMatchObject({ systemIcons: 2, ownIcons: 0 });
  });
});

describe("an icon shown through a CSS mask", () => {
  const COMPASS_FILE = "design-system/assets/icons/compass.svg";
  const ANCHOR_FILE = "design-system/assets/icons/anchor.svg";
  const masked = (file: string): string =>
    `-webkit-mask:url(${file}) center/contain no-repeat;mask:url(${file}) center/contain no-repeat`;
  const sized = "display:inline-block;width:48px;height:48px;background:var(--accent)";

  it("counts a system icon named in a style attribute once, whatever the prefix and shorthand", () => {
    const html = deck(
      `<span style="${sized};${masked(COMPASS_FILE)}"></span>` +
        `<span style="${sized};mask-image:url('${ANCHOR_FILE}')"></span>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 2, ownIcons: 0 });
  });

  it("reads a rule of a page style block, selector lists and @media included", () => {
    const html = `<html><head><style>
        /* the system's glyphs */
        .glyph { ${sized}; mask: url("${COMPASS_FILE}") center / contain no-repeat; }
        .row > .tag, #last { ${sized}; -webkit-mask-image: url(${ANCHOR_FILE}); }
        @media print { .print-only { ${sized}; mask-image: url(${COMPASS_FILE}) } }
        @font-face { font-family: X; src: url(x.woff2) }
      </style></head><body><section data-slide>
        <i class="glyph"></i>
        <div class="row"><i class="tag"></i></div>
        <b id="last"></b><b class="print-only"></b>
      </section></body></html>`;
    expect(use(html)).toMatchObject({ systemIcons: 4, ownIcons: 0 });
  });

  it("counts a masked svg that is not the system's as an own icon when it is icon-sized, like an img", () => {
    const own = (file: string): string => `<span style="${sized};${masked(file)}"></span>`;
    const html = deck(
      own("assets/star.svg") +
        own("https://example.invalid/a.svg") +
        own("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=") +
        // a file of the system's folder that is no icon (a logo), a raster mask and a size the rule does not declare
        own("design-system/assets/logo.svg") +
        own("assets/photo.png") +
        `<span style="background:red;${masked("assets/big.svg")}"></span>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 0, ownIcons: 3 });
  });

  it("takes the size a rule declares and lets the element's own style win", () => {
    const html =
      `<html><head><style>.big { width: 900px; height: 900px; mask: url(a.svg) } .glyph { width: 32px; height: 32px; mask: url(b.svg) }</style></head>` +
      `<body><section data-slide><i class="big" style="width:40px;height:40px"></i><i class="glyph" style="width:700px"></i></section></body></html>`;
    expect(use(html)).toMatchObject({ ownIcons: 1 });
  });

  it("follows the last mask declaration, and ignores gradients and none", () => {
    const html = deck(
      `<span style="${sized};mask:url(${COMPASS_FILE});mask:none"></span>` +
        `<span style="${sized};mask-image:linear-gradient(#000, transparent)"></span>` +
        `<span style="${sized};mask:none;mask-image:url(${ANCHOR_FILE})"></span>`
    );
    expect(use(html)).toMatchObject({ systemIcons: 1, ownIcons: 0 });
  });

  it("makes a deck of own masked icons a finding, like own img icons", () => {
    const own = (name: string): string =>
      `<span style="${sized};${masked(`assets/${name}.svg`)}"></span>`;
    const kitFound = kit();
    const facts = readDeckPageFacts(deck(own("a") + own("b") + own("c")))!;
    expect(kitUseFindings(measureKitUse(facts, kitFound), kitFound)).toEqual([
      expect.stringContaining("3 icons on the page are not from the system's icon set")
    ]);
  });
});

describe("a slide that carries a component's mark", () => {
  const place = (left: number, top: number, width: number, height: number): string =>
    `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
  const BOXES = [
    [120, 90, 1200, 140],
    [120, 300, 800, 520],
    [1000, 300, 800, 520],
    [120, 960, 600, 60]
  ] as const;
  /** A snippet as the importer writes it: the mark on the slide and on each top-level element. */
  const snippet = (id: string, texts: string[]): string =>
    `<section data-slide data-component="${id}" style="width:100%;height:100%">` +
    `<div data-component="${id}" style="position:absolute;left:0px;top:0px;width:100%;height:100%;background:var(--bg)"></div>` +
    BOXES.map(
      ([l, t, w, h], i) =>
        `<div data-component="${id}" style="${place(l, t, w, h)}"><p>${texts[i] ?? ""}</p></div>`
    ).join("") +
    "</section>";

  function componentKit(marked = true) {
    const dir = makeTempDirSync("design-kit-components-");
    mkdirSync(path.join(dir, "components"), { recursive: true });
    const ids = ["01-intro", "02-split"];
    for (const id of ids) {
      writeFileSync(
        path.join(dir, "components", `${id}.html`),
        marked
          ? snippet(id, ["Title", "Left", "Right", "Footer"])
          : snippet(id, []).replaceAll(` data-component="${id}"`, "")
      );
    }
    writeFileSync(
      path.join(dir, "components.json"),
      JSON.stringify(
        ids.map((id) => ({
          id,
          title: id,
          layout: "Content",
          html: `components/${id}.html`,
          contains: {},
          notes: []
        }))
      )
    );
    return loadDesignKit(dir)!;
  }

  const page = (...slides: string[]): string => `<div data-deck>${slides.join("")}</div>`;
  const measure = (html: string, marked = true) => {
    const kit = componentKit(marked);
    const use = measureKitUse(readDeckPageFacts(html)!, kit);
    return { use, findings: kitUseFindings(use, kit) };
  };

  it("counts when the snippet was copied and only its text replaced", () => {
    const copied = snippet("01-intro", ["Q3 plan", "Revenue", "Costs", "Draft"]);
    const { use, findings } = measure(page(copied));
    expect(use).toMatchObject({ componentsUsed: 1, unbuilt: [] });
    expect(findings).toEqual([]);
  });

  it("is reported when it carries the mark but the elements were written by hand elsewhere", () => {
    const handWritten =
      `<section data-slide data-component="01-intro">` +
      `<h1 data-component="01-intro" style="${place(80, 40, 1700, 100)}">Plan</h1>` +
      `<div data-component="01-intro" style="${place(80, 200, 1700, 700)}">Body</div>` +
      `<p data-component="01-intro" style="${place(80, 940, 400, 40)}">Footer</p></section>`;
    const copied = snippet("02-split", ["a", "b", "c", "d"]);
    const { use, findings } = measure(page(copied, handWritten, handWritten));
    expect(use).toMatchObject({ componentsUsed: 1, unbuilt: [2, 3] });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toContain("data-component");
    expect(findings[0]).toContain(": 2, 3;");
  });

  it("does not call a deck clean when every slide only declares its component", () => {
    const handWritten = `<section data-slide data-component="02-split"><h1 data-component="02-split" style="${place(10, 10, 300, 50)}">x</h1></section>`;
    const { use, findings } = measure(page(handWritten));
    expect(use).toMatchObject({ componentsUsed: 0, unbuilt: [1] });
    expect(findings).toHaveLength(1);
    expect(findings[0]).not.toContain("none carries");
  });

  it("still counts when the page deleted one or two elements of the snippet", () => {
    const full = snippet("01-intro", ["a", "b", "c", "d"]);
    const withoutFooter = full.replace(/<div[^>]*left:120px;top:960px[^>]*>.*?<\/div>/, "");
    const withoutTwo = withoutFooter.replace(/<div[^>]*left:1000px;top:300px[^>]*>.*?<\/div>/, "");
    expect(withoutTwo).not.toBe(withoutFooter);
    expect(withoutFooter).not.toBe(full);
    expect(measure(page(withoutFooter, withoutTwo)).use).toMatchObject({
      componentsUsed: 2,
      unbuilt: []
    });
  });

  it("keeps a tolerance for a nudged box but not for another layout's place", () => {
    const nudged = snippet("01-intro", []).replace("left:120px;top:90px", "left:126px;top:84px");
    expect(measure(page(nudged)).use.componentsUsed).toBe(1);
    // Marked 01-intro, but every box sits 500px lower than the snippet puts it.
    const moved = snippet("01-intro", []).replaceAll(
      /top:(\d+)px/g,
      (_, top) => `top:${Number(top) + 500}px`
    );
    expect(measure(page(moved)).use).toMatchObject({ componentsUsed: 0, unbuilt: [1] });
  });

  it("takes the claim of a snippet it cannot compare, and of a mark no component has", () => {
    const stranger = `<section data-slide data-component="99-unknown"><div data-component="99-unknown" style="${place(1, 1, 5, 5)}"></div></section>`;
    expect(measure(page(stranger)).use).toMatchObject({ componentsUsed: 0, unbuilt: [] });
  });

  it("leaves an older import without marks as it was", () => {
    const html = page(
      `<section data-slide data-component="01-intro"><div style="${place(5, 5, 10, 10)}"></div></section>`
    );
    const { use, findings } = measure(html, false);
    expect(use).toMatchObject({ componentsUsed: 1, unbuilt: [] });
    expect(findings).toEqual([]);
  });
});

describe("a slide on a layout a component is built on, without taking it", () => {
  const BODY =
    '<div data-component="ID" style="position:absolute;left:120px;top:300px;width:800px;height:520px"><p>x</p></div>';
  const component = (id: string, marked: boolean): string =>
    `<section data-slide${marked ? ` data-component="${id}"` : ""}>${BODY.replace(
      marked ? "ID" : ' data-component="ID"',
      marked ? id : ""
    )}</section>`;
  const TABLE_LAYOUT = "B   060 : table";
  const TIMELINE_LAYOUT = "B   060 : timetable";

  function layoutKit(marked = true, extra: Array<[string, string]> = []) {
    const dir = makeTempDirSync("design-kit-layouts-");
    mkdirSync(path.join(dir, "components"), { recursive: true });
    const entries: Array<[string, string]> = [
      ["093-table", TABLE_LAYOUT],
      ["095-timeline", TIMELINE_LAYOUT],
      ["096-timeline-alt", TIMELINE_LAYOUT],
      ["097-timeline-wide", TIMELINE_LAYOUT],
      ["098-unplaced", ""],
      ...extra
    ];
    for (const [id] of entries) {
      writeFileSync(path.join(dir, "components", `${id}.html`), component(id, marked));
    }
    writeFileSync(
      path.join(dir, "components.json"),
      JSON.stringify(
        entries.map(([id, layout]) => ({
          id,
          title: id,
          layout,
          html: `components/${id}.html`,
          contains: {},
          notes: []
        }))
      )
    );
    return loadDesignKit(dir)!;
  }

  const slide = (layout?: string, inner = ""): string =>
    `<section data-slide${layout === undefined ? "" : ` data-layout="${layout}"`}>${inner}<h1>Plan</h1></section>`;
  const run = (slides: string[], kit = layoutKit()) => {
    const measured = measureKitUse(readDeckPageFacts(`<div>${slides.join("")}</div>`)!, kit);
    return { measured, findings: kitUseFindings(measured, kit) };
  };

  it("names the components built on the layout, compared exactly", () => {
    const { measured, findings } = run([
      slide(TABLE_LAYOUT),
      slide("B 060 : table"),
      slide(TIMELINE_LAYOUT),
      slide(TABLE_LAYOUT)
    ]);
    expect(measured.onKitLayout).toEqual([
      { slide: 1, components: ["093-table"] },
      { slide: 3, components: ["095-timeline", "096-timeline-alt"] },
      { slide: 4, components: ["093-table"] }
    ]);
    const layoutFinding = findings.find((finding) => finding.includes("take no component"));
    expect(layoutFinding).toContain(
      "slides 1 and 4 → 093-table; slide 3 → 095-timeline, 096-timeline-alt"
    );
    expect(layoutFinding).toContain("data-component");
  });

  it("decodes entities in the declared layout like the browser", () => {
    const kit = layoutKit(true, [["099-qa", "Q&A"]]);
    expect(run([slide("Q&amp;A")], kit).measured.onKitLayout).toEqual([
      { slide: 1, components: ["099-qa"] }
    ]);
  });

  it("leaves slides on a layout without components, without a layout, or on a component layout-less entry", () => {
    const { measured, findings } = run([slide("C   001 : title"), slide(), slide("")]);
    expect(measured.onKitLayout).toEqual([]);
    expect(findings.some((finding) => finding.includes("take no component"))).toBe(false);
  });

  it("does not name a component for a slide built from one, or one that declares one", () => {
    const built = component("093-table", true).replace(
      "<section data-slide",
      `<section data-layout="${TABLE_LAYOUT}" data-slide`
    );
    const declared = `<section data-slide data-layout="${TIMELINE_LAYOUT}" data-component="095-timeline"><h1>x</h1></section>`;
    const { measured } = run([built, declared]);
    expect(measured.componentsUsed).toBe(1);
    expect(measured.unbuilt).toEqual([2]);
    expect(measured.onKitLayout).toEqual([]);
  });

  it("stays silent for an older kit whose snippets carry no marks", () => {
    const { measured, findings } = run([slide(TABLE_LAYOUT)], layoutKit(false));
    expect(measured.onKitLayout).toEqual([]);
    expect(findings).toEqual([]);
  });

  it("lists a few slides and counts the rest", () => {
    const { findings } = run(Array.from({ length: 12 }, () => slide(TABLE_LAYOUT)));
    const text = findings.find((finding) => finding.includes("take no component"))!;
    expect(text).toContain("slides 1, 2, 3, 4, 5, 6, 7 and 8 → 093-table");
    expect(text).toContain("; 4 more slides;");
    expect(text).not.toMatch(/\b9\b/);
  });
});
