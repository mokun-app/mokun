import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { readDesignSystem, writeDesignSystem } from "./design-system-import.js";
import { readDesignSystemFolderTheme } from "./design-system-theme-source.js";
import { readFigDesignSystem } from "./fig-design-system.js";
import { renderFigDesignSystemFiles } from "./fig-design-system-files.js";
import { decodeFigDocument, FigFileError, isFigFile, readFigFile } from "./fig-file.js";
import { decodeKiwiMessage } from "./fig-kiwi.js";
import type { KiwiValue } from "./fig-kiwi.js";
import {
  buildFigDocument,
  buildFigZip,
  encodeKiwiMessage,
  FIG_SAMPLE_MODERN,
  FIG_SAMPLE_STRUCTURE,
  realFigSchema
} from "./fixtures/figma/build-fig.js";

type Node = { [field: string]: KiwiValue };

const guid = (session: number, local: number) => ({ sessionID: session, localID: local });
const hex = (value: string, a = 1) => {
  const int = Number.parseInt(value.slice(1), 16);
  return { r: ((int >> 16) & 255) / 255, g: ((int >> 8) & 255) / 255, b: (int & 255) / 255, a };
};
const solid = (color: string, colorVar?: [number, number]): Node => ({
  type: "SOLID",
  color: hex(color),
  opacity: 1,
  visible: true,
  ...(colorVar ? { colorVar: { value: { alias: { guid: guid(...colorVar) } } } } : {})
});
let position = 0;
const node = (id: [number, number], parent: [number, number] | null, fields: Node): Node => ({
  guid: guid(...id),
  phase: "CREATED",
  ...(parent
    ? { parentIndex: { guid: guid(...parent), position: String.fromCharCode(33 + position++) } }
    : {}),
  visible: true,
  ...fields
});
const colorVariable = (
  id: [number, number],
  name: string,
  set: [number, number],
  values: Array<[[number, number], string | [number, number]]>
): Node =>
  node(id, [0, 2], {
    type: "VARIABLE",
    name,
    variableSetID: { guid: guid(...set) },
    variableResolvedType: "COLOR",
    variableDataValues: {
      entries: values.map(([mode, value]) => ({
        modeID: guid(...mode),
        variableData: {
          value:
            typeof value === "string"
              ? { colorValue: hex(value) }
              : { alias: { guid: guid(...value) } }
        }
      }))
    }
  });
const fontMeta = (style: string, weight: number) => ({
  fontMetaData: [{ key: { family: "Inter", style, postscript: "" }, fontWeight: weight }]
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const LOGO_HASH = "aa".repeat(20);

/** A design-system file the way Figma stores one: styles, variables with Light/Dark, usage. */
function acmeMessage(): Node {
  position = 0;
  const LIGHT: [number, number] = [1, 10];
  const DARK: [number, number] = [1, 11];
  const VALUE: [number, number] = [1, 20];
  const nodes: Node[] = [
    node([0, 0], null, { type: "DOCUMENT", name: "Document" }),
    node([0, 1], [0, 0], { type: "CANVAS", name: "Page 1" }),
    node([0, 2], [0, 0], { type: "CANVAS", name: "Internal Only Canvas", internalOnly: true }),
    node([1, 1], [0, 2], {
      type: "VARIABLE_SET",
      name: "Theme",
      variableSetModes: [
        { id: guid(...LIGHT), name: "Light" },
        { id: guid(...DARK), name: "Dark" }
      ]
    }),
    node([1, 2], [0, 2], {
      type: "VARIABLE_SET",
      name: "Primitives",
      variableSetModes: [{ id: guid(...VALUE), name: "Value" }]
    }),
    colorVariable([1, 30], "white", [1, 2], [[VALUE, "#FFFFFF"]]),
    colorVariable([1, 31], "gray/900", [1, 2], [[VALUE, "#111827"]]),
    colorVariable(
      [1, 40],
      "surface/page",
      [1, 1],
      [
        [LIGHT, [1, 30]],
        [DARK, [1, 31]]
      ]
    ),
    colorVariable(
      [1, 41],
      "content/primary",
      [1, 1],
      [
        [LIGHT, [1, 31]],
        [DARK, [1, 30]]
      ]
    ),
    node([1, 50], [0, 2], {
      type: "VARIABLE",
      name: "radius/card",
      variableSetID: { guid: guid(1, 2) },
      variableResolvedType: "FLOAT",
      variableScopes: ["CORNER_RADIUS"],
      variableDataValues: {
        entries: [{ modeID: guid(...VALUE), variableData: { value: { floatValue: 12 } } }]
      }
    }),
    node([2, 1], [0, 2], {
      type: "RECTANGLE",
      name: "Brand/Primary",
      styleType: "FILL",
      fillPaints: [solid("#2563EB")]
    }),
    node([2, 2], [0, 2], {
      type: "TEXT",
      name: "Heading/H1",
      styleType: "TEXT",
      fontName: { family: "Inter", style: "Bold", postscript: "" },
      fontSize: 32,
      lineHeight: { value: 40, units: "PIXELS" },
      letterSpacing: { value: -2, units: "PERCENT" }
    }),
    node([2, 3], [0, 2], {
      type: "RECTANGLE",
      name: "Elevation/Card",
      styleType: "EFFECT",
      effects: [
        {
          type: "DROP_SHADOW",
          offset: { x: 0, y: 8 },
          radius: 24,
          spread: 0,
          visible: true,
          color: hex("#000000", 0.125)
        }
      ]
    }),
    node([2, 4], [0, 2], {
      type: "FRAME",
      name: "Grid/12",
      styleType: "GRID",
      layoutGrids: [
        {
          type: "STRETCH",
          axis: "X",
          visible: true,
          numSections: 12,
          offset: 32,
          sectionSize: 0,
          gutterSize: 24,
          pattern: "STRIPES"
        }
      ]
    }),
    node([3, 1], [0, 1], {
      type: "FRAME",
      name: "Home",
      fillPaints: [solid("#FFFFFF", [1, 40])],
      stackMode: "VERTICAL",
      stackSpacing: 16,
      stackHorizontalPadding: 24,
      stackVerticalPadding: 24
    }),
    node([3, 2], [3, 1], {
      type: "TEXT",
      name: "Title",
      fillPaints: [solid("#111827", [1, 41])],
      fontName: { family: "Inter", style: "Bold", postscript: "" },
      fontSize: 32,
      inheritTextStyleID: guid(2, 2),
      textData: { characters: "Welcome", ...fontMeta("Bold", 700) }
    }),
    node([3, 6], [3, 1], {
      type: "TEXT",
      name: "Body",
      fillPaints: [solid("#111827", [1, 41])],
      fontName: { family: "Inter", style: "Regular", postscript: "" },
      fontSize: 16,
      textData: { characters: "Hello", ...fontMeta("Regular", 400) }
    }),
    node([3, 3], [3, 1], {
      type: "TEXT",
      name: "Caption",
      fillPaints: [solid("#6B7280")],
      fontName: { family: "Inter", style: "Regular", postscript: "" },
      fontSize: 12,
      textData: { characters: "Fine print", ...fontMeta("Regular", 400) }
    }),
    node([3, 4], [3, 1], {
      type: "ROUNDED_RECTANGLE",
      name: "Card",
      fillPaints: [solid("#F3F4F6")],
      strokePaints: [solid("#E5E7EB")],
      strokeWeight: 1,
      cornerRadius: 12,
      inheritEffectStyleID: guid(2, 3)
    }),
    node([3, 7], [3, 1], {
      type: "SYMBOL",
      name: "Button",
      fillPaints: [solid("#2563EB")],
      inheritFillStyleID: guid(2, 1),
      cornerRadius: 8,
      symbolDescription: "Primary action"
    }),
    node([3, 8], [3, 7], {
      type: "ROUNDED_RECTANGLE",
      name: "Logo",
      fillPaints: [
        {
          type: "IMAGE",
          opacity: 1,
          visible: true,
          image: { hash: Uint8Array.from(Buffer.from(LOGO_HASH, "hex")), name: "Acme logo" }
        }
      ]
    })
  ];
  return { type: "NODE_CHANGES", sessionID: 0, ackID: 0, nodeChanges: nodes, blobs: [] };
}

function writeAcmeFig(dir: string): string {
  const file = path.join(dir, "acme.fig");
  writeFileSync(
    file,
    buildFigZip(buildFigDocument(acmeMessage()), {
      meta: { file_name: "Acme UI" },
      thumbnail: PNG,
      images: { [LOGO_HASH]: PNG }
    })
  );
  return file;
}

const text = (files: Map<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(files.get(name));

describe("fig-kiwi", () => {
  it("decodes what the real Figma schema encodes", () => {
    const { schema } = realFigSchema();
    const message = acmeMessage();
    const decoded = decodeKiwiMessage(schema, encodeKiwiMessage(schema, message));
    const nodes = decoded.nodeChanges as Node[];
    expect(nodes).toHaveLength((message.nodeChanges as Node[]).length);
    expect(nodes[13]).toMatchObject({ name: "Grid/12", styleType: "GRID" });
    expect((nodes[11]!.lineHeight as Node).units).toBe("PIXELS");
  });
});

describe("fig-file", () => {
  it("reads real Figma files: ZIP containers with deflate and zstd chunks", async () => {
    for (const sample of [FIG_SAMPLE_STRUCTURE, FIG_SAMPLE_MODERN]) {
      expect(await isFigFile(sample)).toBe(true);
      const fig = await readFigFile(sample);
      const nodes = fig.message.nodeChanges as Node[];
      expect(nodes.some((entry) => entry.type === "DOCUMENT")).toBe(true);
      expect(nodes.some((entry) => entry.type === "SYMBOL")).toBe(true);
    }
    const structure = await readFigFile(FIG_SAMPLE_STRUCTURE);
    expect(structure.version).toBe(48);
    expect(structure.images.size).toBe(3);
    expect(structure.thumbnail?.subarray(0, 4)).toEqual(PNG.subarray(0, 4));
  });

  it("reads a bare fig-kiwi document and refuses damaged ones", () => {
    for (const compression of ["zstd", "deflate"] as const) {
      const bytes = buildFigDocument(acmeMessage(), { compression });
      const { message } = decodeFigDocument(bytes);
      expect((message.nodeChanges as Node[])[0]).toMatchObject({ type: "DOCUMENT" });
      expect(() => decodeFigDocument(bytes.subarray(0, 40))).toThrow(FigFileError);
    }
  });

  it("does not take a plain ZIP or text file for a .fig", async () => {
    const dir = makeTempDirSync();
    const zip = path.join(dir, "system.zip");
    writeFileSync(zip, zipSync({ "README.md": new TextEncoder().encode("# System\n") }));
    writeFileSync(path.join(dir, "a.fig"), "not a figma file");
    expect(await isFigFile(zip)).toBe(false);
    expect(await isFigFile(path.join(dir, "a.fig"))).toBe(false);
  });
});

describe("fig design system", () => {
  it("reads styles, variables with modes and usage-derived roles", async () => {
    const dir = makeTempDirSync();
    const fig = await readFigFile(writeAcmeFig(dir));
    const system = readFigDesignSystem(fig, "acme");
    expect(system.title).toBe("Acme UI");
    expect(system.modes.map((mode) => mode.name)).toEqual(["Light", "Dark"]);
    expect(system.roles.bg?.value).toBe("var(--surface-page)");
    expect(system.roles.fg?.value).toBe("var(--content-primary)");
    expect(system.roles.muted?.value).toBe("#6B7280");
    expect(system.roles.surface?.value).toBe("#F3F4F6");
    expect(system.roles.border?.value).toBe("#E5E7EB");
    expect(system.roles.accent?.value).toBe("var(--brand-primary)");
    expect(system.roles["accent-on"]?.value).toBe("var(--surface-page)");
    expect(system.components).toEqual([
      { name: "Button", page: "Page 1", description: "Primary action", variants: 0 }
    ]);
    expect(system.textStyles[0]).toMatchObject({
      name: "Heading/H1",
      weight: 700,
      lineHeight: "40px",
      letterSpacing: "-0.02em",
      uses: 1
    });
    expect(system.grid).toEqual({ columns: 12, gutter: 24, margin: 32 });
    expect(system.images).toHaveLength(1);
    expect(system.images[0]).toMatchObject({ name: "Acme logo", inComponent: true });
  });

  it("writes the shared token schema the theme reader reads, dark mode included", async () => {
    const dir = makeTempDirSync();
    const fig = await readFigFile(writeAcmeFig(dir));
    const { files, warnings } = renderFigDesignSystemFiles(readFigDesignSystem(fig, "acme"));
    const css = text(files, "tokens.css");
    expect(css).toContain("--surface-page: var(--white);");
    expect(css).toContain("--radius-card: 12px;");
    expect(css).toContain("--radius-md: var(--radius-card);");
    expect(css).toContain('--text-heading-h1: 700 32px/40px "Inter", system-ui, sans-serif;');
    expect(css).toContain("--shadow-elevation-card: 0px 8px 24px 0px rgba(0, 0, 0, 0.13);");
    expect(css).toContain("--grid-columns: 12;");
    expect(css).toContain("--chart-1: var(--brand-primary);");
    expect(css).toContain(
      '@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {'
    );
    expect(css).toContain(':root[data-theme="dark"] {\n  --surface-page: var(--gray-900);');
    expect([...files.keys()]).toEqual(
      expect.arrayContaining(["assets/logos/acme-logo.png", "preview/thumbnail.png", "README.md"])
    );
    expect(warnings).toEqual([
      expect.objectContaining({
        code: "figma_fonts_missing",
        args: { families: expect.stringContaining("Inter") }
      })
    ]);
    expect(warnings[0]?.text).toContain("Inter");

    const root = path.join(dir, "library");
    writeDesignSystem({ markdown: "# Acme UI\n", files }, root);
    const theme = readDesignSystemFolderTheme(root);
    expect(theme?.source).toBe("design-system/tokens.css");
    expect(theme?.palettes[0]).toMatchObject({ bg: "#FFFFFF", fg: "#111827", accent: "#2563EB" });
    expect(theme?.palettes[1]).toMatchObject({ bg: "#111827", fg: "#FFFFFF" });
    expect(theme?.fonts.body).toBe('"Inter", system-ui, sans-serif');
    expect(theme?.radii.md).toBe("12px");
  });

  it("imports a .fig into the library layout through the one importer", async () => {
    const dir = makeTempDirSync();
    const result = await readDesignSystem(writeAcmeFig(dir));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.system).toMatchObject({ title: "Acme UI", layout: "files" });
    expect(result.system.tokens).toBeGreaterThan(5);
    expect(result.system.swatches[0]).toBe("#2563EB");
    expect(result.system.markdown).toContain("`--bg` → `var(--surface-page)`");
    expect(result.system.markdown).toContain("| Token | Light | Dark | Usage |");

    const real = await readDesignSystem(FIG_SAMPLE_STRUCTURE);
    expect(real.ok && real.system.files.has("tokens.css")).toBe(true);
  });
});
