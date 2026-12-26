import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { setQuickLookForTest } from "../tools/document/quicklook-render.js";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import type { DesignPackCatalog } from "./design-pack.js";
import { readDesignSystem, writeDesignSystem } from "./design-system-import.js";
import { importDesignSystemToLibrary } from "./design-system-library.js";
import { isOfficePresentation, readOfficeImport } from "./design-system-office.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { parseDesignTokens } from "./design-system-tokens.js";
import {
  buildSampleTemplate,
  SAMPLE_PNG,
  type SampleMaster,
  type SampleTemplate
} from "./fixtures/office/build-template.js";
import { parseOfficeTemplate } from "./project-office-template.js";

const PACK: DesignPackCatalog = {
  available: true,
  outputTypes: [],
  defaultOutputType: "auto",
  templates: [],
  designSystems: []
};

/** 5 % / 4 % of a 12192000 x 6858000 slide, 90 % wide, 16.7 % tall. */
const TITLE_BOX = { x: 609_600, y: 274_320, cx: 10_972_800, cy: 1_143_000 };
const BODY_BOX = { x: 609_600, y: 1_600_200, cx: 10_972_800, cy: 4_572_000 };

const MASTER_ONE: SampleMaster = {
  placeholders: [
    { type: "title", name: "Title Placeholder 1", box: TITLE_BOX },
    { type: "body", idx: 1, name: "Text Placeholder 2", box: BODY_BOX },
    {
      type: "sldNum",
      idx: 4,
      name: "Slide Number Placeholder 3",
      box: { x: 0, y: 6_400_000, cx: 914_400, cy: 300_000 }
    }
  ],
  layouts: [
    {
      name: "Title Slide",
      placeholders: [
        { type: "ctrTitle", name: "Center Title 1" },
        { type: "subTitle", idx: 1, name: "Subtitle 2" }
      ]
    },
    {
      name: "Title and Content",
      placeholders: [
        { type: "title", name: "Title 1" },
        { idx: 1, name: "Content Placeholder 2" }
      ]
    },
    {
      name: "Two Content &amp; Notes",
      placeholders: [
        {
          type: "title",
          name: "Title 1",
          box: { x: 1_219_200, y: 685_800, cx: 5_486_400, cy: 1_371_600 }
        }
      ]
    }
  ],
  logo: { name: "Logo", media: "image1.png", bytes: SAMPLE_PNG }
};

const MASTER_TWO: SampleMaster = {
  placeholders: [
    {
      type: "title",
      name: "Title Placeholder 1",
      box: { x: 1_828_800, y: 1_714_500, cx: 8_534_400, cy: 1_714_500 }
    }
  ],
  layouts: [{ name: "Closing Slide", placeholders: [{ type: "title", name: "Title 1" }] }]
};

function templateFile(template: SampleTemplate, name = "northwind.potx"): string {
  const file = path.join(makeTempDirSync("design-office-"), name);
  writeFileSync(file, buildSampleTemplate(template));
  return file;
}

const SAMPLE: SampleTemplate = { title: "Northwind Sample", masters: [MASTER_ONE, MASTER_TWO] };

const fakeRender: RenderDeckPages = async (_deck, pages) =>
  new Map(
    Array.from({ length: pages }, (_, index): [number, Uint8Array] => [index + 1, SAMPLE_PNG])
  );

/** No Office renderer on this machine, whatever the machine has. */
function noRenderEngine(): void {
  vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
  setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
}

beforeEach(noRenderEngine);
afterEach(() => {
  vi.unstubAllEnvs();
  setQuickLookForTest(null);
});

const json = (files: Map<string, Uint8Array>, name: string): unknown =>
  JSON.parse(new TextDecoder().decode(files.get(name)));

interface TemplateDeck {
  defineSlideMaster(options: { title: string; objects: object[] }): void;
  addSlide(options: { masterName: string }): void;
  write(options: { outputType: "nodebuffer" }): Promise<unknown>;
}

describe("PowerPoint template as a design system", () => {
  it("is told apart by content, before the zip path, whatever the file is called", async () => {
    const odd = templateFile(SAMPLE, "corporate-master.bin");
    expect(await isOfficePresentation(odd)).toBe(true);
    const read = await readDesignSystem(odd);
    expect(read.ok && read.system.layout).toBe("files");
    expect(read.ok && read.system.files.has("template/corporate-master.bin")).toBe(true);
  });

  it("does not take another zip for a template", async () => {
    const zip = path.join(makeTempDirSync("design-office-"), "notes.zip");
    const { zipSync, strToU8 } = await import("fflate");
    writeFileSync(zip, zipSync({ "DESIGN.md": strToU8("# Plain\n\nJust a zip.") }));
    expect(await isOfficePresentation(zip)).toBe(false);
    const read = await readDesignSystem(zip);
    expect(read.ok && read.system.title).toBe("Plain");
  });

  it("keeps the original template byte for byte", async () => {
    const file = templateFile(SAMPLE);
    const imported = await readOfficeImport(file, { render: fakeRender });
    expect(Buffer.from(imported.files.get("template/northwind.potx")!)).toEqual(readFileSync(file));
  });

  it("lists layouts in master and layout-list order with inherited placeholder geometry", async () => {
    const imported = await readOfficeImport(templateFile(SAMPLE), { render: fakeRender });
    const catalog = json(imported.files, "office-template.json") as {
      source: string;
      slideSize: unknown;
      layouts: Array<{ name: string; master: number; picture?: string; placeholders: unknown[] }>;
    };
    expect(catalog.source).toBe("template/northwind.potx");
    expect(catalog.slideSize).toEqual({ widthEmu: 12_192_000, heightEmu: 6_858_000 });
    expect(catalog.layouts.map((layout) => [layout.name, layout.master])).toEqual([
      ["Title Slide", 1],
      ["Title and Content", 1],
      ["Two Content & Notes", 1],
      ["Closing Slide", 2]
    ]);
    expect(catalog.layouts[0]!.placeholders).toEqual([
      { type: "ctrTitle", idx: 0, name: "Center Title 1", x: 5, y: 4, w: 90, h: 16.7 },
      { type: "subTitle", idx: 1, name: "Subtitle 2", x: 5, y: 23.3, w: 90, h: 66.7 }
    ]);
    // An absent `type` is `obj` (ECMA-376); it takes the master's body position.
    expect(catalog.layouts[1]!.placeholders[1]).toEqual({
      type: "obj",
      idx: 1,
      name: "Content Placeholder 2",
      x: 5,
      y: 23.3,
      w: 90,
      h: 66.7
    });
    // Its own position wins; the second master's title is the second master's.
    expect(catalog.layouts[2]!.placeholders[0]).toMatchObject({ x: 10, y: 10, w: 45, h: 20 });
    expect(catalog.layouts[3]!.placeholders[0]).toMatchObject({ x: 15, y: 25, w: 70, h: 25 });
  });

  it("writes a catalog the project reader accepts", async () => {
    const imported = await readOfficeImport(templateFile(SAMPLE), { render: fakeRender });
    const parsed = parseOfficeTemplate(json(imported.files, "office-template.json"));
    expect(parsed).toMatchObject({ source: "template/northwind.potx", slideRatio: "16:9" });
    expect(parsed?.layouts.map((layout) => layout.name)).toEqual([
      "Title Slide",
      "Title and Content",
      "Two Content & Notes",
      "Closing Slide"
    ]);
    expect(parsed?.pictureFiles).toHaveLength(4);
  });

  it("renders one scratch slide per layout, placeholders showing their names, and cuts the pictures", async () => {
    let scratch: OoxmlPackage | null = null;
    const render: RenderDeckPages = async (deck, pages, work) => {
      scratch = await OoxmlPackage.open(new Uint8Array(readFileSync(deck)));
      return fakeRender(deck, pages, work);
    };
    const imported = await readOfficeImport(templateFile(SAMPLE), { render });
    const deck = scratch as OoxmlPackage | null;
    expect(deck).not.toBeNull();
    const slides = deck!
      .names()
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    expect(slides).toHaveLength(4);
    expect(deck!.text(slides[0]!)).toContain("<a:t>Center Title 1</a:t>");
    expect(deck!.text(deck!.relsPath(slides[3]!))).toContain("slideLayout4.xml");
    expect(deck!.text("ppt/presentation.xml")?.match(/<p:sldId /g)).toHaveLength(4);
    expect(deck!.text("[Content_Types].xml")).toContain("presentation.main+xml");
    expect([...imported.files.keys()].filter((name) => name.startsWith("layouts/"))).toEqual([
      "layouts/01-title-slide.png",
      "layouts/02-title-and-content.png",
      "layouts/03-two-content-notes.png",
      "layouts/04-closing-slide.png"
    ]);
    const catalog = json(imported.files, "office-template.json") as {
      layouts: Array<{ picture?: string }>;
    };
    expect(catalog.layouts[2]!.picture).toBe("layouts/03-two-content-notes.png");
    expect(imported.warnings).toEqual([]);
  });

  it("imports without pictures and says so when nothing can render", async () => {
    const read = await readDesignSystem(templateFile(SAMPLE));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const names = [...read.system.files.keys()];
    expect(names.some((name) => name.startsWith("layouts/"))).toBe(false);
    const catalog = json(read.system.files, "office-template.json") as {
      layouts: Array<{ picture?: string }>;
    };
    expect(catalog.layouts.every((layout) => layout.picture === undefined)).toBe(true);
    expect(read.system.warnings?.[0]).toMatchObject({
      code: "layout_pictures_failed",
      args: { detail: expect.any(String) },
      text: expect.stringContaining("no pictures")
    });
    expect(read.system.markdown).toContain("## Import notes");
    expect(read.system.markdown).toContain("## Slide layouts");
  });

  it("takes the theme colors as roles where the template paints nothing, and the theme fonts as heading and body families", async () => {
    const read = await readDesignSystem(templateFile(SAMPLE));
    if (!read.ok) throw new Error(read.error);
    const tokens = parseDesignTokens(json(read.system.files, "tokens.json"));
    const colors = Object.fromEntries(
      tokens!.color!.tokens.map((token) => [token.name, token.value])
    );
    expect(colors).toMatchObject({
      accent: "#E4572E",
      "accent-2": "#17BEBB",
      "accent-6": "#8D5B9E",
      bg: "#FFFFFF",
      fg: "#101820",
      surface: "#EEF2F6",
      "fg-2": "#1F3A5F",
      "accent-on": "#101820",
      link: "#0B6FB5",
      "link-visited": "#6B4C9A",
      "chart-1": "#E4572E"
    });
    expect(tokens!.color!.tokens[0]).toMatchObject({
      name: "accent",
      usage: "Theme color accent1"
    });
    expect(tokens!.color!.tokens.some((token) => token.name === "gradient-brand")).toBe(false);
    expect(read.system.markdown).toContain("The template paints no colorful fills of its own");
    expect(Object.fromEntries(tokens!.type!.families)).toEqual({
      "font-display": '"Northwind Display", sans-serif',
      "font-body": '"Northwind Text", sans-serif'
    });
    expect(read.system.swatches).toEqual(["#E4572E", "#17BEBB", "#FFC914", "#76B041", "#2E282A"]);
    expect(read.system.tokens).toBeGreaterThan(10);
    expect(read.system.title).toBe("Northwind Sample");
    expect(read.system.markdown).toContain("Northwind Display");
    expect(read.system.markdown).toContain(
      "- **Referenced by name only:** Northwind Display, Northwind Text"
    );
    expect(read.system.markdown).toContain("`template/northwind.potx` is the original template");
  });

  it("takes background and text from the master's color map", async () => {
    const dark: SampleMaster = {
      ...MASTER_TWO,
      clrMap: { bg1: "dk1", tx1: "lt1", bg2: "dk2", tx2: "lt2" }
    };
    const imported = await readOfficeImport(templateFile({ masters: [dark] }), {
      render: fakeRender
    });
    const tokens = parseDesignTokens(json(imported.files, "tokens.json"));
    const colors = Object.fromEntries(
      tokens!.color!.tokens.map((token) => [token.name, token.value])
    );
    expect(colors).toMatchObject({ bg: "#101820", fg: "#FFFFFF", surface: "#1F3A5F" });
    // No document title: the file name stands in.
    expect(imported.title).toBe("northwind");
  });

  it("keeps the pictures of masters and layouts as assets, flagging vector formats", async () => {
    const emf: SampleMaster = {
      ...MASTER_TWO,
      logo: { name: "Wordmark", media: "image2.emf", bytes: Uint8Array.of(1, 0, 0, 0) }
    };
    const imported = await readOfficeImport(templateFile({ masters: [MASTER_ONE, emf] }), {
      render: fakeRender
    });
    expect([...imported.files.keys()].filter((name) => name.startsWith("assets/"))).toEqual([
      "assets/master-1-logo.png",
      "assets/master-2-wordmark.emf"
    ]);
    expect(imported.files.get("assets/master-1-logo.png")).toEqual(SAMPLE_PNG);
    expect(imported.warnings).toContainEqual({
      code: "vector_pictures",
      text: "EMF/WMF vector pictures are kept as assets but cannot be shown in an HTML page."
    });
  });

  it("reads a template written by pptxgenjs", async () => {
    const PptxGenJS = (await import("pptxgenjs")).default as unknown as new () => TemplateDeck;
    const deck = new PptxGenJS();
    deck.defineSlideMaster({
      title: "Northwind Agenda",
      objects: [
        {
          image: {
            x: 0.2,
            y: 0.2,
            w: 1,
            h: 0.5,
            data: `image/png;base64,${Buffer.from(SAMPLE_PNG).toString("base64")}`
          }
        },
        {
          placeholder: {
            options: { name: "heading", type: "title", x: 0.5, y: 0.5, w: 9, h: 1 },
            text: ""
          }
        }
      ]
    });
    deck.addSlide({ masterName: "Northwind Agenda" });
    const file = path.join(makeTempDirSync("design-office-"), "agenda.pptx");
    writeFileSync(file, (await deck.write({ outputType: "nodebuffer" })) as Buffer);
    const imported = await readOfficeImport(file, { render: fakeRender });
    const catalog = json(imported.files, "office-template.json") as {
      layouts: Array<{ name: string; placeholders: Array<{ type: string; x?: number }> }>;
    };
    const agenda = catalog.layouts.find((layout) => layout.name === "Northwind Agenda");
    expect(agenda?.placeholders[0]).toMatchObject({ type: "title", x: 5 });
    expect(
      [...imported.files.keys()].some((name) => /^assets\/layout-\d+-image-0\.png$/.test(name))
    ).toBe(true);
  });

  it("refuses a macro-enabled template", async () => {
    const read = await readDesignSystem(templateFile({ ...SAMPLE, macro: true }, "macros.potm"));
    expect(read).toMatchObject({ ok: false, code: "import_unsupported" });
  });

  it("refuses a template without layouts", async () => {
    const read = await readDesignSystem(templateFile({ masters: [] }));
    expect(read).toMatchObject({ ok: false, code: "import_failed" });
  });

  it("imports into the library and applies to a project with its files", async () => {
    const libraryDir = path.join(makeTempDirSync("design-office-library-"), "design-systems");
    const result = await importDesignSystemToLibrary(templateFile(SAMPLE), libraryDir, PACK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.system).toMatchObject({
      id: "northwind-sample",
      layout: "files",
      swatches: ["#E4572E", "#17BEBB", "#FFC914", "#76B041", "#2E282A"]
    });
    const root = path.join(libraryDir, "northwind-sample");
    const dir = path.join(root, "design-system");
    expect(existsSync(path.join(dir, "template", "northwind.potx"))).toBe(true);
    expect(readFileSync(path.join(dir, "tokens.css"), "utf8")).toContain("--accent: #E4572E;");
    expect(readFileSync(path.join(dir, "tokens.css"), "utf8")).toContain("--font-display:");
    expect(
      parseOfficeTemplate(JSON.parse(readFileSync(path.join(dir, "office-template.json"), "utf8")))
    ).toMatchObject({
      source: "template/northwind.potx"
    });
    const design = readFileSync(path.join(root, "DESIGN.md"), "utf8");
    expect(design).toContain("# Northwind Sample");
    expect(design).toContain('"Closing Slide"');
    const catalog = JSON.parse(readFileSync(path.join(dir, "office-template.json"), "utf8"));
    expect(
      catalog.layouts.find((layout: { name: string }) => layout.name === "Closing Slide")
    ).toMatchObject({
      master: 2
    });
    expect(design).toContain("### Color");
  });

  it("writes a system that can be written to a project root", async () => {
    const read = await readDesignSystem(templateFile(SAMPLE));
    if (!read.ok) throw new Error(read.error);
    const root = makeTempDirSync("design-office-project-");
    writeDesignSystem(read.system, root);
    expect(existsSync(path.join(root, "design-system", "office-template.json"))).toBe(true);
  });
});

function chromiumAvailable(): boolean {
  try {
    const require = (
      globalThis.process.getBuiltinModule?.("node:module") as typeof import("node:module")
    ).createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const quickLookRenders =
  process.platform === "darwin" && existsSync("/usr/bin/qlmanage") && chromiumAvailable();

describe.skipIf(!quickLookRenders)("PowerPoint template pictures (macOS + Chromium)", () => {
  it("renders a PNG per layout through the Office chain", async () => {
    vi.unstubAllEnvs();
    setQuickLookForTest(null);
    const imported = await readOfficeImport(templateFile(SAMPLE));
    const pictures = [...imported.files].filter(([name]) => name.startsWith("layouts/"));
    expect(pictures).toHaveLength(4);
    for (const [, bytes] of pictures) {
      expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    }
    expect(imported.warnings).toEqual([]);
  }, 240_000);
});
