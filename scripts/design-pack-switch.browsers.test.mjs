import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { withSystemMarker } from "../packages/runtime/src/design/design-system-marker.ts";
import { DESIGN_PACK_AUTHORED } from "./stage-design-pack.mjs";
import { readPrototypeShell } from "./design-pack-prototype-shell.mjs";
import { withPageLinks } from "./design-pack-page-links.mjs";
import { bindTemplateRoles, readTemplateRoles } from "./design-pack-template-roles.mjs";

async function installedEngines() {
  try {
    const { chromium, webkit } = await import("playwright");
    return [chromium, webkit].filter((type) => existsSync(type.executablePath()));
  } catch {
    return [];
  }
}

const SOURCE = `<!doctype html><html><head><style>
:root { --ink: #1b1b1b; --paper: #f4efe6; --acc: #c96442; }
body { background: var(--paper); color: var(--ink); }
.sub { color: rgba(27,27,27,.58); }
.dim { color: var(--ink); opacity: .6; }
.hero { background: var(--acc); color: #ffffff; }
.hero .meta { color: rgba(255,255,255,.7); }
.slide.dark { background: #1b1b1b; color: #f4efe6; }
.slide.dark .sub { color: rgba(244,239,230,.6); }
</style></head><body>
<p class="sub">a</p><p class="dim">b</p>
<div class="hero"><p class="meta">c</p></div>
<div class="slide dark"><p class="sub">d</p></div>
<p><a href="#x">link</a></p>
</body></html>`;

const ROLES = readTemplateRoles(
  {
    colors: {
      "#1b1b1b": "fg",
      "#f4efe6": "bg",
      "#c96442": "accent",
      "#1b1b1b@58%": "fade(fg, 58%)",
      "#ffffff@70%": "fade(accent-on, 70%)",
      "#f4efe6@60%": "fade(bg, 60%)"
    },
    contexts: { ".dim": { color: "fade(fg, 60%, opacity)", opacity: "system(1, .6)" } }
  },
  "demo/roles.json"
);
const PAGE = withPageLinks(bindTemplateRoles(SOURCE, ROLES, "demo"));
const SYSTEM = withSystemMarker(
  ":root{--bg:#101820;--fg:#ffffff;--fg-2:#e0e0e0;--muted:#c0c0c0;--accent:#ffcc00;--accent-on:#101010}"
);

/** `rgb()`, `rgba()` or `color(srgb …)` as [r, g, b, alpha] in 0..255. */
const channels = ([css, opacity]) => {
  const n = css.match(/[\d.]+/g).map(Number);
  const scale = css.startsWith("color(") ? 255 : 1;
  return [...n.slice(0, 3).map((v) => Math.round(v * scale)), n[3] ?? 1, Number(opacity)];
};

const READ = `(() => {
  const read = (selector) => {
    const style = getComputedStyle(document.querySelector(selector));
    return [style.color, style.opacity];
  };
  return {
    sub: read(".sub"),
    dim: read(".dim"),
    meta: read(".meta"),
    darkSub: read(".slide.dark .sub"),
    link: read("a")
  };
})()`;

const engines = await installedEngines();

const ATTRIBUTE_SOURCE = `<!doctype html><html><head><style>
:root { --ink: #1b1b1b; --paper: #f4efe6; }
body { background: var(--paper); color: var(--ink); }
</style></head><body>
<p class="n" style="opacity:0.6">a</p>
<svg width="10" height="10"><circle class="c" cx="5" cy="5" r="4" fill="#ffffff" stroke="#1b1b1b"/></svg>
</body></html>`;
const ATTRIBUTE_ROLES = readTemplateRoles(
  {
    colors: { "#1b1b1b": "fg", "#f4efe6": "bg", "#ffffff": "bg" },
    contexts: {
      ".n": { "style:opacity": "system(1, .6)", "style:color": "fade(fg, 60%, opacity)" },
      ".c": { "#ffffff": "system(accent, bg)" }
    }
  },
  "demo/roles.json"
);
const ATTRIBUTE_PAGE = bindTemplateRoles(ATTRIBUTE_SOURCE, ATTRIBUTE_ROLES, "demo");
const READ_ATTRIBUTES = `(() => {
  const note = getComputedStyle(document.querySelector(".n"));
  const circle = getComputedStyle(document.querySelector(".c"));
  return [note.color, note.opacity, circle.fill, circle.stroke];
})()`;

describe.skipIf(engines.length === 0)("compiled system switches in the browser", () => {
  for (const type of engines) {
    it(`keeps the page's own look without a system and takes the system's roles with one (${type.name()})`, async () => {
      const browser = await type.launch();
      try {
        const read = async (system) => {
          const page = await browser.newPage();
          await page.setContent(
            system ? PAGE.replace("<style>", `<style>${SYSTEM}</style><style>`) : PAGE
          );
          const found = await page.evaluate(READ);
          return Object.fromEntries(Object.entries(found).map(([k, v]) => [k, channels(v)]));
        };
        const plain = await read(false);
        expect(plain.sub).toEqual([27, 27, 27, 0.58, 1]);
        expect(plain.dim).toEqual([27, 27, 27, 1, 0.6]);
        expect(plain.meta).toEqual([255, 255, 255, 0.7, 1]);
        expect(plain.darkSub).toEqual([244, 239, 230, 0.6, 1]);
        expect(plain.link).toEqual([0, 0, 238, 1, 1]);

        const themed = await read(true);
        expect(themed.sub).toEqual([192, 192, 192, 1, 1]);
        expect(themed.dim).toEqual([192, 192, 192, 1, 1]);
        expect(themed.meta).toEqual([16, 16, 16, 1, 1]);
        expect(themed.darkSub).toEqual([16, 24, 32, 1, 1]);
        expect(themed.link).toEqual([255, 255, 255, 1, 1]);
      } finally {
        await browser.close();
      }
    });
  }

  for (const type of engines) {
    it(`reads the prototype shell's jump list as the secondary text tier in a system (${type.name()})`, async () => {
      const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
      const { css } = readPrototypeShell(path.join(root, DESIGN_PACK_AUTHORED));
      const page = (system) =>
        `<!doctype html><html><head><style>${system}</style><style>${css}</style>` +
        `<style>@layer defaults{:root{--muted:#6b7280;--fg-2:#222222}}</style></head>` +
        `<body><aside class="ps-jump"><h2>x</h2></aside></body></html>`;
      const browser = await type.launch();
      try {
        const read = async (system) => {
          const tab = await browser.newPage();
          await tab.setContent(page(system));
          return tab.evaluate(`getComputedStyle(document.querySelector(".ps-jump h2")).color`);
        };
        expect(await read("")).toBe("rgb(107, 114, 128)");
        expect(await read(SYSTEM.replace("--fg-2:#e0e0e0", "--fg-2:#e0e0e0;--muted:#999999"))).toBe(
          "rgb(224, 224, 224)"
        );
      } finally {
        await browser.close();
      }
    });
  }

  for (const type of engines) {
    it(`switches a style attribute's opacity and a moved SVG attribute (${type.name()})`, async () => {
      const browser = await type.launch();
      try {
        const read = async (system) => {
          const tab = await browser.newPage();
          await tab.setContent(
            system
              ? ATTRIBUTE_PAGE.replace("<style>", `<style>${SYSTEM}</style><style>`)
              : ATTRIBUTE_PAGE
          );
          return tab.evaluate(READ_ATTRIBUTES);
        };
        const plain = await read(false);
        expect(channels([plain[0], plain[1]])).toEqual([27, 27, 27, 1, 0.6]);
        expect(channels([plain[2], 1]).slice(0, 3)).toEqual([244, 239, 230]);
        const themed = await read(true);
        expect(channels([themed[0], themed[1]])).toEqual([192, 192, 192, 1, 1]);
        expect(channels([themed[2], 1]).slice(0, 3)).toEqual([255, 204, 0]);
        expect(channels([themed[3], 1]).slice(0, 3)).toEqual([255, 255, 255]);
      } finally {
        await browser.close();
      }
    });
  }
});
