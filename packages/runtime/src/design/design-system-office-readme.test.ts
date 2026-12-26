import { describe, expect, it } from "vitest";

import { parseThemeScheme } from "../tools/office-edit/template-theme.js";
import { type ComponentEntry } from "./design-system-components.js";
import { componentItem } from "./design-system-component-summary.js";
import { componentListingLines } from "./design-system-component-listing.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { officeReadme } from "./design-system-office-files.js";

const LAYOUT_COUNT = 60;
const PLACEHOLDER_TYPES = ["ctrTitle", "subTitle", "body", "pic", "dt", "ftr", "sldNum"];

const structure: TemplateStructure = {
  slideSize: { widthEmu: 12_192_000, heightEmu: 6_858_000 },
  masters: [
    { part: "ppt/slideMasters/slideMaster1.xml", themePart: null, colorMap: {}, layouts: [] }
  ],
  layouts: Array.from({ length: LAYOUT_COUNT }, (_, i) => ({
    name: `Quay layout ${i + 1}`,
    master: 1,
    part: `ppt/slideLayouts/slideLayout${i + 1}.xml`,
    placeholders: PLACEHOLDER_TYPES.map((type, idx) => ({
      type,
      idx,
      name: `${type} ${idx}`,
      x: 5,
      y: 5,
      w: 40,
      h: 20
    }))
  }))
};

const entry = (n: number, section?: string): ComponentEntry => ({
  id: `${String(n).padStart(2, "0")}-slide-${n}`,
  title: n % 2 === 0 ? `Tide report ${n}` : `Slide ${n}`,
  ...(section ? { section } : {}),
  layout: `Quay layout ${n}`,
  picture: `components/${String(n).padStart(2, "0")}-slide-${n}.jpg`,
  html: `components/${String(n).padStart(2, "0")}-slide-${n}.html`,
  contains: {
    text: 3,
    shapes: 2,
    pictures: n % 3 === 0 ? 1 : 0,
    icons: n % 5 === 0 ? ["anchor"] : [],
    tables: 0,
    charts: n % 7 === 0 ? 1 : 0,
    groups: 0
  },
  notes: []
});

const components = Array.from({ length: 24 }, (_, i) =>
  entry(i + 1, i < 12 ? "Harbor basics" : "Open water")
);

function readme(withComponents: boolean): string {
  return officeReadme({
    title: "Quay Sample",
    templatePath: "template/quay.pptx",
    scheme: parseThemeScheme(""),
    palette: { tokens: [], measured: false, layouts: LAYOUT_COUNT, slides: 24 },
    structure,
    assets: [],
    icons: [],
    ...(withComponents ? { components } : {}),
    fonts: { roles: [], bundled: [], withheld: [], substitutes: [], named: [] },
    warnings: []
  });
}

describe("officeReadme: layouts and components", () => {
  it("names every layout exactly and leaves placeholders and pictures to the catalog", () => {
    const text = readme(false);
    const section = text.slice(text.indexOf("## Slide layouts"));
    for (const layout of structure.layouts) expect(section).toContain(JSON.stringify(layout.name));
    for (const type of PLACEHOLDER_TYPES) expect(section).not.toContain(`\`${type}\``);
    expect(section).not.toMatch(/layouts\/\d/);
    expect(section).toContain("`office-template.json`");
  });

  it("keeps the layout section to a few dozen bytes per layout", () => {
    const text = readme(false);
    const section = text.slice(text.indexOf("## Slide layouts"));
    expect(Buffer.byteLength(section) / LAYOUT_COUNT).toBeLessThan(32);
  });

  it("lists every component once, by section, in the notice listing's line format", () => {
    const text = readme(true);
    const section = text.slice(text.indexOf("## Components"));
    expect(section).toContain("### Harbor basics");
    expect(section).toContain("### Open water");
    const lines = section.split("\n").filter((line) => line.startsWith("- "));
    expect(lines).toHaveLength(components.length);
    const fromListing = componentListingLines(
      {
        count: components.length,
        items: components.map(componentItem),
        picturePattern: "components/<id>.jpg",
        htmlPattern: "components/<id>.html"
      },
      "components.json"
    ).join("\n");
    for (const line of lines) expect(fromListing).toContain(line.slice(2));
    expect(lines).toContain('- 02-slide-2 "Tide report 2"');
    expect(lines).toContain("- 05-slide-5 (icons anchor)");
    expect(section).not.toContain("Quay layout");
    expect(section).toContain("`components/<id>.html`");
  });

  it("names the components built on each layout, matching the layout name as written", () => {
    const text = readme(true);
    const section = text.slice(text.indexOf("## Slide layouts"), text.indexOf("## Components"));
    expect(section).toContain('- "Quay layout 3" → 03-slide-3\n');
    expect(section).toContain('- "Quay layout 24" → 24-slide-24\n');
    expect(section).toContain('- "Quay layout 25"\n');
    const twice = officeReadme({
      title: "Quay Sample",
      templatePath: "template/quay.pptx",
      scheme: parseThemeScheme(""),
      palette: { tokens: [], measured: false, layouts: 2, slides: 3 },
      structure: {
        ...structure,
        layouts: [
          { ...structure.layouts[0]!, name: "B  060 : timetable" },
          { ...structure.layouts[1]!, name: "B 060 : timetable" }
        ]
      },
      assets: [],
      icons: [],
      components: [
        { ...entry(1), layout: "B  060 : timetable" },
        { ...entry(2), layout: "B  060 : timetable" },
        { ...entry(3), layout: "b  060 : timetable" }
      ],
      fonts: { roles: [], bundled: [], withheld: [], substitutes: [], named: [] },
      warnings: []
    });
    expect(twice).toContain('- "B  060 : timetable" → 01-slide-1, 02-slide-2\n');
    expect(twice).toContain('- "B 060 : timetable"\n');
  });

  it("leaves the layout section as it was without components", () => {
    const section = readme(false).slice(readme(false).indexOf("## Slide layouts"));
    expect(section).not.toContain("→");
  });

  it("stays far smaller than one line of placeholders, picture and layout per entry", () => {
    const text = readme(true);
    expect(Buffer.byteLength(text) / (LAYOUT_COUNT + components.length)).toBeLessThan(90);
  });
});
