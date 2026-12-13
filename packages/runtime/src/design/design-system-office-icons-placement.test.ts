import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { fillSlots } from "../tools/workspace-write/slot-fill.js";
import { loadDesignKit, measureKitUse, readDeckPageFacts } from "./design-page-kit-use.js";
import { readTemplateAssets } from "./design-system-office-assets.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { officeComponentFiles } from "./design-system-office-components.js";
import { readTemplateIcons } from "./design-system-office-icons.js";
import {
  buildSlideDeck,
  pic,
  prst,
  solid,
  sp,
  type DeckSpec
} from "./fixtures/office/build-slide-deck.js";
import { SAMPLE_PNG } from "./fixtures/office/build-template.js";
import { probe } from "./fixtures/office/slide-probe.js";

const TOKENS = [
  { name: "accent", value: "#D9480F", usage: "" },
  { name: "paper", value: "#FFFFFF", usage: "" }
];
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const svg = (body: string): Uint8Array =>
  bytes(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`);

const compass = (color: string) =>
  svg(`<circle cx="12" cy="12" r="9" fill="none" stroke="${color}" stroke-width="2"/>`);
// An Office icon colors itself through a theme class in a style block.
const BELL = svg(
  '<style>.MsftOfcThm_Background1_Fill{fill:#FFFFFF;}</style><path class="MsftOfcThm_Background1_Fill" d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z"/>'
);
const TOWER = svg('<path d="M10 2h4l2 20H8z" fill="#14202B"/>');

const SMALL = 288_000;
const own = (x: number) => ({ x, y: 2_000_000, cx: SMALL, cy: SMALL });
const media = (file: string, markup: Uint8Array) => ({
  [`ppt/media/${file}.svg`]: markup,
  [`ppt/media/${file}.png`]: SAMPLE_PNG
});
const rels = (...files: string[]): Array<[string, string, string]> =>
  files.flatMap(
    (file, i): Array<[string, string, string]> => [
      [`rId${2 + 2 * i}`, "image", `../media/${file}.png`],
      [`rId${3 + 2 * i}`, "image", `../media/${file}.svg`]
    ]
  );
const icon = (name: string, alt: string, index: number, box?: ReturnType<typeof own>) =>
  pic({
    name,
    alt,
    embed: `rId${2 + 2 * index}`,
    svgEmbed: `rId${3 + 2 * index}`,
    ...(box ? { box } : {})
  });

/**
 * Icon cards: a white compass on an accent disc, the same drawing in accent, a
 * bell and a tower in picture placeholders that carry no frame, and the white
 * compass again on a second slide under another media part.
 */
const DECK: DeckSpec = {
  layouts: [
    {
      name: "Icon cards",
      shapes:
        sp({
          name: "Icon slot",
          ph: { type: "pic", idx: 33, sz: "quarter" },
          box: own(1_800_000)
        }) +
        sp({
          name: "Photo slot",
          id: 11,
          ph: { type: "pic", idx: 34, sz: "half" },
          box: { x: 4_000_000, y: 1_000_000, cx: 4_000_000, cy: 3_000_000 }
        })
    }
  ],
  parts: {
    ...media("compass-white", compass("#FFFFFF")),
    ...media("compass-accent", compass("#D9480F")),
    ...media("compass-white-copy", compass("#FFFFFF")),
    ...media("bell", BELL),
    ...media("tower", TOWER)
  },
  slides: [
    {
      layout: 1,
      rels: rels("compass-white", "compass-accent", "bell", "tower"),
      shapes:
        sp({
          name: "Disc",
          box: { x: 650_000, y: 1_950_000, cx: 388_000, cy: 388_000 },
          geometry: prst("ellipse"),
          fill: solid("D9480F")
        }) +
        icon("Compass white", "Compass outline", 0, own(700_000)) +
        icon("Compass accent", "Compass outline", 1, own(1_200_000)) +
        pic({
          name: "Content Placeholder 5",
          alt: "Alarm bell",
          embed: "rId6",
          svgEmbed: "rId7",
          ph: { idx: 33, sz: "quarter" }
        }) +
        pic({
          name: "Content Placeholder 6",
          alt: "Tower",
          embed: "rId8",
          svgEmbed: "rId9",
          ph: { idx: 34, sz: "half" }
        })
    },
    {
      layout: 1,
      rels: rels("compass-white-copy"),
      shapes: icon("Compass again", "Compass outline", 0, own(700_000))
    }
  ]
};

async function imported() {
  const original = buildSlideDeck(DECK);
  const pkg = await OoxmlPackage.open(original);
  const structure = readTemplateStructure(pkg);
  const icons = readTemplateIcons(pkg, structure, TOKENS);
  const assets = readTemplateAssets(pkg, structure, icons.claimed);
  const components = await officeComponentFiles({
    pkg,
    original,
    structure,
    tokens: TOKENS,
    fonts: {},
    icons,
    assets,
    render: async () => new Map()
  });
  return { icons, components };
}

const html = (files: Map<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(files.get(name));

describe("icons in picture placeholders and in several colors", () => {
  it("takes the size of a picture placeholder without a frame from its layout placeholder", async () => {
    const { icons } = await imported();
    // The bell fills the small layout placeholder, the tower the large one.
    expect(icons.index.map((entry) => entry.name).sort()).toEqual([
      "alarm-bell",
      "compass-outline"
    ]);
    expect([...icons.sources.values()].some((source) => source.name === "tower")).toBe(false);
  });

  it("merges the colors of one drawing into one file and keeps each color with its media part", async () => {
    const { icons } = await imported();
    const compassEntry = icons.index.find((entry) => entry.name === "compass-outline")!;
    expect(compassEntry).toMatchObject({ uses: 3, colors: ["#FFFFFF", "#D9480F"] });
    const colors = [...icons.sources.values()]
      .filter((source) => source.name === "compass-outline")
      .map((source) => source.color)
      .sort();
    expect(colors).toEqual(["D9480F", "FFFFFF"]);
  });

  it("shows each icon of the snippet through a mask, in the color of its own placement", async () => {
    const { components } = await imported();
    const cover = html(components.files, components.index[0]!.html);
    expect(cover).not.toContain("<img");
    const white = probe(cover, "Compass white");
    expect(white).toMatchObject({ tag: "div" });
    expect(white.attrs).toContain('data-icon="compass-outline"');
    expect(white.attrs).toContain('role="img" aria-label="Compass outline"');
    expect(white.style.color).toBe("var(--paper)");
    const file = "url(design-system/assets/icons/compass-outline.svg) center/contain no-repeat";
    expect(white.inner).toBe("");
    expect(white.style).toMatchObject({ background: "currentColor", mask: file });
    expect(white.style["-webkit-mask"]).toBe(file);
    expect(white.attrs).toContain('data-slot="icon1"');
    expect(cover).not.toContain("<svg");
    expect(probe(cover, "Compass accent").style.color).toBe("var(--accent)");
    expect(probe(cover, "Compass accent").attrs).toContain('data-slot="icon2"');
    const bell = probe(cover, "Content Placeholder 5");
    expect(bell.attrs).toContain('data-icon="alarm-bell"');
    expect(bell.attrs).toContain('data-slot="icon3"');
    expect(bell.style.color).toBe("var(--paper)");
    expect(bell.style.mask).toContain("design-system/assets/icons/alarm-bell.svg");
    expect(bell.px("width")).toBeCloseTo((SMALL * 1920) / 12_192_000, 1);
  });

  it("resolves the same drawing under another media part", async () => {
    const { components } = await imported();
    const second = html(components.files, components.index[1]!.html);
    const again = probe(second, "Compass again");
    expect(again.attrs).toContain('data-icon="compass-outline"');
    expect(again.style.color).toBe("var(--paper)");
    expect(components.index[1]!.contains.icons).toEqual(["compass-outline"]);
  });

  it("is recognized by the page check as the system's icons", async () => {
    const { icons, components } = await imported();
    const dir = makeTempDirSync("design-icons-kit-");
    for (const file of icons.files) {
      const target = path.join(dir, file.path);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, file.bytes);
    }
    writeFileSync(path.join(dir, "icons.json"), JSON.stringify(icons.index));
    writeFileSync(
      path.join(dir, "components.json"),
      JSON.stringify([{ ...components.index[0]!, html: "components/x.html" }])
    );
    const kit = loadDesignKit(dir)!;
    const page = html(components.files, components.index[0]!.html);
    const use = measureKitUse(readDeckPageFacts(page)!, kit);
    expect(use).toMatchObject({ systemIcons: 3, ownIcons: 0 });
  });

  it("counts the icon a copied snippet's icon slot was filled with as the system's", async () => {
    const { icons, components } = await imported();
    const dir = makeTempDirSync("design-icons-slot-");
    for (const file of icons.files) {
      const target = path.join(dir, file.path);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, file.bytes);
    }
    writeFileSync(path.join(dir, "icons.json"), JSON.stringify(icons.index));
    writeFileSync(
      path.join(dir, "components.json"),
      JSON.stringify([{ ...components.index[0]!, html: "components/x.html" }])
    );
    const bell = icons.index.find((entry) => entry.name === "alarm-bell")!;
    const snippet = html(components.files, components.index[0]!.html);
    const swapped = fillSlots(snippet, { icon1: `design-system/${bell.file}` }, "x");
    if (!swapped.ok) throw new Error(swapped.error);
    const files = (markup: string, name: string) => markup.split(`${name}.svg`).length - 1;
    expect([files(snippet, "compass-outline"), files(snippet, "alarm-bell")]).toEqual([4, 2]);
    expect([files(swapped.text, "compass-outline"), files(swapped.text, "alarm-bell")]).toEqual([
      2, 4
    ]);
    const use = measureKitUse(readDeckPageFacts(swapped.text)!, loadDesignKit(dir)!);
    expect(use).toMatchObject({ systemIcons: 3, ownIcons: 0 });
  });

  it("recognizes an icon file copied into a page, whatever its lines are indented by", async () => {
    const { icons, components } = await imported();
    const dir = makeTempDirSync("design-icons-copy-");
    for (const file of icons.files) {
      const target = path.join(dir, file.path);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, file.bytes);
    }
    writeFileSync(path.join(dir, "icons.json"), JSON.stringify(icons.index));
    writeFileSync(
      path.join(dir, "components.json"),
      JSON.stringify([{ ...components.index[0]!, html: "components/x.html" }])
    );
    const files = icons.files.map((file) => new TextDecoder().decode(file.bytes));
    expect(files.every((markup) => markup.split("\n").length > 2)).toBe(true);
    const copied = files.map((markup) => markup.trim().replace(/^/gm, "      ")).join("\n");
    const page = `<div data-deck>\n  <section data-slide>\n${copied}\n  </section>\n</div>`;
    const use = measureKitUse(readDeckPageFacts(page)!, loadDesignKit(dir)!);
    expect(use).toMatchObject({ systemIcons: files.length, ownIcons: 0 });
  });
});
