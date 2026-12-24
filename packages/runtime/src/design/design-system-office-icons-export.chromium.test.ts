import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { exportEditableDeck } from "../tools/artifact/artifact-export-pptx-editable.js";
import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { readTemplateAssets } from "./design-system-office-assets.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { officeComponentFiles } from "./design-system-office-components.js";
import { readTemplateIcons } from "./design-system-office-icons.js";
import { buildSlideDeck, pic, prst, solid, sp } from "./fixtures/office/build-slide-deck.js";
import { SAMPLE_PNG } from "./fixtures/office/build-template.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const STAGE = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const TOKENS = [{ name: "accent", value: "#D9480F", usage: "" }];
const COMPASS_WHITE = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="#FFFFFF" stroke-width="2"/><path d="M9 15l2-6 4 0z" fill="#FFFFFF"/></svg>'
);

/** The snippet a sample deck's slide becomes (a white icon on an accent disc) and the folder holding the system's files it links. */
async function iconSnippet(): Promise<{ snippet: string; root: string }> {
  const original = buildSlideDeck({
    layouts: [{ name: "Icon cards" }],
    parts: { "ppt/media/compass.svg": COMPASS_WHITE, "ppt/media/compass.png": SAMPLE_PNG },
    slides: [
      {
        layout: 1,
        rels: [
          ["rId2", "image", "../media/compass.png"],
          ["rId3", "image", "../media/compass.svg"]
        ],
        shapes:
          sp({
            name: "Disc",
            box: { x: 1_000_000, y: 1_000_000, cx: 1_200_000, cy: 1_200_000 },
            geometry: prst("ellipse"),
            fill: solid("D9480F")
          }) +
          pic({
            name: "Compass",
            alt: "Compass outline",
            embed: "rId2",
            svgEmbed: "rId3",
            box: { x: 1_300_000, y: 1_300_000, cx: 600_000, cy: 600_000 }
          })
      }
    ]
  });
  const pkg = await OoxmlPackage.open(original);
  const structure = readTemplateStructure(pkg);
  const icons = readTemplateIcons(pkg, structure, TOKENS);
  const components = await officeComponentFiles({
    pkg,
    original,
    structure,
    tokens: TOKENS,
    fonts: {},
    icons,
    assets: readTemplateAssets(pkg, structure, icons.claimed),
    render: async () => new Map()
  });
  const root = makeTempDirSync("icon-snippet-");
  for (const file of icons.files) {
    const target = path.join(root, "design-system", file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.bytes);
  }
  const snippet = new TextDecoder().decode(components.files.get(components.index[0]!.html));
  return { snippet, root };
}

describe.skipIf(!chromiumAvailable())(
  "an icon of a component snippet in the editable export (Chromium)",
  () => {
    it("keeps a white icon on an accent disc white", async () => {
      const { snippet, root } = await iconSnippet();
      expect(snippet).toContain('data-icon="compass-outline"');
      const page = `<!doctype html><html><head><title>Icon cards</title>${STAGE_STYLE}
<style>:root{--accent:#D9480F} body{margin:0}</style></head><body><div data-deck>${snippet}</div>${STAGE_SCRIPT}</body></html>`;
      const deck = await exportEditableDeck(page, { title: "icons", baseDir: root });
      const files = unzipSync(new Uint8Array(deck!.body));
      const slide = strFromU8(files["ppt/slides/slide1.xml"]!);
      const rels = strFromU8(files["ppt/slides/_rels/slide1.xml.rels"]!);
      const svgId = /<asvg:svgBlip[^>]*r:embed="(rId\d+)"/.exec(slide)?.[1];
      expect(svgId).toBeDefined();
      const target = new RegExp(`Id="${svgId}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(rels)![1]!;
      const embedded = strFromU8(files[`ppt/${target}`]!);
      expect(embedded).not.toMatch(/currentColor/);
      expect(embedded.toLowerCase()).toContain('stroke="#ffffff"');
      expect(embedded.toLowerCase()).not.toMatch(/(?:fill|stroke)="#(?!ffffff)[0-9a-f]{6}"/);
      // The disc stays a native shape in the accent color.
      expect(slide.toLowerCase()).toContain('<a:srgbclr val="d9480f"');
    }, 120_000);
  }
);
