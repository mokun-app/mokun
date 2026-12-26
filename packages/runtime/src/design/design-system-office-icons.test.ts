import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AmbientInputStore } from "../agent/context-epoch/ambient-inputs.js";
import { createDesignSystemContextSource } from "../agent/context-epoch/sources/design-system.js";
import { setQuickLookForTest } from "../tools/document/quicklook-render.js";
import type { DesignPackCatalog } from "./design-pack.js";
import { applyLibraryDesignSystem, importDesignSystemToLibrary } from "./design-system-library.js";
import { setIconSheetRendererForTest } from "./design-system-icon-sheet.js";
import { readOfficeImport } from "./design-system-office.js";
import { prepareIconSvg } from "./design-system-office-icons-svg.js";
import {
  buildSampleTemplate,
  iconPicture,
  paintedGroup,
  SAMPLE_PNG,
  type SampleMedia,
  type SampleTemplate
} from "./fixtures/office/build-template.js";
import { parseIconIndex, type IconEntry } from "./design-system-icons.js";
import { loadProjectDesignSystem } from "./project-design-system.js";

const PACK: DesignPackCatalog = {
  available: true,
  outputTypes: [],
  defaultOutputType: "auto",
  templates: [],
  designSystems: []
};

const svg = (body: string, prologue = ""): string =>
  `${prologue}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`;

const COMPASS = svg(
  '<circle cx="12" cy="12" r="9" fill="none" stroke="#E4572E" stroke-width="2"/><path d="M9 15l2-6 4 0z" fill="#e4572e"/>'
);
const TICK = svg('<path d="M5 12l4 4 10-10" style="fill:none;stroke:#101820;stroke-width:2"/>');
const BELL = svg('<path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z"/>');
const LEAF = svg(
  '<style type="text/css"><![CDATA[.leaf{fill:#76B041}]]></style><path class="leaf" d="M4 20C4 8 12 4 20 4c0 8-4 16-16 16z"/>',
  '<?xml version="1.0" encoding="UTF-8"?>\n<!-- exported -->\n'
);
const DUO = svg(
  '<rect width="10" height="10" fill="#E4572E"/><rect x="12" width="10" height="10" fill="#17BEBB"/>'
);
const GRADIENT = svg(
  '<defs><linearGradient id="g"><stop offset="0" stop-color="#E4572E"/><stop offset="1" stop-color="#17BEBB"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/>'
);
const MARK = svg('<circle cx="12" cy="12" r="6" fill="#17BEBB"/>');
const BAR = svg('<path d="M0 0h2v9H0z" fill="#101820"/>');
const STAR = svg('<path d="M12 2l3 7h7l-6 5 2 8-6-4-6 4 2-8-6-5h7z" fill="#17BEBB"/>');
const SKYLINE = svg('<path d="M0 20h24V8l-6 4V4l-6 6V2l-6 8v10z" fill="#2E282A"/>');
const SCRIPTED = svg('<script>alert(1)</script><path d="M0 0h4v4z" fill="#E4572E"/>');
const TRACKER = svg('<image href="https://tracker.example.net/p.png" width="4" height="4"/>');

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A part's media for one SVG with its PNG fallback; the ids are `<id>` and `<id>p`. */
function pair(id: string, file: string, markup: string): SampleMedia[] {
  return [
    { id, file: `${file}.svg`, bytes: bytes(markup) },
    { id: `${id}p`, file: `${file}.png`, bytes: SAMPLE_PNG }
  ];
}

const SMALL = 288_000;
const at = (x: number, size = SMALL) => ({ x, y: 400_000, cx: size, cy: size });
const picture = (id: string, name: string, x: number, options: Record<string, unknown> = {}) =>
  iconPicture({ name, svgId: id, pngId: `${id}p`, box: at(x), ...options });

const TEMPLATE: SampleTemplate = {
  title: "Northwind Sample",
  masters: [
    {
      placeholders: [],
      layouts: [
        {
          name: "Title Slide",
          placeholders: [],
          // The template's own mark: small and vector, but chrome, not an icon.
          media: pair("rId10", "mark", MARK),
          shapes: picture("rId10", "Layout mark", 100_000, { descr: "Company mark" })
        },
        {
          name: "Content",
          placeholders: [],
          media: pair("rId10", "skyline", SKYLINE),
          shapes: iconPicture({
            name: "Skyline picture",
            svgId: "rId10",
            pngId: "rId10p",
            box: at(1_500_000, 4_000_000)
          })
        }
      ]
    }
  ],
  slides: [
    {
      layout: 1,
      media: [
        ...pair("rId10", "compass", COMPASS),
        ...pair("rId11", "bell", BELL),
        ...pair("rId12", "scripted", SCRIPTED),
        ...pair("rId13", "tracker", TRACKER),
        { id: "rId14", file: "dot.png", bytes: SAMPLE_PNG },
        ...pair("rId15", "hidden-shape", STAR),
        ...pair("rId16", "swirl", GRADIENT),
        // The layout's mark again, under another media part: still chrome.
        ...pair("rId17", "mark-again", MARK),
        ...pair("rId18", "tick", TICK),
        ...pair("rId19", "bar", BAR),
        ...pair("rId20", "leaf", LEAF),
        ...pair("rId21", "duo", DUO)
      ],
      shapes:
        picture("rId10", "Graphic 6", 500_000, { descr: "Compass outline" }) +
        picture("rId11", "Graphic 7", 900_000, { descr: "Alarm bell" }) +
        picture("rId12", "Graphic 8", 1_300_000, { descr: "Tracker script" }) +
        picture("rId13", "Graphic 10", 1_700_000, { descr: "Pixel beacon" }) +
        iconPicture({ name: "Dot", descr: "Plain dot", pngId: "rId14", box: at(2_100_000) }) +
        picture("rId15", "Graphic 11", 2_500_000, { descr: "Shape hidden", hiddenShape: true }) +
        picture("rId16", "Graphic 12", 2_900_000, { descr: "Gradient swirl" }) +
        picture("rId17", "Graphic 14", 3_300_000, { descr: "Mark on a slide" }) +
        picture("rId20", "Graphic 3", 3_700_000, { descr: "Brand leaf" }) +
        picture("rId21", "Graphic 5", 4_100_000, { descr: "Two tone mark" }) +
        // 3 000 000 EMU in its own space, shrunk to 300 000 by the group.
        paintedGroup(
          { x: 4_500_000, y: 400_000, cx: 300_000, cy: 300_000 },
          { cx: 3_000_000, cy: 3_000_000 },
          iconPicture({
            name: "Graphic 2",
            title: "Tick",
            svgId: "rId18",
            pngId: "rId18p",
            box: { x: 0, y: 0, cx: 3_000_000, cy: 3_000_000 }
          })
        ) +
        // 200 000 EMU in its own space, grown to 4 000 000 by the group.
        paintedGroup(
          { x: 5_000_000, y: 400_000, cx: 4_000_000, cy: 4_000_000 },
          { cx: 200_000, cy: 200_000 },
          iconPicture({
            name: "Graphic 4",
            descr: "Tall bar",
            svgId: "rId19",
            pngId: "rId19p",
            box: { x: 0, y: 0, cx: 200_000, cy: 200_000 }
          })
        )
    },
    {
      layout: 1,
      hidden: true,
      media: pair("rId10", "star", STAR),
      shapes: picture("rId10", "Graphic 13", 500_000, { descr: "Hidden slide star" })
    },
    {
      layout: 2,
      media: [...pair("rId10", "compass-again", COMPASS), ...pair("rId11", "bell-again", BELL)],
      shapes:
        picture("rId10", "Graphic 6", 500_000, { descr: "Navigation compass" }) +
        picture("rId11", "Graphic 9", 900_000)
    }
  ]
};

function templateFile(template: SampleTemplate = TEMPLATE): string {
  const file = path.join(makeTempDirSync("design-icons-"), "northwind.potx");
  writeFileSync(file, buildSampleTemplate(template));
  return file;
}

const SHEET_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

beforeEach(() => {
  vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
  setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
  setIconSheetRendererForTest(async () => SHEET_BYTES);
});
afterEach(() => {
  vi.unstubAllEnvs();
  setQuickLookForTest(null);
  setIconSheetRendererForTest(null);
});

const text = (files: Map<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(files.get(name));

describe("the icon set of a PowerPoint template", () => {
  it("lists the small vector pictures of shown slides by name, most used first", async () => {
    const imported = await readOfficeImport(templateFile());
    const index = parseIconIndex(JSON.parse(text(imported.files, "icons.json")));
    expect(index.map((icon) => [icon.name, icon.uses])).toEqual([
      ["alarm-bell", 2],
      ["compass-outline", 2],
      ["brand-leaf", 1],
      ["gradient-swirl", 1],
      ["tick", 1],
      ["two-tone-mark", 1]
    ]);
    expect(index.find((icon) => icon.name === "compass-outline")).toEqual({
      name: "compass-outline",
      file: "assets/icons/compass-outline.svg",
      label: "Compass outline",
      aliases: ["Navigation compass"],
      monochrome: true,
      color: "#E4572E",
      colorToken: "accent",
      uses: 2,
      parts: ["slide-1", "slide-3"]
    });
  });

  it("keeps the other pictures out: large vectors, plain rasters, hidden shapes and slides, groups that scale past the limit", async () => {
    const imported = await readOfficeImport(templateFile());
    const names = [...imported.files.keys()].filter((name) => name.startsWith("assets/icons/"));
    expect([...names].sort()).toEqual(
      [
        "alarm-bell",
        "brand-leaf",
        "compass-outline",
        "gradient-swirl",
        "tick",
        "two-tone-mark"
      ].map((name) => `assets/icons/${name}.svg`)
    );
    const json = text(imported.files, "icons.json");
    for (const absent of [
      "Skyline",
      "Plain dot",
      "Shape hidden",
      "Hidden slide star",
      "Tall bar",
      "Layout mark",
      "Company mark",
      "Mark on a slide"
    ]) {
      expect(json).not.toContain(absent);
    }
  });

  it("gives one file to a drawing named twice, whichever media part carries it, and prefers described names", async () => {
    const imported = await readOfficeImport(templateFile());
    const index = parseIconIndex(JSON.parse(text(imported.files, "icons.json")));
    const bell = index.find((icon) => icon.name === "alarm-bell")!;
    // "Graphic 9" is a shape name; the alt text "Alarm bell" outranks it and the shape name is dropped.
    expect(bell).toMatchObject({ aliases: [], parts: ["slide-1", "slide-3"] });
    expect(index.filter((icon) => icon.file.includes("compass"))).toHaveLength(1);
  });

  it("rewrites a one-color icon to currentColor and names the token that holds its color", async () => {
    const imported = await readOfficeImport(templateFile());
    const index = parseIconIndex(JSON.parse(text(imported.files, "icons.json")));
    const compass = text(imported.files, "assets/icons/compass-outline.svg");
    expect(compass).toContain('stroke="currentColor"');
    expect(compass).toContain('fill="currentColor"');
    expect(compass.toLowerCase()).not.toContain("#e4572e");
    // The `style` attribute is rewritten too.
    const tick = text(imported.files, "assets/icons/tick.svg");
    expect(tick).toContain("fill:none;stroke:currentColor");
    expect(index.find((icon) => icon.name === "tick")).toMatchObject({
      color: "#101820",
      colorToken: "fg"
    });
    // Style blocks become style attributes: nothing of the file's CSS reaches the page.
    const leaf = text(imported.files, "assets/icons/brand-leaf.svg");
    expect(leaf).not.toMatch(/<style|class=|<\?xml|<!--/);
    expect(leaf).toContain("fill:currentColor");
    expect(index.find((icon) => icon.name === "brand-leaf")).toMatchObject({
      color: "#76B041",
      colorToken: "accent-4"
    });
    // No paint at all is black: the root carries the fill.
    const bell = text(imported.files, "assets/icons/alarm-bell.svg");
    expect(bell).toMatch(/^<svg [^>]*fill="currentColor"/);
    expect(index.find((icon) => icon.name === "alarm-bell")).toMatchObject({
      monochrome: true,
      color: "#000000"
    });
  });

  it("keeps a two-color or gradient icon as it is", async () => {
    const imported = await readOfficeImport(templateFile());
    const index = parseIconIndex(JSON.parse(text(imported.files, "icons.json")));
    for (const [name, original] of [
      ["two-tone-mark", DUO],
      ["gradient-swirl", GRADIENT]
    ] as const) {
      // Written one element per line; only whitespace differs from the source.
      const written = text(imported.files, `assets/icons/${name}.svg`);
      expect(written.split("\n").length).toBeGreaterThan(3);
      expect(written.replace(/\s+/g, "")).toBe(original.replace(/\s+/g, ""));
      const entry = index.find((icon) => icon.name === name)!;
      expect(entry.monochrome).toBe(false);
      expect(entry.color).toBeUndefined();
    }
  });

  it("leaves out an SVG with a script or an external reference and says so", async () => {
    const imported = await readOfficeImport(templateFile());
    const files = [...imported.files.keys()].join("\n");
    expect(files).not.toContain("tracker");
    expect(files).not.toContain("scripted");
    expect(text(imported.files, "icons.json")).not.toContain("Tracker script");
    expect(imported.warnings).toContainEqual({
      code: "icons_unsafe",
      args: { count: 2 },
      text: expect.stringMatching(/^2 small SVG pictures were left out of the icon set/)
    });
  });

  it("adds the icon contact sheets beside icons.json, or one warning when none can be drawn", async () => {
    const sheets: string[] = [];
    const imported = await readOfficeImport(templateFile(), {
      renderIconSheet: async (html) => {
        sheets.push(html);
        return SHEET_BYTES;
      }
    });
    expect(imported.files.get("icons-1.png")).toBe(SHEET_BYTES);
    expect(sheets).toHaveLength(1);
    // Every icon of the set sits on the sheet under its name.
    for (const icon of parseIconIndex(JSON.parse(text(imported.files, "icons.json")))) {
      expect(sheets[0]).toContain(`<figcaption>${icon.name}</figcaption>`);
    }
    expect(imported.warnings.some((warning) => warning.code === "icon_sheet_failed")).toBe(false);

    const without = await readOfficeImport(templateFile(), { renderIconSheet: async () => null });
    expect([...without.files.keys()].some((name) => /^icons-\d+\.png$/.test(name))).toBe(false);
    expect(without.files.has("icons.json")).toBe(true);
    expect(without.warnings.filter((warning) => warning.code === "icon_sheet_failed")).toHaveLength(
      1
    );
  });

  it("keeps a layout's picture an asset, even where a slide repeats the drawing", async () => {
    const imported = await readOfficeImport(templateFile());
    const assets = [...imported.files.keys()].filter((name) => name.startsWith("assets/"));
    // The layout's mark and the large vector stay assets with their fallbacks; no slide picture is one.
    expect(assets.filter((name) => !name.startsWith("assets/icons/"))).toEqual([
      "assets/layout-01-layout-mark.svg",
      "assets/layout-01-layout-mark-2.png",
      "assets/layout-02-skyline-picture.svg",
      "assets/layout-02-skyline-picture-2.png"
    ]);
    expect(assets.some((name) => name.endsWith(".png") && name.startsWith("assets/icons/"))).toBe(
      false
    );
  });

  it("describes the icons in the README", async () => {
    const imported = await readOfficeImport(templateFile());
    const readme = text(imported.files, "README.md");
    expect(readme).toContain("## Icons");
    expect(readme).toContain("6 icons");
    expect(readme).toContain("`icons.json`");
    expect(readme).toContain("4 of them are drawn in one color and use `currentColor`");
    expect(readme).toContain("mask-image");
  });

  it("writes no icon files and no section for a template without vector pictures", async () => {
    const imported = await readOfficeImport(
      templateFile({
        masters: [{ placeholders: [], layouts: [{ name: "Blank", placeholders: [] }] }]
      })
    );
    expect(imported.files.has("icons.json")).toBe(false);
    expect(text(imported.files, "README.md")).not.toContain("## Icons");
  });

  it("carries the icons through the library into a project, and the project notice counts them in one line", async () => {
    const libraryDir = path.join(makeTempDirSync("design-icons-library-"), "design-systems");
    const result = await importDesignSystemToLibrary(templateFile(), libraryDir, PACK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const project = makeTempDirSync("design-icons-project-");
    writeFileSync(path.join(project, ".mokun-chat-project.json"), "{}");
    const session = path.join(project, "chats", "sess-1");
    mkdirSync(session, { recursive: true });
    expect(applyLibraryDesignSystem(libraryDir, result.system.id, project)).toBe(
      "Northwind Sample"
    );
    const dir = path.join(project, "design-system");
    expect(existsSync(path.join(dir, "assets", "icons", "compass-outline.svg"))).toBe(true);
    expect(readFileSync(path.join(dir, "assets", "icons", "tick.svg"), "utf8")).toContain(
      "currentColor"
    );

    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.icons).toEqual({ count: 6, file: "icons.json", sheets: ["icons-1.png"] });
    expect(loaded.files?.images).not.toContain("icons-1.png");
    expect(loaded.files?.images.some((image) => image.startsWith("assets/icons/"))).toBe(false);
    const render = (value: typeof loaded) =>
      createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
        present: true,
        ...value
      });
    const lines = render(loaded)
      .split("\n")
      .filter((line) => line.startsWith("- Icons:"));
    expect(lines).toEqual([
      `- Icons: 6, listed by name in ${path.join(dir, "icons.json")} — use them before any other icon; inline the SVG, and a one-color icon takes the page's \`color\`.`
    ]);
    expect(render(loaded)).toContain(`- Icon sheets: ${path.join(dir, "icons-1.png")} — `);
    expect(render(loaded)).not.toContain("assets/icons/compass-outline.svg");

    // The version follows the icon set, not the notice's wording.
    const same = loadProjectDesignSystem(session)!;
    expect(same.version).toBe(loaded.version);
    const entries = JSON.parse(readFileSync(path.join(dir, "icons.json"), "utf8")) as IconEntry[];
    writeFileSync(path.join(dir, "icons.json"), JSON.stringify(entries.slice(1)));
    expect(loadProjectDesignSystem(session)!.version).not.toBe(loaded.version);
  });
});

describe("prepareIconSvg", () => {
  const prepare = (markup: string) => prepareIconSvg(bytes(markup));

  it("reads hex, short hex, rgb() and black / white as colors and inherits paint from groups", () => {
    expect(prepare(svg('<g fill="#abc"><path d="M0 0h4v4z"/></g>'))).toMatchObject({
      monochrome: true,
      color: "AABBCC"
    });
    expect(
      prepare(svg('<path d="M0 0h4v4z" fill="rgb(16, 24, 32)" stroke="#101820"/>'))
    ).toMatchObject({ monochrome: true, color: "101820" });
    expect(prepare(svg('<path d="M0 0h4v4z" fill="white"/>'))).toMatchObject({ color: "FFFFFF" });
    const mixed = prepare(
      svg('<g fill="#101820"><path d="M0 0h4v4z"/><path d="M5 5h4v4z" fill="#fff"/></g>')
    );
    expect(mixed?.monochrome).toBe(false);
  });

  it("counts the default black fill as a second color beside an explicit one", () => {
    const result = prepare(svg('<path d="M0 0h4v4z" fill="#E4572E"/><path d="M5 5h4v4z"/>'));
    expect(result?.monochrome).toBe(false);
  });

  it("ignores shapes that are only clip paths or definitions", () => {
    const result = prepare(
      svg(
        '<defs><clipPath id="c"><rect width="9" height="9" fill="#17BEBB"/></clipPath></defs><path d="M0 0h4v4z" fill="#E4572E" clip-path="url(#c)"/>'
      )
    );
    expect(result).toMatchObject({ monochrome: true, color: "E4572E" });
  });

  it("keeps an icon that is already currentColor, untinted by a rewrite", () => {
    const result = prepare(svg('<path d="M0 0h4v4z" fill="currentColor"/>'));
    expect(result).toMatchObject({ monochrome: true });
    expect(result?.color).toBeUndefined();
  });

  it("does not follow paint it cannot read", () => {
    for (const body of [
      '<path d="M0 0h4v4z" fill="rebeccapurple"/>',
      '<use href="#a"/><path id="a" d="M0 0h4v4z" fill="#E4572E"/>',
      '<path d="M0 0h4v4z" fill="#E4572E" filter="url(#f)"/><filter id="f"><feGaussianBlur stdDeviation="1"/></filter>'
    ]) {
      expect(prepare(svg(body))?.monochrome).toBe(false);
    }
  });

  it("rejects what cannot be made safe", () => {
    for (const markup of [
      svg('<path d="M0 0h4v4z" onclick="alert(1)"/>'),
      svg('<foreignObject width="4" height="4"><div>x</div></foreignObject>'),
      svg('<a href="https://example.net"><path d="M0 0h4v4z"/></a>'),
      svg('<path d="M0 0h4v4z" fill="url(https://example.net/x.svg#a)"/>'),
      svg('<style>@import url(https://example.net/x.css);</style><path d="M0 0h4v4z"/>'),
      svg('<style>svg path{fill:red}</style><path d="M0 0h4v4z"/>'),
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h4v4z"/></svg>',
      "<html><body>not an svg</body></html>",
      "not xml at all"
    ]) {
      expect(prepare(markup)).toBeNull();
    }
    expect(prepareIconSvg(new Uint8Array(300_000))).toBeNull();
  });

  it("accepts a plain DOCTYPE and drops the prologue", () => {
    const result = prepare(
      `<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${svg('<path d="M0 0h4v4z" fill="#E4572E"/>')}`
    );
    expect(result?.markup.startsWith("<svg ")).toBe(true);
  });
});

describe("one icon in several colors", () => {
  const tinted = (fill: string) =>
    svg(`<path d="M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0z" fill="${fill}"/>`);
  const template: SampleTemplate = {
    title: "Fjord Sample",
    masters: [{ placeholders: [], layouts: [{ name: "Content", placeholders: [] }] }],
    slides: [
      {
        layout: 1,
        media: [
          ...pair("rId10", "dot-warm", tinted("#E4572E")),
          ...pair("rId11", "dot-light", tinted("#FFFFFF")),
          ...pair("rId12", "dot-warm-again", tinted("#E4572E"))
        ],
        shapes:
          picture("rId10", "Graphic 1", 500_000, { descr: "Öffnen Häkchen" }) +
          picture("rId11", "Graphic 2", 900_000, { descr: "Öffnen Häkchen" }) +
          picture("rId12", "Graphic 3", 1_300_000, { descr: "Öffnen Häkchen" })
      }
    ]
  };

  it("is one file once tinted, keeping every source color, most used first", async () => {
    const imported = await readOfficeImport(templateFile(template));
    const index = parseIconIndex(JSON.parse(text(imported.files, "icons.json")));
    expect(index).toHaveLength(1);
    expect(index[0]).toMatchObject({
      name: "offnen-hakchen",
      label: "Öffnen Häkchen",
      monochrome: true,
      color: "#E4572E",
      colors: ["#E4572E", "#FFFFFF"],
      uses: 3
    });
    expect([...imported.files.keys()].filter((name) => name.startsWith("assets/icons/"))).toEqual([
      "assets/icons/offnen-hakchen.svg"
    ]);
  });
});
