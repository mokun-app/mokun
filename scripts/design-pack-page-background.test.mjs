import { describe, expect, it } from "vitest";

import { withPageBackground } from "./design-pack-page-background.mjs";

const RULE =
  "@layer defaults{html{--canvas-bg:var(--design-system) var(--bg);--canvas-fg:var(--design-system) var(--fg);" +
  "background:var(--canvas-bg,initial);color:var(--canvas-fg,unset)}}";
const page = (css, body = "", attrs = "") =>
  `<!doctype html><html><head><style>${css}</style></head><body${attrs}>${body}</body></html>`;

describe("withPageBackground", () => {
  it("adds the canvas rule, in the defaults layer, before the page's first style", () => {
    const out = withPageBackground(page("body { color: #111 }"));
    expect(out).toContain(`<style>${RULE}</style>`);
    expect(out.indexOf(RULE)).toBeLessThan(out.indexOf("body { color"));
  });

  it("puts a page without styles into the head", () => {
    const out = withPageBackground("<html><head></head><body>x</body></html>");
    expect(out).toBe(`<html><head><style>${RULE}</style>\n</head><body>x</body></html>`);
  });

  it("leaves a page that paints html, body or a rule only they match", () => {
    for (const css of [
      "html { background: #fff }",
      "body { background-color: var(--paper) }",
      "html, body { background: linear-gradient(red, blue) }",
      ":root { background-image: url(a.png) }",
      "body.tpl { background: #eee }",
      "@media print { body { background: white } }",
      "@layer defaults { html { background: var(--bg) } }"
    ]) {
      const html = page(css, "", css.includes("body.tpl") ? ' class="tpl"' : "");
      expect(withPageBackground(html), css).toBe(html);
    }
  });

  it("is not satisfied by a rule for another element, a keyframe or a transparent background", () => {
    for (const css of [
      ".main { background: #fff }",
      "body.other { background: #eee }",
      "@keyframes x { from { background: red } }",
      "body { background: transparent }"
    ]) {
      expect(withPageBackground(page(css)), css).toContain(RULE);
    }
  });

  it("reads the composed chrome blocks, local stylesheets and the style attribute", () => {
    const chrome = `<style data-mokun-chrome>body{background:#000}</style>${page("p{margin:0}")}`;
    expect(withPageBackground(chrome)).toBe(chrome);
    expect(withPageBackground(page("p{margin:0}"), ["html{background:#fff}"])).not.toContain(RULE);
    const inline = page("p{margin:0}", "", ' style="background:#fff"');
    expect(withPageBackground(inline)).toBe(inline);
  });
});
