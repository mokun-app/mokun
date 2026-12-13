import { existsSync } from "node:fs";

import { chromium } from "playwright";
import { describe, expect, it } from "vitest";

import { RESOLVER_BLOCK } from "./design-pack-color-resolver.mjs";
import { scriptColorSites } from "./design-pack-script-colors.mjs";
import {
  bindTemplatePage,
  readTemplateRoles,
  templateRoleFindings
} from "./design-pack-template-roles.mjs";

const kinds = (code) => scriptColorSites(code).map((s) => `${s.kind}:${s.text}`);
const page = (script, head = "") =>
  `<!doctype html><html><head>${head}<style>@layer defaults{:root{--bg:#fff;--fg:#111;--accent:#c96442}}</style></head><body><script>${script}</script></body></html>`;
const roles = (colors) => readTemplateRoles({ colors }, "demo/roles.json");
const COLORS = { "#c96442": "accent", "#fff": "bg", "#111": "fg" };

describe("scriptColorSites", () => {
  it("finds whole-string colors, alpha templates and colors inside CSS text", () => {
    expect(
      kinds(
        "ctx.fillStyle = '#c96442'; el.style.background = `rgba(10,20,30,${a})`;" +
          "box.style.cssText = 'border: 1px solid #ddd'; svg.innerHTML = '<path fill=\"#fff\" stroke=\"red\"/>';" +
          "f.style.filter = 'drop-shadow(0 0 8px rgba(255,215,0,.4))'"
      )
    ).toEqual([
      "color:#c96442",
      "alpha:rgba(10,20,30,￿)",
      "text:#ddd",
      "text:#fff",
      "text:red",
      "text:rgba(255,215,0,.4)"
    ]);
  });

  it("leaves data alone: keys, comparisons, lookups, labels and prose", () => {
    expect(
      kinds(
        "const a = { '#fff': 1 }; if (x === '#c96442') {} switch (y) { case '#111': }" +
          "document.querySelector('#add'); el.closest('#fab'); const tab = ['Teal', 'red'];" +
          "const note = 'Issue #123 is open, see #abcdef0 and the red fox';"
      )
    ).toEqual([]);
  });

  it("reads a color name only where the canvas paints it", () => {
    expect(
      kinds(
        "g.fillStyle = 'white'; g.addColorStop(0, 'tomato'); g.shadowColor = '#000'; label = 'tomato';"
      )
    ).toEqual(["color:white", "color:tomato"]);
  });

  it("finds numbers and GLSL vectors without making them findings", () => {
    const code = "new Color(0xfff3e6); const f = `vec3(0.39, 0.996, 0.075) * vec3(1.0)`;";
    expect(scriptColorSites(code).map((s) => s.kind)).toEqual(["number", "vec3"]);
    expect(templateRoleFindings(page(code))).toEqual([]);
  });

  it("maps source ranges through escapes", () => {
    const code = "x.innerHTML = '<i style=\"color:#c96442\">\\n</i>';";
    const [site] = scriptColorSites(code);
    expect(code.slice(site.start, site.end)).toBe("#c96442");
  });
});

describe("script colors in a template", () => {
  it("are findings until mapped, with the line of the script", () => {
    const findings = templateRoleFindings(
      page("\nconst c = '#c96442';\nlet d = `rgba(1,2,3,${a})`;")
    );
    expect(findings).toEqual([
      expect.stringMatching(/^3: script #1 line 2: #c96442$/),
      expect.stringMatching(/^3: script #1 line 3: rgba\(1,2,3,\$\{…\}\)$/)
    ]);
  });

  it("are rewritten to resolver calls and expressions, with the resolver added once", () => {
    const html = page(
      "g.fillStyle = '#c96442'; g.strokeStyle = `rgba(201,100,66,${a})`; e.style.cssText = 'color: #111';" +
        "const c = 0xfff3e6; const s = `vec3(0.39, 0.996, 0.075)`;"
    );
    const bound = bindTemplatePage(
      html,
      roles({
        ...COLORS,
        "0xfff3e6": "bg",
        "vec3(0.39,0.996,0.075)": "accent"
      }),
      "demo"
    ).html;
    expect(bound).toContain('g.fillStyle = __mokunColor("var(--accent)")');
    expect(bound).toContain(
      "__mokunColor(`color(from var(--accent) srgb r g b / calc(alpha * (${a})))`)"
    );
    expect(bound).toContain("e.style.cssText = 'color: var(--fg)'");
    expect(bound).toContain('const c = __mokunColor.number("var(--bg)")');
    expect(bound).toContain('`${__mokunColor.vec3("var(--accent)")}`');
    expect(bound.split("data-mokun-color").length - 1).toBe(1);
    expect(bound.indexOf("data-mokun-color")).toBeLessThan(bound.indexOf("g.fillStyle"));
    expect(templateRoleFindings(bound)).toEqual([]);
  });

  it("derive a default for a role only a script paints with", () => {
    const html = `<!doctype html><html><head></head><body><script>c = '#2a9d8f'</script></body></html>`;
    const bound = bindTemplatePage(html, roles({ "#2a9d8f": "success" }), "demo").html;
    expect(bound).toContain("--success: #2a9d8f");
    expect(templateRoleFindings(bound)).toEqual([]);
  });

  it("cover the local scripts a page links", () => {
    const html = page("", '<script src="assets/draw.js"></script>');
    const sheets = new Map([["assets/draw.js", "ctx.fillStyle = '#c96442';"]]);
    expect(templateRoleFindings(html, [], sheets)).toEqual(["3: assets/draw.js line 1: #c96442"]);
    const bound = bindTemplatePage(html, roles(COLORS), "demo", sheets);
    expect(bound.sheets.get("assets/draw.js")).toBe(
      'ctx.fillStyle = __mokunColor("var(--accent)");'
    );
    expect(bound.html.indexOf("data-mokun-color")).toBeLessThan(
      bound.html.indexOf("assets/draw.js")
    );
  });

  it("do not read the resolver, a chrome block or JSON data", () => {
    const html = page(
      "",
      `${RESOLVER_BLOCK}<script type="application/json">{"c":"#c96442"}</script>`
    );
    expect(templateRoleFindings(html)).toEqual([]);
  });
});

describe.skipIf(!existsSync(chromium.executablePath()))("the resolver in a browser", () => {
  it("turns a role expression into the sRGB color of the page, following the page's roles", async () => {
    const browser = await chromium.launch();
    try {
      const tab = await browser.newPage();
      await tab.setContent(
        `<!doctype html><html><head><style>:root{--bg:#fafaf7;--fg:#15140f;--accent:#c96442}</style>${RESOLVER_BLOCK}</head><body></body></html>`
      );
      const read = (expr) => tab.evaluate((e) => window.__mokunColor(e), expr);
      expect(await read("var(--accent)")).toBe("rgb(201, 100, 66)");
      expect(await read("color-mix(in srgb, var(--accent) 18%, transparent)")).toBe(
        "rgba(201, 100, 66, 0.18)"
      );
      expect(await read("color(from var(--accent) srgb r g b / calc(alpha * 0))")).toBe(
        "rgba(201, 100, 66, 0)"
      );
      expect(await read("oklch(from var(--fg) 1 0 h)")).toBe("rgb(255, 255, 255)");
      expect(await tab.evaluate(() => window.__mokunColor.number("var(--accent)"))).toBe(0xc96442);
      expect(await tab.evaluate(() => window.__mokunColor.vec3("var(--bg)"))).toBe(
        "vec3(0.9804, 0.9804, 0.9686)"
      );
      expect(await read("var(--nope)")).toBe("var(--nope)");
      await tab.evaluate(() => document.documentElement.style.setProperty("--accent", "#00f"));
      expect(await read("var(--accent)")).toBe("rgb(0, 0, 255)");
    } finally {
      await browser.close();
    }
  });
});
