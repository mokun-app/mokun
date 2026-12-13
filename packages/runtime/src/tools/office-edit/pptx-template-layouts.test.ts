import path from "node:path";

import { describe, expect, it } from "vitest";

import { buildSampleTemplate } from "../../design/fixtures/office/build-template.js";
import { northwindTemplate } from "../../design/fixtures/office/northwind-template.js";
import { OoxmlPackage } from "./ooxml-package.js";
import {
  applyPptxTemplateMaster,
  emptyDeckFromTemplate,
  templateLayoutParts
} from "./pptx-template-master.js";

type Deck = InstanceType<typeof import("pptxgenjs").default>;

async function newDeck(): Promise<Deck> {
  const mod = (await import("pptxgenjs")) as unknown as { default?: new () => Deck };
  const Ctor = (mod.default ?? mod) as new () => Deck;
  return new Ctor();
}

const northwind = northwindTemplate;

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/** Three 16:9 slides: text, a picture, an external link and a link to the third slide, notes; a chart; a plain one. */
async function generatedDeck(): Promise<Buffer> {
  const deck = await newDeck();
  deck.layout = "LAYOUT_WIDE";
  const first = deck.addSlide();
  first.background = { color: "FFF4E0" };
  first.addText(
    [
      { text: "Quarter ", options: {} },
      { text: "web", options: { hyperlink: { url: "https://example.test/report" } } },
      { text: " end", options: { hyperlink: { slide: 3 } } }
    ],
    { x: 0.6, y: 0.5, w: 8, h: 1 }
  );
  first.addImage({ data: `image/png;base64,${PNG_B64}`, x: 9, y: 4, w: 3, h: 2 });
  first.addNotes("Open with the harbour numbers.");
  const second = deck.addSlide();
  second.background = { color: "E0F0FF" };
  second.addChart("bar", [{ name: "Shipments", labels: ["Nord", "Sued"], values: [4, 7] }], {
    x: 1,
    y: 1.5,
    w: 8,
    h: 4
  });
  const third = deck.addSlide();
  third.background = { color: "EEEEEE" };
  third.addText("Closing", { x: 0.6, y: 0.5, w: 8, h: 1 });
  return (await deck.write({ outputType: "nodebuffer" })) as Buffer;
}

const layoutNameOf = (pkg: OoxmlPackage, slide: number): string => {
  const rel = /Target="\.\.\/slideLayouts\/(slideLayout\d+\.xml)"/.exec(
    pkg.text(`ppt/slides/_rels/slide${slide}.xml.rels`)!
  )?.[1];
  const xml = pkg.text(`ppt/slideLayouts/${rel}`)!;
  return /<p:cSld name="([^"]*)"/.exec(xml)![1]!;
};

/** Every internal relationship names a part that exists, and every part has a content type. */
function expectConsistentPackage(pkg: OoxmlPackage): void {
  const types = pkg.text("[Content_Types].xml")!;
  for (const name of pkg.names().filter((n) => n.endsWith(".rels"))) {
    const owner = name === "_rels/.rels" ? "" : name.replace(/_rels\/([^/]+)\.rels$/, "$1");
    for (const m of pkg.text(name)!.matchAll(/<Relationship\b([^>]*)\/>/g)) {
      if (/TargetMode="External"/.test(m[1]!)) continue;
      const target = /Target="([^"]+)"/.exec(m[1]!)![1]!;
      const part = target.startsWith("/")
        ? target.slice(1)
        : path.posix.normalize(path.posix.join(owner ? path.posix.dirname(owner) : "", target));
      expect(pkg.has(part), `${name} -> ${part}`).toBe(true);
    }
  }
  for (const name of pkg.names()) {
    if (name === "[Content_Types].xml" || name.endsWith(".rels")) continue;
    const ext = path.posix.extname(name).slice(1);
    expect(
      types.includes(`PartName="/${name}"`) || new RegExp(`Extension="${ext}"`, "i").test(types),
      `content type of ${name}`
    ).toBe(true);
  }
}

describe("per-slide template layouts", () => {
  it("puts each slide on the template layout it names and the rest on the blank one", async () => {
    const { bytes, outcome } = await applyPptxTemplateMaster(await generatedDeck(), northwind(), {
      slides: [
        { layout: "Title Slide" },
        { layout: "Agenda & Notes" },
        { layout: "No such layout" }
      ]
    });
    const pkg = await OoxmlPackage.open(bytes);
    expect([1, 2, 3].map((n) => layoutNameOf(pkg, n))).toEqual([
      "Title Slide",
      "Agenda &amp; Notes",
      "Blank"
    ]);
    expect(outcome).toMatchObject({ slides: 3, layout: "slideLayout3.xml", unmatched: [3] });
    expectConsistentPackage(pkg);
  });

  it("keeps the old behaviour without options: every slide on the blank layout", async () => {
    const { bytes, outcome } = await applyPptxTemplateMaster(await generatedDeck(), northwind());
    const pkg = await OoxmlPackage.open(bytes);
    expect([1, 2, 3].map((n) => layoutNameOf(pkg, n))).toEqual(["Blank", "Blank", "Blank"]);
    expect(outcome.unmatched).toEqual([]);
  });

  it("removes a slide's own background so the master shows, unless the caller keeps it", async () => {
    const { bytes } = await applyPptxTemplateMaster(await generatedDeck(), northwind(), {
      slides: [{ layout: "Title Slide" }, { keepBackground: true }, {}]
    });
    const pkg = await OoxmlPackage.open(bytes);
    const slide = (n: number) => pkg.text(`ppt/slides/slide${n}.xml`)!;
    expect(slide(1)).not.toContain("<p:bg>");
    expect(slide(2)).toContain("<p:bg>");
    expect(slide(2)).toContain("E0F0FF");
    expect(slide(3)).not.toContain("<p:bg>");
  });

  it("matches layout names on the unescaped cSld name and the first of a repeated name", async () => {
    const pkg = await OoxmlPackage.open(northwind());
    const parts = templateLayoutParts(pkg);
    expect([...parts.keys()]).toEqual(["Title Slide", "Agenda & Notes", "Blank"]);
    const twin = await OoxmlPackage.open(
      buildSampleTemplate({
        masters: [
          {
            placeholders: [],
            layouts: [
              { name: "Twin", placeholders: [{ type: "title", name: "A" }] },
              { name: "Twin", placeholders: [] }
            ]
          }
        ]
      })
    );
    expect(templateLayoutParts(twin).get("Twin")).toBe("ppt/slideLayouts/slideLayout1.xml");
  });

  it("carries pictures, links (also to a later slide), charts with their workbook and notes", async () => {
    const { bytes } = await applyPptxTemplateMaster(await generatedDeck(), northwind(), {
      slides: [{ layout: "Title Slide" }, { layout: "Agenda & Notes" }, {}]
    });
    const pkg = await OoxmlPackage.open(bytes);
    expectConsistentPackage(pkg);
    const slideParts = pkg.names().filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slideParts.sort()).toEqual([1, 2, 3].map((n) => `ppt/slides/slide${n}.xml`));
    expect([...pkg.text("ppt/presentation.xml")!.matchAll(/<p:sldId /g)]).toHaveLength(3);
    const first = pkg.text("ppt/slides/_rels/slide1.xml.rels")!;
    expect(first).toMatch(/Target="https:\/\/example\.test\/report"[^>]*TargetMode="External"/);
    expect(first).toMatch(/Type="[^"]*\/slide" Target="slide3\.xml"/);
    expect(pkg.text("ppt/slides/slide3.xml")).toContain("Closing");
    expect(pkg.text("ppt/slides/slide1.xml")).toContain("hlinksldjump");
    const media = [...first.matchAll(/Target="\.\.\/media\/([^"]+)"/g)].map((m) => m[1]!);
    expect(media).toHaveLength(1);
    expect(pkg.has(`ppt/media/${media[0]}`)).toBe(true);
    const chart = pkg.names().find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
    expect(chart).toBeDefined();
    expect(pkg.names().some((n) => /^ppt\/embeddings\/.+\.xlsx$/.test(n))).toBe(true);
    expect(pkg.text("[Content_Types].xml")).toContain(`PartName="/${chart}"`);
    const notes = pkg
      .names()
      .filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n))
      .filter((n) => pkg.text(n)!.includes("harbour numbers"));
    expect(notes).toHaveLength(1);
    expect(pkg.names().some((n) => /^ppt\/notesMasters\/notesMaster\d+\.xml$/.test(n))).toBe(true);
  });

  it("does not collide with a master picture of the same file name", async () => {
    // The template's logo is ppt/media/logo.png; the deck's pictures are image files of their own.
    const { bytes } = await applyPptxTemplateMaster(await generatedDeck(), northwind());
    const pkg = await OoxmlPackage.open(bytes);
    expect(pkg.has("ppt/media/logo.png")).toBe(true);
    expect(pkg.names().filter((n) => n.startsWith("ppt/media/")).length).toBeGreaterThanOrEqual(2);
  });
});

describe("fitting a deck to another slide size", () => {
  /** A 4:3 frame, 9144000 x 6858000, for the 16:9 deck of 12192000 x 6858000. */
  const FOUR_THREE = { cx: 9_144_000, cy: 6_858_000 };

  it("scales by one ratio and centres the slide, so a picture keeps its proportions", async () => {
    const { bytes, outcome } = await applyPptxTemplateMaster(
      await generatedDeck(),
      northwind(FOUR_THREE),
      { slides: [{ layout: "Title Slide" }, {}, {}], fit: true }
    );
    expect(outcome.scaled).toBe(true);
    const pkg = await OoxmlPackage.open(bytes);
    const slide = pkg.text("ppt/slides/slide1.xml")!;
    const picture =
      /<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(slide)!;
    const [x, y, cx, cy] = picture.slice(1).map(Number) as [number, number, number, number];
    // 3 x 2 in at 0.75: 2.25 x 1.5 in, the ratio of the source picture is kept
    expect(cx / cy).toBeCloseTo(1.5, 2);
    expect(cx).toBe(Math.round(3 * 914_400 * 0.75));
    // x: 9 in * 0.75 plus the left margin; the slide is centred vertically (the deck is 6858000 high * 0.75)
    const marginY = (FOUR_THREE.cy - 6_858_000 * 0.75) / 2;
    expect(x).toBe(Math.round(9 * 914_400 * 0.75));
    expect(y).toBe(Math.round(4 * 914_400 * 0.75 + marginY));
    expect(x + cx).toBeLessThanOrEqual(FOUR_THREE.cx);
    expect(y + cy).toBeLessThanOrEqual(FOUR_THREE.cy);
  });

  it("leaves a deck of the template's own size untouched", async () => {
    const deck = await generatedDeck();
    const stretched = await applyPptxTemplateMaster(deck, northwind());
    const fitted = await applyPptxTemplateMaster(deck, northwind(), { fit: true });
    const a = await OoxmlPackage.open(stretched.bytes);
    const b = await OoxmlPackage.open(fitted.bytes);
    expect(b.text("ppt/slides/slide1.xml")).toBe(a.text("ppt/slides/slide1.xml"));
    expect(fitted.outcome.scaled).toBe(false);
  });
});

describe("a sample deck emptied to its masters", () => {
  it("drops the media, charts and embeddings only its slides used", async () => {
    const pkg = await OoxmlPackage.open(await generatedDeck());
    const before = pkg.names();
    expect(before.some((name) => name.startsWith("ppt/media/"))).toBe(true);
    expect(before.some((name) => name.startsWith("ppt/charts/"))).toBe(true);
    emptyDeckFromTemplate(pkg);
    const after = pkg.names();
    expect(after.filter((name) => /^ppt\/(media|charts|embeddings|slides)\//.test(name))).toEqual(
      []
    );
    expect(after).toContain("ppt/slideMasters/slideMaster1.xml");
    expect(after.some((name) => name.startsWith("ppt/slideLayouts/slideLayout"))).toBe(true);
    expect(after.some((name) => name.startsWith("ppt/theme/"))).toBe(true);
    expect(pkg.text("[Content_Types].xml")).not.toMatch(/PartName="\/ppt\/(slides|charts)\//);
  });

  it("keeps the pictures its masters and layouts use", async () => {
    const pkg = await OoxmlPackage.open(northwind());
    const media = pkg.names().filter((name) => name.startsWith("ppt/media/"));
    expect(media.length).toBeGreaterThan(0);
    emptyDeckFromTemplate(pkg);
    expect(pkg.names().filter((name) => name.startsWith("ppt/media/"))).toEqual(media);
  });
});
