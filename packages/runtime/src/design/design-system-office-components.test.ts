import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readOfficeImport } from "./design-system-office.js";
import {
  createDesignImportReporter,
  type DesignSystemImportProgress
} from "./design-system-import-progress.js";
import { parseThemeScheme } from "../tools/office-edit/template-theme.js";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { readTemplateAssets } from "./design-system-office-assets.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { officeComponentFiles, stampComponent } from "./design-system-office-components.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { readTemplateIcons } from "./design-system-office-icons.js";
import { officeReadme } from "./design-system-office-files.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { renderSlidePictures, slideSubsetDeck } from "./design-system-office-slide-pictures.js";
import { parseComponentIndex } from "./design-system-components.js";
import { shownSlides } from "./design-system-office-components-read.js";
import {
  buildSlideDeck,
  solid,
  frame,
  group,
  para,
  pic,
  sp,
  type DeckSlide,
  type DeckSpec
} from "./fixtures/office/build-slide-deck.js";
import { SAMPLE_PNG } from "./fixtures/office/build-template.js";

const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";
const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const COMPASS = bytes(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="#D9480F" stroke-width="2"/></svg>'
);
const TOKENS = [
  { name: "accent", value: "#D9480F", usage: "" },
  { name: "ink", value: "#14202B", usage: "" }
];

const small = { x: 700_000, y: 500_000, cx: 288_000, cy: 288_000 };
const title = (text: string) =>
  sp({
    name: "Title 1",
    ph: { type: "title" },
    box: { x: 609_600, y: 300_000, cx: 9_000_000, cy: 800_000 },
    paragraphs: para(text)
  });
const rule = sp({ name: "Rule", box: { x: 609_600, y: 1_200_000, cx: 3_000_000, cy: 40_000 } });

const cell = (text: string) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody><a:tcPr/></a:tc>`;
const TABLE = `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="2000000"/></a:tblGrid><a:tr h="400000">${cell("Region")}</a:tr></a:tbl>`;
const cache = (kind: "str" | "num", values: Array<string | number>) =>
  `<c:${kind}Cache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:${kind}Cache>`;
const CHART = `<?xml version="1.0"?><c:chartSpace xmlns:c="${CHART_URI}" xmlns:a="${A}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:tx><c:strRef><c:f>x</c:f>${cache("str", ["Plan"])}</c:strRef></c:tx><c:cat><c:strRef><c:f>x</c:f>${cache("str", ["North", "South"])}</c:strRef></c:cat><c:val><c:numRef><c:f>x</c:f>${cache("num", [4, 7])}</c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;

/** "Harbor Light Sample": a cover with an icon, a hidden draft, a results slide, a gallery with a photo, a closing. */
const HARBOR: DeckSpec = {
  layouts: [{ name: "Cover" }, { name: "Content" }, { name: "Gallery" }],
  masterShapes: pic({
    name: "Harbor logo",
    embed: "rId9",
    box: { x: 11_000_000, y: 100_000, cx: 900_000, cy: 400_000 }
  }),
  masterRels: [["rId9", "image", "../media/logo.png"]],
  sections: [
    { name: "Opening", slides: [1, 2] },
    { name: "Results &amp; outlook", slides: [3, 4] }
  ],
  parts: {
    "ppt/media/logo.png": SAMPLE_PNG,
    "ppt/media/compass.png": SAMPLE_PNG,
    "ppt/media/compass.svg": COMPASS,
    "ppt/media/photo.png": SAMPLE_PNG,
    "ppt/charts/chart1.xml": CHART
  },
  slides: [
    {
      layout: 1,
      rels: [
        ["rId2", "image", "../media/compass.png"],
        ["rId3", "image", "../media/compass.svg"]
      ],
      shapes:
        title("Harbor &amp; Light") +
        rule +
        pic({
          name: "Graphic 4",
          alt: "Compass outline",
          embed: "rId2",
          svgEmbed: "rId3",
          box: small
        })
    },
    { layout: 2, hidden: true, shapes: title("Hidden draft") },
    {
      layout: 2,
      rels: [["rId5", "chart", "../charts/chart1.xml"]],
      shapes:
        title("Results — Q3") +
        frame(
          "Figures",
          { x: 609_600, y: 1_500_000, cx: 2_000_000, cy: 400_000 },
          TABLE_URI,
          TABLE
        ) +
        frame(
          "Revenue",
          { x: 4_000_000, y: 1_500_000, cx: 5_000_000, cy: 3_000_000 },
          CHART_URI,
          '<c:chart r:id="rId5"/>'
        )
    },
    {
      layout: 3,
      rels: [["rId2", "image", "../media/photo.png"]],
      shapes:
        pic({
          name: "Photo",
          embed: "rId2",
          box: { x: 609_600, y: 1_500_000, cx: 4_000_000, cy: 3_000_000 }
        }) +
        group(
          { x: 5_000_000, y: 1_500_000, cx: 2_000_000, cy: 1_000_000 },
          { x: 0, y: 0, cx: 2_000_000, cy: 1_000_000 },
          sp({ name: "A", fill: solid("D9480F"), box: { x: 0, y: 0, cx: 900_000, cy: 900_000 } }) +
            sp({
              name: "B",
              fill: solid("14202B"),
              box: { x: 1_000_000, y: 0, cx: 900_000, cy: 900_000 }
            })
        )
    },
    { layout: 2, shapes: title("Closing") }
  ]
};

async function input(spec: DeckSpec, render?: RenderDeckPages) {
  const original = buildSlideDeck(spec);
  const pkg = await OoxmlPackage.open(original);
  const structure = readTemplateStructure(pkg);
  const icons = readTemplateIcons(pkg, structure, TOKENS);
  const assets = readTemplateAssets(pkg, structure, icons.claimed);
  return {
    pkg,
    original,
    structure,
    icons,
    assets,
    tokens: TOKENS,
    fonts: { display: "Harbor Display", body: "Harbor Text" },
    ...(render ? { render } : {})
  };
}

const pngRender =
  (calls: Array<{ pages: number; slides: number }> = []): RenderDeckPages =>
  async (deck, pages) => {
    const pkg = await OoxmlPackage.open(new Uint8Array(readFileSync(deck)));
    calls.push({ pages, slides: shownSlides(pkg).length });
    return new Map(
      Array.from({ length: pages }, (_, i): [number, Uint8Array] => [i + 1, SAMPLE_PNG])
    );
  };

const text = (files: Map<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(files.get(name));

const findElement = (node: HtmlElement, tag: string): HtmlElement | undefined =>
  node.tag === tag
    ? node
    : node.children
        .flatMap((child) => (child.kind === "element" ? [child] : []))
        .map((child) => findElement(child, tag))
        .find((found) => found !== undefined);

describe("officeComponentFiles", () => {
  it("writes one component per shown slide, in deck order, with title, section, layout and contents", async () => {
    const calls: Array<{ pages: number; slides: number }> = [];
    const result = await officeComponentFiles(await input(HARBOR, pngRender(calls)));
    expect(result.warnings).toEqual([]);
    expect(
      result.index.map((entry) => [entry.id, entry.title, entry.section, entry.layout])
    ).toEqual([
      ["01-harbor-light", "Harbor & Light", "Opening", "Cover"],
      ["02-results-q3", "Results — Q3", "Results & outlook", "Content"],
      ["03-gallery", "Gallery", "Results & outlook", "Gallery"],
      ["04-closing", "Closing", undefined, "Content"]
    ]);
    const [cover, results, gallery] = result.index;
    expect(cover!.contains).toEqual({
      text: 1,
      shapes: 1,
      pictures: 0,
      icons: ["compass-outline"],
      tables: 0,
      charts: 0,
      groups: 0
    });
    expect(results!.contains).toMatchObject({ text: 1, tables: 1, charts: 1 });
    expect(gallery!.contains).toMatchObject({ pictures: 1, groups: 1, shapes: 2 });
    expect(JSON.parse(text(result.files, "components.json"))).toEqual(
      JSON.parse(JSON.stringify(result.index))
    );
    expect(parseComponentIndex(JSON.parse(text(result.files, "components.json")))).toEqual(
      result.index
    );
    expect([...result.files.keys()].sort()).toEqual(
      ["components.json", ...result.index.flatMap((entry) => [entry.html, entry.picture!])].sort()
    );
    // The hidden slide is in no batch and has no component.
    expect(calls).toEqual([{ pages: 4, slides: 4 }]);
    expect(result.index.some((entry) => entry.title === "Hidden draft")).toBe(false);
  });

  it("links only the system's own files and leaves a sample photo an image slot", async () => {
    const prepared = await input(HARBOR, pngRender());
    const result = await officeComponentFiles(prepared);
    const system = new Map<string, Uint8Array>([
      ...prepared.icons.files.map((file): [string, Uint8Array] => [file.path, file.bytes]),
      ...prepared.assets.map((asset): [string, Uint8Array] => [asset.path, asset.bytes])
    ]);
    const cover = text(result.files, "components/01-harbor-light.html");
    const linked = [...cover.matchAll(/design-system\/([^"')\s]+)/g)].map((match) => match[1]!);
    // The one-color icon is a masked box (an `<img>` would show `currentColor` black), the logo an image.
    expect(linked).toEqual([
      "assets/master-1-harbor-logo.png",
      "assets/icons/compass-outline.svg",
      "assets/icons/compass-outline.svg"
    ]);
    expect(cover).toMatch(
      /<div data-icon="compass-outline" data-slot="icon1"[^>]*color:var\(--accent\)/
    );
    expect(cover).not.toContain("<svg");
    for (const file of linked) expect(system.has(file)).toBe(true);
    const gallery = text(result.files, "components/03-gallery.html");
    expect(gallery).toContain("data-image-slot");
    expect([...gallery.matchAll(/src="([^"]+)"/g)].map((match) => match[1])).toEqual([
      "design-system/assets/master-1-harbor-logo.png"
    ]);
    expect([...system.keys()].some((file) => file.includes("photo"))).toBe(false);
    expect(gallery).toContain("var(--accent)");
    expect(cover).toContain("var(--font-display");
    expect(cover).toContain("<section data-slide");
  });

  it("marks the slide and each of its top-level elements with the component's id", async () => {
    const result = await officeComponentFiles(await input(HARBOR, pngRender()));
    const cover = text(result.files, "components/01-harbor-light.html");
    expect(cover).toMatch(/^<section data-slide[^>]* data-component="01-harbor-light">/);
    const slide = findElement(parseHtmlTree(cover), "section")!;
    const top = slide.children.filter((child): child is HtmlElement => child.kind === "element");
    expect(top.length).toBeGreaterThan(1);
    for (const el of top) expect(el.attrs.get("data-component")).toBe("01-harbor-light");
    // Nothing deeper carries it, and one snippet never names another's id.
    expect(cover.split('data-component="').length - 1).toBe(top.length + 1);
    expect(cover).not.toContain("02-results-q3");
  });

  it("writes the mark before a start tag's slash and leaves the rest of the markup alone", () => {
    const html =
      '<section data-slide style="a:b"><img src="x.png" /><div style="c:d">t<p>u</p></div></section>';
    expect(stampComponent(html, "07-x")).toBe(
      '<section data-slide style="a:b" data-component="07-x"><img src="x.png" data-component="07-x" /><div style="c:d" data-component="07-x">t<p>u</p></div></section>'
    );
    expect(stampComponent("", "07-x")).toBe("");
  });

  it("has no components for a package that shows no slides", async () => {
    const result = await officeComponentFiles(await input({ ...HARBOR, slides: [] }));
    expect(result).toEqual({ files: new Map(), index: [], warnings: [] });
  });

  it("renders in batches of ten and keeps going when one batch fails", async () => {
    const many: DeckSlide[] = Array.from({ length: 12 }, (_, i) => ({
      layout: 2,
      shapes: title(`Slide topic ${i + 1}`)
    }));
    const calls: Array<{ pages: number; slides: number }> = [];
    const render = pngRender(calls);
    let n = 0;
    const flaky: RenderDeckPages = async (...args) => {
      n += 1;
      if (n === 2) throw new Error("renderer timed out");
      return render(...args);
    };
    const result = await officeComponentFiles(
      await input({ ...HARBOR, sections: [], slides: many }, flaky)
    );
    expect(calls).toEqual([{ pages: 10, slides: 10 }]);
    expect(result.index).toHaveLength(12);
    expect(result.index.slice(0, 10).every((entry) => entry.picture)).toBe(true);
    expect(result.index.slice(10).every((entry) => entry.picture === undefined)).toBe(true);
    expect(result.warnings).toEqual([
      {
        code: "component_pictures_failed",
        args: { range: "11–12", detail: "renderer timed out" },
        text: "Components 11–12 have no pictures: they could not be rendered (renderer timed out)."
      }
    ]);
    expect(result.files.has("components/11-slide-topic-11.html")).toBe(true);
    expect(result.files.has("components/11-slide-topic-11.jpg")).toBe(false);
  });

  it("names a missing renderer once for every batch", async () => {
    const down: RenderDeckPages = async () => {
      throw new Error("no renderer here");
    };
    const many: DeckSlide[] = Array.from({ length: 12 }, (_, i) => ({
      layout: 2,
      shapes: title(`Topic ${i + 1}`)
    }));
    const result = await officeComponentFiles(
      await input({ ...HARBOR, sections: [], slides: many }, down)
    );
    expect(result.warnings).toEqual([
      {
        code: "component_pictures_failed",
        args: { range: "1–12", detail: "no renderer here" },
        text: "Components 1–12 have no pictures: they could not be rendered (no renderer here)."
      }
    ]);
    expect(result.index).toHaveLength(12);
  });

  it("falls back to the layout name and then to the slide number for a title", async () => {
    const result = await officeComponentFiles(
      await input({
        ...HARBOR,
        sections: [],
        slides: [
          { layout: 3, shapes: rule },
          { layout: 2, shapes: title("   ") }
        ]
      })
    );
    expect(result.index.map((entry) => entry.title)).toEqual(["Gallery", "Content"]);
  });

  it("lists the components by section in the README", async () => {
    const prepared = await input(HARBOR, pngRender());
    const { index } = await officeComponentFiles(prepared);
    const readme = officeReadme({
      title: "Harbor Light Sample",
      templatePath: "template/harbor.pptx",
      scheme: parseThemeScheme(""),
      palette: { tokens: TOKENS, measured: false, layouts: 3, slides: 5 },
      structure: prepared.structure,
      assets: prepared.assets,
      icons: prepared.icons.index,
      components: index,
      fonts: { roles: [], bundled: [], withheld: [], substitutes: [], named: [] },
      warnings: []
    });
    const section = readme.slice(readme.indexOf("## Components"));
    expect(section).toContain("### Opening");
    expect(section).toContain("### Results & outlook");
    expect(section).toContain("### outside any section");
    expect(section).toContain("- 01-harbor-light (icons compass-outline)");
    expect(section).not.toContain("layout Cover");
    expect(section).toContain("copy its snippet into a slide and replace its content");
    expect(section).toContain("not the slide positions");
  });
});

describe("slide batches", () => {
  it("keeps only the batch's slides and the parts they reach", async () => {
    const prepared = await input(HARBOR);
    const slides = shownSlides(prepared.pkg);
    const subset = await OoxmlPackage.open(
      await slideSubsetDeck(prepared.original, [slides[1]!.part])
    );
    expect(shownSlides(subset).map((slide) => slide.part)).toEqual([slides[1]!.part]);
    expect(subset.names().filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))).toEqual([
      slides[1]!.part
    ]);
    expect(subset.has("ppt/charts/chart1.xml")).toBe(true);
    expect(subset.has("ppt/media/compass.svg")).toBe(false);
    expect(subset.has("ppt/media/photo.png")).toBe(false);
    expect(subset.text("ppt/presentation.xml")).not.toContain("sectionLst");
  });

  it("renders every batch with the right page count", async () => {
    const prepared = await input(HARBOR);
    const calls: Array<{ pages: number; slides: number }> = [];
    const parts = shownSlides(prepared.pkg).map((slide) => slide.part);
    const result = await renderSlidePictures(prepared.original, parts, pngRender(calls), 2);
    expect(calls).toEqual([
      { pages: 2, slides: 2 },
      { pages: 2, slides: 2 }
    ]);
    expect([...result.pictures.keys()]).toEqual([0, 1, 2, 3]);
  });
});

describe("readOfficeImport: a sample deck", () => {
  const manySlides: DeckSlide[] = Array.from({ length: 23 }, (_, i) => ({
    layout: 2,
    shapes: title(`Topic ${i + 1}`)
  }));

  function deckFile(spec: DeckSpec): string {
    const file = path.join(makeTempDirSync("office-components-"), "harbor.pptx");
    writeFileSync(file, buildSlideDeck(spec));
    return file;
  }

  it("writes the components, lists them in the README and reports rising fractions while rendering", async () => {
    const records: DesignSystemImportProgress[] = [];
    const report = createDesignImportReporter((progress) => records.push(progress), {
      preview: false
    });
    report.source("powerpoint");
    const imported = await readOfficeImport(
      deckFile({ ...HARBOR, sections: [], slides: manySlides }),
      {
        render: pngRender(),
        report
      }
    );
    expect(imported.warnings).toEqual([]);
    expect(imported.files.has("components.json")).toBe(true);
    expect(imported.files.has("components/23-topic-23.jpg")).toBe(true);
    expect(text(imported.files, "README.md")).toContain("## Components");
    const rendering = records.filter((entry) => entry.phase === "rendering_layouts");
    const fractions = rendering.map((entry) => entry.fraction);
    expect(fractions).toEqual([undefined, 0.43, 0.86, 1]);
    expect(rendering.every((entry) => entry.step === 2 && entry.steps === 4)).toBe(true);
  });

  it("keeps a sample deck's template without its slides and the media only they used", async () => {
    const imported = await readOfficeImport(deckFile(HARBOR), { render: pngRender() });
    const name = [...imported.files.keys()].find((file) => file.startsWith("template/"))!;
    const template = await OoxmlPackage.open(imported.files.get(name)!);
    const parts = template.names();
    expect(parts.some((part) => part.startsWith("ppt/slides/"))).toBe(false);
    expect(parts).not.toContain("ppt/media/photo.png");
    expect(parts).toContain("ppt/media/logo.png");
    expect(parts.some((part) => part.startsWith("ppt/slideLayouts/"))).toBe(true);
    expect(text(imported.files, "README.md")).toContain(
      `\`${name}\` is the original template without its sample slides`
    );
  });

  it("keeps a template without slides free of components and of extra progress", async () => {
    const records: DesignSystemImportProgress[] = [];
    const report = createDesignImportReporter((progress) => records.push(progress), {
      preview: false
    });
    report.source("powerpoint");
    const imported = await readOfficeImport(deckFile({ ...HARBOR, slides: [] }), {
      render: pngRender(),
      report
    });
    expect(imported.files.has("components.json")).toBe(false);
    expect(imported.files.has("components")).toBe(false);
    expect(text(imported.files, "README.md")).not.toContain("## Components");
    expect(records.map((entry) => entry.fraction)).toEqual([undefined]);
  });
});
