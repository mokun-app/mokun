import { describe, expect, it } from "vitest";

import { DESIGN_THEME_COLOR_ROLES } from "../packages/runtime/src/design/design-system-theme.js";
import { NO_STYLESHEET_OUTPUT_TYPES as RUNTIME_NO_STYLESHEET } from "../packages/runtime/src/design/project-design-system.js";
import { scanPage } from "./design-pack-page-scan.mjs";
import { findColorLiterals, paintedColors, parseColor } from "./design-pack-color.mjs";
import {
  isRootSelector,
  parseCss,
  splitTopLevel,
  splitWords,
  familyListSpan
} from "./design-pack-css.mjs";
import {
  COLOR_ROLES,
  FONT_ROLES,
  NO_STYLESHEET_OUTPUT_TYPES,
  bindTemplateRoles,
  chromeInSource,
  markChromeBlocks,
  readTemplateRoles,
  templateRoleFindings
} from "./design-pack-template-roles.mjs";

const roles = (json) => readTemplateRoles(json, "demo/roles.json");
const bind = (html, json) => bindTemplateRoles(html, roles(json), "demo");
const page = (css, body = "") =>
  `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`;
const cssOf = (html) => /<style>([\s\S]*?)<\/style>/.exec(html)[1];

describe("role schema", () => {
  it("contains every color role the runtime theme reads", () => {
    for (const role of DESIGN_THEME_COLOR_ROLES) expect(COLOR_ROLES).toContain(role);
  });

  it("has an on-role for every status color", () => {
    for (const role of ["success", "warn", "danger"]) expect(COLOR_ROLES).toContain(`${role}-on`);
  });

  it("skips the output types the runtime says cannot link a stylesheet", () => {
    expect([...NO_STYLESHEET_OUTPUT_TYPES].sort()).toEqual([...RUNTIME_NO_STYLESHEET].sort());
  });

  it("names the contract's colors and fonts", () => {
    expect(COLOR_ROLES).toEqual(expect.arrayContaining(["surface-warm", "meta", "accent-active"]));
    expect(FONT_ROLES).toEqual(["display", "body", "mono"]);
  });
});

describe("color literals", () => {
  it("normalizes hex, named, rgb and hsl to one base and an alpha", () => {
    expect(parseColor("#FFF")).toEqual({ base: "#ffffff", alpha: 1 });
    expect(parseColor("White")).toEqual({ base: "#ffffff", alpha: 1 });
    expect(parseColor("rgb(255 255 255)")).toEqual({ base: "#ffffff", alpha: 1 });
    expect(parseColor("rgba(0, 0, 0, .5)")).toEqual({ base: "#000000", alpha: 0.5 });
    expect(parseColor("#1b1b1b14").base).toBe("#1b1b1b");
    expect(parseColor("hsl(0 100% 50%)").base).toBe("#ff0000");
    expect(parseColor("oklch(0.7 0.1 30 / 50%)")).toEqual({
      base: "oklch(0.7 0.1 30)",
      alpha: 0.5
    });
  });

  it("is no literal when the arguments are not", () => {
    expect(parseColor("rgb(var(--c) / .5)")).toBeNull();
    expect(parseColor("oklch(from var(--accent) 90% c h)")).toBeNull();
    expect(parseColor("transparent")).toBeNull();
    expect(parseColor("currentColor")).toBeNull();
  });

  it("finds literals in a value but not in strings, urls, identifiers or variable names", () => {
    const texts = (value) => findColorLiterals(value).map((l) => l.text);
    expect(texts('1px solid #FFF url(#red) "red" var(--red) red-pulse tan')).toEqual([
      "#FFF",
      "tan"
    ]);
    expect(texts("linear-gradient(135deg, #1b1b1b 0%, rgba(0,0,0,.3))")).toEqual([
      "#1b1b1b",
      "rgba(0,0,0,.3)"
    ]);
    expect(texts("color-mix(in srgb, var(--fg) 10%, transparent)")).toEqual([]);
  });

  it("keeps black and white in shadows and names out of animation shorthands", () => {
    expect(paintedColors("box-shadow", "0 1px 2px rgba(0,0,0,.2), 0 0 0 1px #c96442")).toHaveLength(
      1
    );
    expect(paintedColors("filter", "drop-shadow(0 1px #000) invert(1)")).toHaveLength(0);
    expect(paintedColors("--elev-raised", "0 2px 6px rgba(0,0,0,.3)")).toHaveLength(0);
    expect(paintedColors("animation", "red 2s linear")).toHaveLength(0);
    expect(paintedColors("background", "red")).toHaveLength(1);
  });
});

describe("css reader", () => {
  it("does not end a declaration at a semicolon in a string, comment, url or parenthesis", () => {
    const css = `:root{--a:#fff; /* x;y */ --b: "q;}" ; --c:url(data:image/svg+xml;base64,AA=); color:red!important}`;
    const [rule] = parseCss(css);
    expect(rule.items.map((i) => [i.name, css.slice(i.valueStart, i.valueEnd)])).toEqual([
      ["--a", "#fff"],
      ["--b", '"q;}"'],
      ["--c", "url(data:image/svg+xml;base64,AA=)"],
      ["color", "red"]
    ]);
  });

  it("splits lists and words at the top level only", () => {
    expect(splitTopLevel('a, b(c,d), "e,f"')).toEqual(["a", "b(c,d)", '"e,f"']);
    expect(splitWords('italic 700 18px/1.4 "A B", serif').map((w) => w.text)).toEqual([
      "italic",
      "700",
      "18px/1.4",
      '"A B",',
      "serif"
    ]);
  });

  it("finds the family list of font and font-family", () => {
    const value = '700 18px/1.4 "A B", serif';
    expect(value.slice(familyListSpan("font", value).start)).toBe('"A B", serif');
    expect(familyListSpan("font", "inherit")).toBeNull();
    expect(familyListSpan("color", "red")).toBeNull();
  });

  it("knows the document root from other rules", () => {
    for (const selector of [
      ":root",
      "html",
      "html[data-theme='dark']",
      "[data-theme=dark]",
      ":root:not([data-theme])"
    ]) {
      expect(isRootSelector(selector), selector).toBe(true);
    }
    for (const selector of [".dark", "body", "html body", ".a :root", "div[data-x]"]) {
      expect(isRootSelector(selector), selector).toBe(false);
    }
  });
});

describe("page scan", () => {
  it("finds styles and attributes, skipping comments and raw-text elements", () => {
    const html = `<!--<style>a{}</style>--><style data-mokun-chrome>b{}</style><p title="a > b" style='c:d'>x</p>
<script>const s = "<style>e{}</style>";</script><textarea><style>f{}</style></textarea><style>g{}</style>`;
    const { styles, tags } = scanPage(html);
    expect(styles.map((s) => [s.text, s.chrome])).toEqual([
      ["b{}", true],
      ["g{}", false]
    ]);
    const p = tags.find((t) => t.name === "p");
    expect(p.attrs.map((a) => [a.name, a.value])).toEqual([
      ["title", "a > b"],
      ["style", "c:d"]
    ]);
    expect(html.slice(p.attrs[1].valueStart, p.attrs[1].valueEnd)).toBe("c:d");
  });
});

describe("readTemplateRoles", () => {
  it("accepts role names, expressions over roles and the three font roles", () => {
    const parsed = roles({
      colors: {
        "#F4EFE6": "bg",
        "rgba(27, 27, 27, 0.08)": "color-mix(in oklab, var(--bg), var(--fg) 8%)"
      },
      fonts: { "Playfair Display": "display", '"Inter"': "body" }
    });
    expect(parsed.colors.get("#f4efe6")).toMatchObject({ expr: "var(--bg)", role: "bg" });
    expect(parsed.fonts.get("playfair display")).toBe("display");
    expect(parsed.fonts.get("inter")).toBe("body");
  });

  it.each([
    [{ colors: { "#fff": "paper" } }, /not a role/],
    [{ colors: { "#fff": "color-mix(in srgb, var(--bg), #000)" } }, /not a role or an expression/],
    [{ colors: { notacolor: "bg" } }, /not a color literal/],
    [{ colors: { "#fff": "bg", white: "surface" } }, /listed twice/],
    [{ colors: { "rgba(0,0,0,.5)": "fg" } }, /alpha/],
    [{ fonts: { Inter: "heading" } }, /display \| body \| mono/],
    [{ palette: {} }, /expected/]
  ])("rejects %j", (json, message) => {
    expect(() => roles(json)).toThrow(message);
  });
});

describe("bindTemplateRoles", () => {
  const colors = { "#f4efe6": "bg", "#1b1b1b": "fg", "#c96442": "accent", "#ffffff": "surface" };

  it("turns literals into roles, moves root tokens into the defaults layer and keeps the defaults", () => {
    const out = bind(
      page(
        `:root{--paper:#f4efe6;--ink:#1b1b1b;--line:rgba(27,27,27,.12);--pad:16px}
html{box-sizing:border-box;background:#f4efe6}
.card{border:1px solid rgba(27,27,27,.12);background:#fff;box-shadow:0 2px 4px rgba(0,0,0,.2)}`
      ),
      { colors }
    );
    const css = cssOf(out);
    expect(css).toContain("--paper:var(--bg)");
    expect(css).toContain("--line:color(from var(--fg) srgb r g b / calc(alpha * 0.12))");
    expect(css).toMatch(/@layer defaults\{:root\{[^}]*--bg: #f4efe6[^}]*--fg: #1b1b1b/);
    expect(css).toContain("html{box-sizing:border-box;background:var(--bg)}");
    expect(css).toContain("background:var(--surface);box-shadow:0 2px 4px rgba(0,0,0,.2)");
    expect(css).toMatch(/--surface: #ffffff/);
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("keeps a role's own declaration as its default and declares each default once", () => {
    const out = bind(page(":root{--bg:#f4efe6;--card:#f4efe6;--accent:#c96442}"), { colors });
    const css = cssOf(out);
    expect(css).toContain("--bg:#f4efe6");
    expect(css).toContain("--card:var(--bg)");
    expect(css.match(/--bg:/g)).toHaveLength(1);
    expect(css).toContain("--accent:#c96442");
  });

  it("throws, naming template and role, for two literals of one role in a block", () => {
    expect(() =>
      bind(page(":root{--a:#f4efe6;--b:#faf7f0}"), { colors: { ...colors, "#faf7f0": "bg" } })
    ).toThrow(/demo: role bg has two defaults in :root/);
  });

  it("flips an alias of a role so the literal and the role do not point at each other", () => {
    const out = bind(page(":root{--bg:var(--paper);--paper:#f4efe6}"), { colors });
    expect(cssOf(out)).toContain("--bg:#f4efe6;--paper:var(--bg)");
  });

  it("refuses a custom property cycle", () => {
    expect(() =>
      bind(page(":root{--bg:#fff}"), {
        colors: { "#fff": "color-mix(in srgb, var(--bg) 90%, var(--fg))" }
      })
    ).toThrow(/--bg -> --bg after binding/);
  });

  it("layers the dark variants of the root too, each with its own defaults", () => {
    const out = bind(
      page(
        `:root{--ink:#1b1b1b;--paper:#f4efe6}
@media (prefers-color-scheme: dark){:root{--ink:#eeeeee}}
:root[data-theme="light"]{--ink:#1b1b1b}`
      ),
      {
        colors: {
          "#1b1b1b": "fg",
          "#f4efe6": "bg",
          "#eeeeee": "color-mix(in oklab, var(--bg), var(--fg) 92%)"
        }
      }
    );
    const css = cssOf(out);
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\)\{@layer defaults\{:root\{--ink:color-mix\(/
    );
    expect(css).toMatch(
      /@layer defaults\{:root\[data-theme="light"\]\{--ink:var\(--fg\);--fg: #1b1b1b/
    );
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("points a section theme at root snapshots, in its own declarations too", () => {
    const out = bind(
      page(
        `:root{--bg:#f4efe6;--fg:#1b1b1b}
.slide.dark{--bg:#1b1b1b;--fg:#f4efe6;background:#1b1b1b;color:#f4efe6}
.slide.dark h2{color:#f4efe6;border:1px solid rgba(244,239,230,.2)}
.slide .title{color:#c96442}`
      ),
      { colors }
    );
    const css = cssOf(out);
    expect(css).toContain(
      ".slide.dark{--bg:var(--root-fg);--fg:var(--root-bg);background:var(--root-fg);color:var(--root-bg)}"
    );
    expect(css).toContain(
      ".slide.dark h2{color:var(--root-bg);border:1px solid color(from var(--root-bg) srgb r g b / calc(alpha * 0.2))}"
    );
    expect(css).toContain(".slide .title{color:var(--accent)}");
    expect(css).toMatch(/--root-bg: var\(--bg\);--root-fg: var\(--fg\)/);
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("binds font families, including the font shorthand, with the stack as the default", () => {
    const out = bind(
      page(
        `body{font-family:"Inter",system-ui,sans-serif}
h1{font:700 40px/1.1 "Playfair Display",Georgia,serif}
code{font-family:ui-monospace,monospace}
@font-face{font-family:"Inter";src:url(inter.woff)}`
      ),
      { fonts: { Inter: "body", "Playfair Display": "display", "ui-monospace": "mono" } }
    );
    const css = cssOf(out);
    expect(css).toContain("body{font-family:var(--font-body)}");
    expect(css).toContain("h1{font:700 40px/1.1 var(--font-display)}");
    expect(css).toContain("code{font-family:var(--font-mono)}");
    expect(css).toContain('--font-body: "Inter",system-ui,sans-serif');
    expect(css).toContain('--font-display: "Playfair Display",Georgia,serif');
    expect(css).toContain('@font-face{font-family:"Inter"');
  });

  it("rewrites style attributes and SVG presentation attributes, never urls", () => {
    const html = `<!doctype html><html><head><style>a{color:#1b1b1b}</style></head><body>
<p style="color:#c96442;background:url(#c96442)">x</p>
<svg><rect fill="#c96442" stroke="none"/><animate fill="freeze"/><circle stroke="white"/></svg>
</body></html>`;
    const out = bind(html, { colors });
    expect(out).toContain('style="color:var(--accent);background:url(#c96442)"');
    expect(out).toContain('<rect fill="var(--accent)" stroke="none"/>');
    expect(out).toContain('<animate fill="freeze"/>');
    expect(out).toContain('<circle stroke="var(--surface)"/>');
  });

  it("leaves chrome blocks alone and puts the generated defaults after @import", () => {
    const html = `<!doctype html><html><head>
<style data-mokun-chrome>.bar{background:#1b1b1b}</style>
<style>@import url("x.css");
.a{color:#1b1b1b}</style></head><body></body></html>`;
    const out = bind(html, { colors });
    expect(out).toContain("<style data-mokun-chrome>.bar{background:#1b1b1b}</style>");
    expect(out).toMatch(/@import url\("x.css"\);\n@layer defaults\{:root\{--fg: #1b1b1b;\}\}/);
    expect(out).toContain(".a{color:var(--fg)}");
  });

  it("adds a style block to a page without one, for its inline colors", () => {
    const out = bind('<html><head></head><body><p style="color:#c96442">x</p></body></html>', {
      colors
    });
    expect(out).toContain("<style>\n@layer defaults{:root{--accent: #c96442;}}\n</style>");
  });

  it("lets displaySelectors use the display font, defaulting to the body font", () => {
    const json = {
      fonts: { "-apple-system": "body" },
      displaySelectors: ["h1", ".logo"]
    };
    const out = bind(page("body{font:16px/1.5 -apple-system,sans-serif}h1{margin:0}"), json);
    const css = cssOf(out);
    expect(css).toContain("--font-body: -apple-system,sans-serif;--font-display: var(--font-body)");
    expect(css).toContain("body{font:16px/1.5 var(--font-body)}");
    expect(css).toMatch(/h1,\.logo\{font-family:var\(--font-display\)\}\s*$/);
    expect(() => roles({ displaySelectors: ["h1{x}"] })).toThrow(/displaySelectors/);
  });

  it("is stable: a bound page binds to itself", () => {
    const once = bind(
      page(":root{--paper:#f4efe6;--pad:8px}\nbody{color:#1b1b1b;font-family:Inter}"),
      {
        colors,
        fonts: { Inter: "body" }
      }
    );
    expect(bind(once, { colors, fonts: { Inter: "body" } })).toBe(once);
  });

  it("with empty roles only moves the root tokens into the layer", () => {
    const out = bind(page(":root{--a:#123456;--b:2px}\n.x{color:#123456}"), {});
    expect(cssOf(out)).toBe("@layer defaults{:root{--a:#123456;--b:2px;}}\n.x{color:#123456}");
  });
});

describe("templateRoleFindings", () => {
  const rule = (findings, n) => findings.filter((f) => f.startsWith(`${n}:`));

  it("reports root tokens outside the defaults layer (2)", () => {
    const findings = templateRoleFindings(page(":root{--pad:8px}@layer defaults{:root{--ok:1}}"));
    expect(rule(findings, 2)).toEqual([":root --pad: 8px".replace(/^/, "2: ")]);
  });

  it("reports color literals unless they are role defaults, shadows or exempt (3)", () => {
    const html = page(
      `@layer defaults{:root{--bg:#fff;--chart:#123456;--font-body:"Inter",sans-serif}}
.a{color:#123456;border-color:red;box-shadow:0 1px #000;background:linear-gradient(#fff,transparent)}
@keyframes k{from{color:#abc}}
@font-face{font-family:x;src:url(a.woff)}`,
      `<p style="color:#123456">x</p><svg><rect fill="#fff"/><set fill="freeze"/></svg>`
    );
    const findings = rule(templateRoleFindings(html), 3);
    expect(findings).toEqual([
      "3: :root --chart: #123456",
      "3: .a color: #123456",
      "3: .a border-color: red",
      "3: .a background: linear-gradient(#fff,transparent)",
      "3: @keyframes k from color: #abc",
      "3: p[style] color: #123456",
      "3: rect[fill] fill: #fff"
    ]);
  });

  it("reports named families outside root defaults (roles or private tokens), not lone generics or variables (4)", () => {
    const html = page(
      `@layer defaults{:root{--font-body:"Inter",sans-serif;--serif:"Lora",serif}}
a{font-family:"Inter",sans-serif}
b{font-family:monospace}
c{font-family:var(--serif),serif}
d{font:16px/1.4 Georgia,serif}
e{font-family:var(--font-body)}`
    );
    const findings = rule(templateRoleFindings(html), 4);
    expect(findings).toEqual([
      '4: a font-family: "Inter",sans-serif',
      "4: d font: 16px/1.4 Georgia,serif"
    ]);
  });

  it("reports a section theme that reads a role it redeclares (5)", () => {
    const html = page(
      `.dark{--bg:var(--fg);--fg:var(--root-bg);--accent:var(--bg)}
.light{--bg:var(--root-fg);--surface:var(--bg)}`
    );
    const findings = rule(templateRoleFindings(html), 5);
    expect(findings).toHaveLength(3);
    expect(findings[0]).toMatch(/^5: \.dark --bg: var\(--fg\)/);
    expect(findings[1]).toMatch(/^5: \.dark --accent: var\(--bg\)/);
    expect(findings[2]).toMatch(/^5: \.light --surface: var\(--bg\)/);
  });

  it("does not read chrome blocks, scripts or comments", () => {
    const html = page("/* a { color: #fff } */", '<!-- <p style="color:#fff"> -->').replace(
      "</head>",
      "<style data-mokun-chrome>:root{--x:#fff}</style></head>"
    );
    expect(templateRoleFindings(html)).toEqual([]);
  });

  it("marks the composed deck stage as chrome and refuses chrome in a source", () => {
    expect(markChromeBlocks("<style data-deck-stage>.c{color:#fff}</style>")).toBe(
      "<style data-deck-stage data-mokun-chrome>.c{color:#fff}</style>"
    );
    expect(chromeInSource("<style data-mokun-chrome></style>")).toBe(true);
    expect(chromeInSource("<style></style>")).toBe(false);
  });
});
