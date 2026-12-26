import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { setQuickLookForTest } from "../tools/document/quicklook-render.js";
import { readDesignSystem, writeDesignSystem } from "./design-system-import.js";
import { ensureDesignSystemFonts } from "./design-system-fonts.js";
import { type FontFetch } from "./design-system-font-download.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { parseDesignTokens } from "./design-system-tokens.js";
import { buildSlideDeck } from "./fixtures/office/build-slide-deck.js";
import { SAMPLE_PNG } from "./fixtures/office/build-template.js";
import { bodyRuns, fntdata, fontDeck, heading, latin } from "./fixtures/office/font-deck.js";
import { loadProjectDesignSystem } from "./project-design-system.js";

const CALIBRI_PANOSE = "020F0502020204030204";
const LORA = latin("Lora", 'pitchFamily="18"');

const fakeRender: RenderDeckPages = async (_deck, pages) =>
  new Map(
    Array.from({ length: pages }, (_, index): [number, Uint8Array] => [index + 1, SAMPLE_PNG])
  );

beforeEach(() => {
  vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
  setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  setQuickLookForTest(null);
});

/** A company-style deck: a proprietary heading family, Calibri body text, an open family set on many runs. */
const COMPANY = fontDeck({
  major: latin("Fjord Grotesk Pro"),
  minor: latin("Calibri", `panose="${CALIBRI_PANOSE}"`),
  slides: [
    heading("Quarterly review") +
      bodyRuns([
        ...Array.from({ length: 6 }, () => ({ text: "Set in the open family", latin: LORA })),
        { text: "inherited" }
      ])
  ],
  embedded: [{ family: "Brand Script", slots: { regular: fntdata({ fsType: 0x0002 }) } }]
});

/** The same deck whose heading family travels inside the package, installable. */
const EMBEDDED = fontDeck({
  major: latin("Brand Sans"),
  minor: latin("Calibri", `panose="${CALIBRI_PANOSE}"`),
  slides: [heading("Quarterly review")],
  embedded: [
    {
      family: "Brand Sans",
      slots: {
        regular: fntdata({ fsType: 0 }),
        bold: fntdata({ fsType: 0, bold: true }),
        italic: fntdata({ fsType: 0 })
      }
    }
  ]
});

function deckFile(spec: Parameters<typeof buildSlideDeck>[0]): string {
  const file = path.join(makeTempDirSync("design-office-fonts-"), "company.pptx");
  writeFileSync(file, buildSlideDeck(spec));
  return file;
}

async function imported(spec: Parameters<typeof buildSlideDeck>[0]) {
  const { readOfficeImport } = await import("./design-system-office.js");
  return readOfficeImport(deckFile(spec), { render: fakeRender });
}

const text = (files: Map<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(files.get(name));

describe("fonts of an imported PowerPoint template", () => {
  it("makes the theme fonts and the open family the slides use tokens, ending in the generic family", async () => {
    const { files, warnings } = await imported(COMPANY);
    const tokens = parseDesignTokens(JSON.parse(text(files, "tokens.json")));
    expect(Object.fromEntries(tokens!.type!.families)).toEqual({
      "font-display": '"Fjord Grotesk Pro", sans-serif',
      "font-body": '"Calibri", "Carlito", "Lora", sans-serif'
    });
    expect(tokens!.type!.fonts.map((font) => font.family)).toEqual([
      "Fjord Grotesk Pro",
      "Calibri",
      "Lora"
    ]);
    expect(tokens!.type!.fonts.every((font) => font.file === "")).toBe(true);
    // The restricted embedded font gets no file; the warning names it.
    expect([...files.keys()].some((name) => name.startsWith("fonts/"))).toBe(false);
    expect(warnings.map((warning) => [warning.code, warning.args])).toEqual([
      ["font_embedding_restricted", { family: "Brand Script" }]
    ]);
  });

  it("says in the README which families are bundled, stood in for, named only or withheld", async () => {
    const readme = text((await imported(COMPANY)).files, "README.md");
    expect(readme).toContain(
      "The theme uses Fjord Grotesk Pro (headings) and Calibri (body text)."
    );
    expect(readme).toContain(
      "The slides also set Lora widely for body text, so it follows Calibri in the `--font-body` stack."
    );
    expect(readme).toContain("- **Open stand-ins:** Calibri → Carlito");
    expect(readme).toContain("- **Referenced by name only:** Fjord Grotesk Pro, Lora");
    expect(readme).toContain("`src: local()`");
    expect(readme).toContain("- **Embedded, not extracted:** Brand Script");
    expect(readme).not.toContain("Fonts are not bundled");
    expect(readme).not.toContain("- **Bundled:**");
  });

  it("extracts installable embedded fonts, declares them in tokens.css and lists them in the notice", async () => {
    const root = makeTempDirSync("design-office-fonts-project-");
    const read = await readDesignSystem(deckFile(EMBEDDED));
    if (!read.ok) throw new Error(read.error);
    expect(
      [...read.system.files.keys()].filter((name) => name.startsWith("fonts/")).sort()
    ).toEqual([
      "fonts/brand-sans-bold.ttf",
      "fonts/brand-sans-italic.ttf",
      "fonts/brand-sans-regular.ttf"
    ]);
    expect(read.system.markdown).toContain("- **Bundled:** Brand Sans");
    expect(read.system.markdown).toContain("- **Open stand-ins:** Calibri → Carlito");
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    const session = path.join(root, "chats", "sess-1");
    mkdirSync(session, { recursive: true });
    writeDesignSystem(read.system, root);
    const css = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(css).toContain(
      '@font-face{font-family:"Brand Sans";src:url("fonts/brand-sans-regular.ttf") format("truetype");font-weight:400;font-style:normal;font-display:swap}'
    );
    expect(css).toContain(
      'url("fonts/brand-sans-bold.ttf") format("truetype");font-weight:700;font-style:normal;'
    );
    expect(css).toContain(
      'url("fonts/brand-sans-italic.ttf") format("truetype");font-weight:400;font-style:italic;'
    );
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.files!.fonts).toEqual([
      { file: "fonts/brand-sans-bold.ttf", family: "Brand Sans" },
      { file: "fonts/brand-sans-italic.ttf", family: "Brand Sans" },
      { file: "fonts/brand-sans-regular.ttf", family: "Brand Sans" }
    ]);
    expect(loaded.tokens!.families).toEqual({ display: "Brand Sans", body: "Calibri" });
  });

  it("lets the font owner fetch the stand-in and the open family and reference the rest as installed", async () => {
    const root = makeTempDirSync("design-office-fonts-project-");
    const read = await readDesignSystem(deckFile(COMPANY));
    if (!read.ok) throw new Error(read.error);
    writeDesignSystem(read.system, root);
    const log: string[] = [];
    const served = new Set(["Carlito", "Lora"]);
    const fetchFn: FontFetch = async (url) => {
      log.push(url);
      const family = /family=([^:&]+)/.exec(url)?.[1]?.replace(/\+/g, " ");
      const body = (content: string, status = 200) => ({
        ok: status === 200,
        status,
        text: async () => content,
        arrayBuffer: async () => new TextEncoder().encode(content).buffer as ArrayBuffer
      });
      if (url.startsWith("https://fonts.gstatic.com/")) return body("WOFF2");
      return family && served.has(family) && url.includes("wght@100..900")
        ? body(
            `@font-face{font-family:'${family}';font-weight:100 900;src:url(https://fonts.gstatic.com/s/${family.toLowerCase()}/v1/latin.woff2) format('woff2')}`
          )
        : body("", 400);
    };
    const cacheDir = makeTempDirSync("design-office-fonts-cache-");
    const result = await ensureDesignSystemFonts(root, { fetch: fetchFn, cacheDir });
    expect(result).toEqual({ added: ["Carlito", "Lora"], unavailable: ["Fjord Grotesk Pro"] });
    // Calibri has a counterpart: Google is asked for Carlito, never for Calibri.
    expect(log.some((url) => url.includes("family=Calibri"))).toBe(false);
    expect(readdirSync(path.join(root, "design-system", "fonts")).sort()).toEqual([
      "carlito-1.woff2",
      "lora-1.woff2"
    ]);
    const css = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(css).toContain(
      '@font-face{font-family:"Fjord Grotesk Pro";font-style:normal;font-weight:400;src:local("Fjord Grotesk Pro")'
    );
    expect(css).toContain(
      '@font-face{font-family:"Calibri";font-style:normal;font-weight:400;src:local("Calibri")'
    );
    expect(css).not.toContain('font-family:"Lora";font-style');
  });
});
