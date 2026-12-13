import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AmbientInputStore } from "../agent/context-epoch/ambient-inputs.js";
import { createDesignSystemContextSource } from "../agent/context-epoch/sources/design-system.js";
import {
  iconSheetPage,
  MAX_SHEETS,
  renderIconSheets,
  setIconSheetRendererForTest,
  SHEET_COLUMNS,
  SHEET_ROWS,
  type RenderIconSheet
} from "./design-system-icon-sheet.js";
import { readDesignSystemIcons, readIconSheets, type IconEntry } from "./design-system-icons.js";
import { loadProjectDesignSystem } from "./project-design-system.js";

const PER_SHEET = SHEET_COLUMNS * SHEET_ROWS;

const entry = (name: string, extra: Partial<IconEntry> = {}): IconEntry => ({
  name,
  file: `assets/icons/${name}.svg`,
  aliases: [],
  monochrome: false,
  uses: 1,
  parts: [],
  ...extra
});

const entries = (count: number): IconEntry[] =>
  Array.from({ length: count }, (_, index) => entry(`glyph-${index + 1}`));

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#E4572E"/></svg>';
const MONO =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor"/></svg>';

const input = (list: readonly IconEntry[], markup: Record<string, string> = {}) => ({
  entries: list,
  svgOf: (file: string) => markup[file] ?? SVG
});

/** A renderer that records each page and answers with a PNG-ish blob. */
function recorder(): {
  render: RenderIconSheet;
  pages: Array<{ html: string; width: number; height: number }>;
} {
  const pages: Array<{ html: string; width: number; height: number }> = [];
  return {
    pages,
    render: async (html, viewport) => {
      pages.push({ html, ...viewport });
      return new Uint8Array([0x89, 0x50, pages.length]);
    }
  };
}

afterEach(() => setIconSheetRendererForTest(null));

describe("renderIconSheets", () => {
  it("fills a sheet row by row and starts the next one when it is full", async () => {
    const { render, pages } = recorder();
    const sheets = await renderIconSheets(input(entries(PER_SHEET * 2 + 5)), render);
    expect(sheets.files.map((file) => file.path)).toEqual([
      "icons-1.png",
      "icons-2.png",
      "icons-3.png"
    ]);
    expect(sheets.warnings).toEqual([]);
    expect(pages.map((page) => (page.html.match(/<figure /g) ?? []).length)).toEqual([
      PER_SHEET,
      PER_SHEET,
      5
    ]);
    // Icons keep icons.json order across sheets.
    expect(pages[0]!.html.indexOf(">glyph-1<")).toBeLessThan(pages[0]!.html.indexOf(">glyph-2<"));
    expect(pages[1]!.html).toContain(`>glyph-${PER_SHEET + 1}<`);
    // A full sheet is as wide as its columns; a short one is only as tall as its rows.
    expect(pages[0]!.width).toBe(pages[2]!.width);
    expect(pages[2]!.height).toBeLessThan(pages[0]!.height);
    expect(pages[0]!.html).toContain(`repeat(${SHEET_COLUMNS},`);
  });

  it("writes every icon's name under its tile, escaped", () => {
    const { html } = iconSheetPage([
      { entry: entry("content-placeholder-111"), svg: SVG },
      { entry: entry("a<b&c"), svg: SVG }
    ]);
    expect(html).toContain("<figcaption>content-placeholder-111</figcaption>");
    expect(html).toContain("<figcaption>a&lt;b&amp;c</figcaption>");
  });

  it("draws a one-color icon in its source color and puts a white one on a grey tile", () => {
    const { html } = iconSheetPage([
      { entry: entry("ring-white", { monochrome: true, color: "#FFFFFF" }), svg: MONO },
      { entry: entry("ring-orange", { monochrome: true, color: "#E4572E" }), svg: MONO },
      { entry: entry("badge", { colors: ["#fafafa", "#ffffff"] }), svg: SVG },
      { entry: entry("tile-two-tone", { colors: ["#ffffff", "#101820"] }), svg: SVG }
    ]);
    const tiles = html.split("<figure ").slice(1);
    expect(tiles[0]).toMatch(/^class="tile grey"/);
    expect(tiles[1]).toMatch(/^class="tile"/);
    expect(tiles[2]).toMatch(/^class="tile grey"/);
    expect(tiles[3]).toMatch(/^class="tile"/);
    const source = (tile: string): string => {
      const base64 = /src="data:image\/svg\+xml;base64,([^"]+)"/.exec(tile)![1]!;
      return Buffer.from(base64, "base64").toString("utf8");
    };
    expect(source(tiles[0]!)).toContain('stroke="#FFFFFF"');
    expect(source(tiles[1]!)).toContain('stroke="#E4572E"');
    expect(source(tiles[1]!)).not.toContain("currentColor");
    // An icon file without a namespace still loads as an image.
    expect(source(tiles[1]!)).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it("reads the colors from the markup when the entry names none", () => {
    const white = SVG.replace("#E4572E", "#FFF");
    const { html } = iconSheetPage([{ entry: entry("pale"), svg: white }]);
    expect(html).toContain('class="tile grey"');
  });

  it("stops at MAX_SHEETS", async () => {
    const { render, pages } = recorder();
    const sheets = await renderIconSheets(input(entries(PER_SHEET * (MAX_SHEETS + 2))), render);
    expect(pages).toHaveLength(MAX_SHEETS);
    expect(sheets.files).toHaveLength(MAX_SHEETS);
  });

  it("skips an entry whose file is missing and writes nothing for an empty set", async () => {
    const { render, pages } = recorder();
    const sheets = await renderIconSheets(
      { entries: entries(3), svgOf: (file) => (file.includes("glyph-2") ? undefined : SVG) },
      render
    );
    expect(pages[0]!.html).not.toContain(">glyph-2<");
    expect(sheets.files).toHaveLength(1);
    expect((await renderIconSheets(input([]), render)).files).toEqual([]);
  });

  it("fails open: without a browser there is no sheet and one warning", async () => {
    const sheets = await renderIconSheets(input(entries(PER_SHEET * 2)), async () => null);
    expect(sheets.files).toEqual([]);
    expect(sheets.warnings).toEqual([
      expect.objectContaining({
        code: "icon_sheet_failed",
        args: { detail: "no browser available" },
        text: expect.stringContaining("icon sheets")
      })
    ]);
  });

  it("keeps the sheets before a failing one and warns once", async () => {
    let calls = 0;
    const sheets = await renderIconSheets(input(entries(PER_SHEET * 3)), async () => {
      calls += 1;
      if (calls === 2) throw new Error("renderer timed out");
      return new Uint8Array([1]);
    });
    expect(calls).toBe(2);
    expect(sheets.files.map((file) => file.path)).toEqual(["icons-1.png"]);
    expect(sheets.warnings).toHaveLength(1);
    expect(sheets.warnings[0]).toMatchObject({
      code: "icon_sheet_failed",
      args: { detail: "renderer timed out" }
    });
  });
});

describe("the sheets of an icon set in a project", () => {
  function project(sheets: readonly string[]) {
    const root = makeTempDirSync("design-icon-sheet-project-");
    writeFileSync(path.join(root, ".mokun-chat-project.json"), "{}");
    writeFileSync(path.join(root, "DESIGN.md"), "# Northwind");
    const session = path.join(root, "chats", "sess-1");
    mkdirSync(session, { recursive: true });
    const dir = path.join(root, "design-system");
    mkdirSync(path.join(dir, "assets", "icons"), { recursive: true });
    writeFileSync(path.join(dir, "icons.json"), JSON.stringify(entries(3)));
    for (const sheet of sheets) writeFileSync(path.join(dir, sheet), "png");
    return { dir, session };
  }

  const render = (session: string): string => {
    const loaded = loadProjectDesignSystem(session)!;
    return createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded
    });
  };

  it("finds the sheets by name in sheet order and keeps icons.json a plain list", () => {
    const { dir } = project([
      "icons-10.png",
      "icons-2.png",
      "icons-1.png",
      "icons-x.png",
      "icons.png"
    ]);
    expect(readIconSheets(dir)).toEqual(["icons-1.png", "icons-2.png", "icons-10.png"]);
    expect(readDesignSystemIcons(dir)).toMatchObject({
      count: 3,
      file: "icons.json",
      sheets: ["icons-1.png", "icons-2.png", "icons-10.png"]
    });
    expect(readDesignSystemIcons(project([]).dir)).toEqual({
      count: 3,
      file: "icons.json",
      files: ["assets/icons/glyph-1.svg", "assets/icons/glyph-2.svg", "assets/icons/glyph-3.svg"]
    });
  });

  it("names the sheets in the notice, outside the image listing, and versions the notice by them", () => {
    const without = project([]);
    const base = loadProjectDesignSystem(without.session)!;
    expect(render(without.session)).not.toContain("Icon sheets:");

    const { dir, session } = project(["icons-1.png", "icons-2.png"]);
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.icons).toEqual({
      count: 3,
      file: "icons.json",
      sheets: ["icons-1.png", "icons-2.png"]
    });
    expect(loaded.files?.images ?? []).not.toContain("icons-1.png");
    expect(
      render(session)
        .split("\n")
        .filter((line) => line.startsWith("- Icon sheets:"))
    ).toEqual([
      `- Icon sheets: ${path.join(dir, "icons-1.png")}, ${path.join(dir, "icons-2.png")} — pictures of the icons with each name beneath; look at them to pick icons by look (a name often says nothing about the drawing), then inline the chosen icon's file.`
    ]);
    expect(loaded.version).not.toBe(base.version);

    // A sheet added later is a new version of the notice.
    writeFileSync(path.join(dir, "icons-3.png"), "png");
    expect(loadProjectDesignSystem(session)!.version).not.toBe(loaded.version);
  });
});
