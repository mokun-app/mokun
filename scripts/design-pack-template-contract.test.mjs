import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { findColorLiterals, parseColor } from "./design-pack-color.mjs";
import { isPageRule } from "./design-pack-css.mjs";
import { localStylesheets, scanPage } from "./design-pack-page-scan.mjs";
import {
  bindStagedTemplates,
  bindTemplatePage,
  bindTemplateRoles,
  checkStagedTemplates,
  readTemplateRoles,
  stagedTemplateEntries,
  templateRoleFindings
} from "./design-pack-template-roles.mjs";

const roles = (json) => readTemplateRoles(json, "demo/roles.json");
const bind = (html, json) => bindTemplateRoles(html, roles(json), "demo");
const page = (css, body = "", head = "") =>
  `<!doctype html><html><head>${head}<style>${css}</style></head><body>${body}</body></html>`;
const cssOf = (html) => /<style>([\s\S]*?)<\/style>/.exec(html)[1];
const colors = { "#f4efe6": "bg", "#1b1b1b": "fg", "#c96442": "accent" };

describe("keyframes", () => {
  it("rewrites literals inside keyframe steps like any rule", () => {
    const out = bind(
      page(
        `:root{--bg:#f4efe6}
@keyframes glow{0%,100%{box-shadow:0 0 0 0 rgba(201,100,66,.45);color:#1b1b1b}50%{box-shadow:0 0 0 18px rgba(201,100,66,0)}}
@media (min-width:1px){@-webkit-keyframes sweep{to{background:#c96442}}}`
      ),
      { colors }
    );
    const css = cssOf(out);
    expect(css).toContain("0 0 0 0 color(from var(--accent) srgb r g b / calc(alpha * 0.45))");
    expect(css).toContain("0 0 0 18px color(from var(--accent) srgb r g b / calc(alpha * 0))");
    expect(css).toContain("color:var(--fg)");
    expect(css).toContain("to{background:var(--accent)}");
    expect(templateRoleFindings(out)).toEqual([]);
  });
});

describe("variable alpha", () => {
  it("reads literal channels with a custom-property alpha as the color at alpha 1", () => {
    const color = parseColor("rgb(240 236 229/var(--tw-bg-opacity,1))");
    expect(color).toEqual({
      base: "#f0ece5",
      alpha: 1,
      alphaVar: "var(--tw-bg-opacity,1)"
    });
    expect(parseColor("RGB(0 0 0 / var(--Alpha))").alphaVar).toBe("var(--Alpha)");
    expect(parseColor("rgba(1, 2, 3, var(--a, .5))")).toMatchObject({
      base: "#010203",
      alphaVar: "var(--a, .5)"
    });
    expect(parseColor("rgb(var(--rgb) / var(--a))")).toBeNull();
    expect(parseColor("rgb(1 2 3 / .5)").alphaVar).toBeUndefined();
  });

  it("finds it in a value, whole function included", () => {
    const [lit] = findColorLiterals("1px solid rgb(231 229 224/var(--tw-border-opacity,1))");
    expect(lit.text).toBe("rgb(231 229 224/var(--tw-border-opacity,1))");
    expect(templateRoleFindings(page(".a{color:rgb(1 2 3/var(--tw-text-opacity,1))}"))).toEqual([
      "3: .a color: rgb(1 2 3/var(--tw-text-opacity,1))"
    ]);
  });

  it("binds the base to its role and keeps the alpha variable", () => {
    const out = bind(
      page(
        `:root{--bg:#f4efe6}
.a{background-color:rgb(201 100 66/var(--tw-bg-opacity,1));--tw-bg-opacity:1}`
      ),
      { colors }
    );
    expect(cssOf(out)).toContain(
      "background-color:color(from var(--accent) srgb r g b / calc(alpha * var(--tw-bg-opacity,1)))"
    );
    expect(cssOf(out)).toContain("--accent: #c96442");
    expect(templateRoleFindings(out)).toEqual([]);
  });
});

describe("roles.json color keys", () => {
  it("accepts <color>@<alpha> for the variant of a color at that alpha", () => {
    const out = bind(
      page(
        `:root{--bg:#f4efe6;--fg:#1b1b1b}.a{background:linear-gradient(#c96442, rgba(201,100,66,0))}.b{color:rgba(201,100,66,.4)}`
      ),
      {
        colors: {
          ...colors,
          "#c96442@0": "color-mix(in oklab, var(--bg), var(--fg) 4%)",
          "#c96442@40%": "color-mix(in oklab, var(--bg), var(--accent) 40%)"
        }
      }
    );
    expect(cssOf(out)).toContain("linear-gradient(var(--accent), color-mix(in oklab, var(--bg)");
    expect(cssOf(out)).toContain(".b{color:color-mix(in oklab, var(--bg), var(--accent) 40%)}");
  });

  it("rejects an alpha outside 0..1 and a key that is no color", () => {
    expect(() => roles({ colors: { "#c96442@2": "accent" } })).toThrow(/not a color literal/);
    expect(() => roles({ colors: { "banana@0": "accent" } })).toThrow(/not a color literal/);
    expect(() => roles({ colors: { "#c96442@0": "accent" } })).toThrow(/has an alpha/);
  });
});

describe("font role defaults", () => {
  const fonts = {
    "ui-sans-serif": "body",
    Inter: "body",
    "Bebas Neue": "body",
    "Playfair Display": "display",
    "ui-monospace": "mono"
  };
  const withPort = (port, css) =>
    `<!doctype html><html><head><style data-tailwind-port>${port}</style><style>${css}</style></head><body></body></html>`;
  const PORT = `:host,html{font-family:ui-sans-serif,system-ui,sans-serif}code,pre{font-family:ui-monospace,monospace}`;
  const defaultOf = (html, role) => new RegExp(`--font-${role}: ([^;}]*)`).exec(html)?.[1] ?? null;

  it("takes the default from the page, never from the Tailwind port's reset block", () => {
    const out = bind(withPort(PORT, "body{font-family:'Inter',sans-serif}"), { fonts });
    expect(defaultOf(out, "body")).toBe("'Inter',sans-serif");
    expect(out).toContain("html{font-family:var(--font-body)}");
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("falls back to the port's stack when no other rule sets the role", () => {
    const out = bind(withPort(PORT, "body{font-family:'Inter',sans-serif}"), { fonts });
    expect(defaultOf(out, "mono")).toBe("ui-monospace,monospace");
  });

  it("takes the stack most rules use over the first one seen", () => {
    const css = `html,body{font-family:Inter,sans-serif}
.a{font:700 20px/1 "Bebas Neue",sans-serif}.b{font:700 30px/1 "Bebas Neue",sans-serif}.c{font-family:"Bebas Neue",sans-serif}`;
    const out = bind(withPort("", css), { fonts });
    expect(defaultOf(out, "body")).toBe('"Bebas Neue",sans-serif');
  });

  it("lets a page-level rule break a tie, then the first seen", () => {
    const tie = bind(
      withPort("", ".a{font-family:Inter,sans-serif}body{font-family:'Bebas Neue',sans-serif}"),
      {
        fonts
      }
    );
    expect(defaultOf(tie, "body")).toBe("'Bebas Neue',sans-serif");
    const first = bind(
      withPort("", ".a{font-family:Inter,sans-serif}.b{font-family:'Bebas Neue',sans-serif}"),
      {
        fonts
      }
    );
    expect(defaultOf(first, "body")).toBe("Inter,sans-serif");
  });

  it("counts a family once per rule however many stacks spell it", () => {
    const css = `.a{font-family:Inter,sans-serif}.b{font-family:Inter,system-ui}.c{font-family:'Bebas Neue',sans-serif}`;
    expect(defaultOf(bind(withPort("", css), { fonts }), "body")).toBe("Inter,sans-serif");
  });
});

describe("page rules", () => {
  const palette = {
    "#ffffff": "bg",
    "#111216": "fg",
    "#fbfaf6": "bg",
    "#2a2418": "fg",
    "#2d7d6e": "accent"
  };
  const doc = (css, body = '<body class="tpl-a">') =>
    `<!doctype html><html lang="en"><head><style>${css}</style></head>${body}</body></html>`;

  it("knows a rule that can only match the page's own html or body element", () => {
    const page = {
      html: [{ name: "lang", value: "en" }],
      body: [
        { name: "class", value: "tpl-a dark" },
        { name: "data-mode", value: "x" }
      ]
    };
    const is = (selector) => isPageRule({ prelude: selector }, [], page);
    for (const yes of [
      "body",
      "html",
      ":root",
      ".tpl-a",
      "body.tpl-a",
      ".dark.tpl-a",
      "body[data-mode=x]",
      "html, body"
    ]) {
      expect(is(yes), yes).toBe(true);
    }
    for (const no of [
      ".tpl-b",
      "body[data-theme=dark]",
      "body[data-mode='y']",
      ".tpl-a .slide",
      ".tpl-a:hover",
      "div.tpl-a",
      ".tpl-a, .tpl-b"
    ]) {
      expect(is(no), no).toBe(false);
    }
    expect(isPageRule({ prelude: ".tpl-a" }, ["@keyframes k"], page)).toBe(false);
    expect(isPageRule({ prelude: ".tpl-a" }, ["@media (min-width:1px)"], page)).toBe(true);
  });

  it("lays the body class palette over the root defaults instead of treating it as a section theme", () => {
    const out = bind(
      doc(
        `:root{--bg:#ffffff;--fg:#111216;--accent:#3b6cff;--soft:#ffffff}
.tpl-a{--bg:#fbfaf6;--fg:#2a2418;--accent:#2d7d6e;--line:#2a2418;font-family:Inter,sans-serif;color:var(--fg)}
.tpl-a .card{background:#fbfaf6;border:1px solid #2a2418}`
      ),
      { colors: { ...palette, "#3b6cff": "accent" }, fonts: { Inter: "body" } }
    );
    const css = cssOf(out);
    expect(css).toContain("@layer defaults{:root{--bg:#ffffff;--fg:#111216;");
    expect(css).toContain(
      "@layer defaults{:root{--bg:#fbfaf6;--fg:#2a2418;--accent:#2d7d6e;--line:var(--fg);}}"
    );
    expect(css.indexOf("--bg:#fbfaf6")).toBeGreaterThan(css.indexOf("--bg:#ffffff"));
    expect(css).toContain(".tpl-a{font-family:var(--font-body);color:var(--fg);}");
    expect(css).toContain(".tpl-a .card{background:var(--bg);border:1px solid var(--fg)}");
    expect(css).not.toContain("--root-");
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("keeps a body[data-theme] switcher whose value the tag does not carry as a section theme", () => {
    const out = bind(
      doc(
        `:root{--bg:#ffffff;--fg:#111216}
body[data-theme="day"]{--bg:#fbfaf6;--fg:#2a2418}
body[data-theme="night"]{--bg:#2a2418;--fg:#fbfaf6}`,
        '<body data-theme="day">'
      ),
      { colors: palette }
    );
    const css = cssOf(out);
    expect(css).toContain("@layer defaults{:root{--bg:#fbfaf6;--fg:#2a2418;}}");
    expect(css).toMatch(
      /body\[data-theme="night"\]\{--bg:var\(--root-fg\);--fg:var\(--root-bg\)\}/
    );
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("reports a page rule's custom properties outside the layer (2)", () => {
    const findings = templateRoleFindings(doc(".tpl-a{--pad:8px;--bg:#fff}"));
    expect(findings.filter((f) => f.startsWith("2:"))).toEqual([
      "2: .tpl-a --pad: 8px",
      "2: .tpl-a --bg: #fff"
    ]);
  });

  it("drops a page declaration that would only close a loop with the root defaults", () => {
    const out = bind(
      doc(
        `:root{--sans-display:'Playfair Display',serif}
.tpl-a{--font-display:var(--sans-display)}`
      ),
      { fonts: { "Playfair Display": "display" } }
    );
    const css = cssOf(out);
    expect(css).toContain("--sans-display:var(--font-display)");
    expect(css).not.toMatch(/--font-display:var\(--sans-display\)/);
    expect(css).toContain("--font-display: 'Playfair Display',serif");
  });

  it("gives a font role the face the rules paint with when the root declares it as a bare alias", () => {
    const html = doc(
      `:root{--sans:Inter,sans-serif;--serif:'Playfair Display',serif;--font-display:var(--sans)}
.h{font-family:'Playfair Display',serif}`
    );
    const out = bind(html, { fonts: { Inter: "body", "Playfair Display": "display" } });
    expect(cssOf(out)).toMatch(
      /@layer defaults\{:root\{--font-display: 'Playfair Display',serif;\}\}\s*$/
    );
    const unused = bind(
      doc(
        `:root{--sans:Inter,sans-serif;--serif:'Playfair Display',serif;--font-display:var(--sans)}`
      ),
      {
        fonts: { Inter: "body", "Playfair Display": "display" }
      }
    );
    expect(cssOf(unused)).not.toContain("--font-display: 'Playfair");
  });
});

describe("linked local stylesheets", () => {
  const SHEET =
    ":root{--paper:#f4efe6;--ink:#1b1b1b}\nbody{background:var(--paper);color:var(--ink)}\n.hot{color:#c96442}";
  const linked = (extra = "") =>
    `<!doctype html><html><head><link rel="stylesheet" href="assets/styles.css">${extra}</head><body class="x"></body></html>`;

  it("finds the stylesheets a page links from its own folder", () => {
    const { tags } = scanPage(
      `<link rel="stylesheet" href="assets/a.css?v=1"><link rel="preload stylesheet" href="b.css"><link rel="stylesheet" href="https://x.test/c.css"><link rel="stylesheet" href="//x.test/d.css"><link rel="stylesheet" href="/e.css"><link rel="stylesheet" href="../f.css"><link rel="icon" href="g.css"><link rel="stylesheet">`
    );
    expect(localStylesheets(tags).map((link) => link.href)).toEqual(["assets/a.css", "b.css"]);
  });

  it("reads a linked sheet like the page's own style blocks", () => {
    expect(templateRoleFindings(linked())).toEqual([]);
    const findings = templateRoleFindings(linked(), [SHEET]);
    expect(findings).toHaveLength(5);
    expect(findings).toEqual(
      expect.arrayContaining(["2: :root --ink: #1b1b1b", "3: .hot color: #c96442"])
    );
  });

  it("binds the sheet and the page together and hands the sheet back rewritten", () => {
    const html = linked(
      "<style>.card{border:1px solid #1b1b1b;font-family:Inter,sans-serif}</style>"
    );
    const bound = bindTemplatePage(
      html,
      roles({ colors, fonts: { Inter: "body" } }),
      "demo",
      new Map([["assets/styles.css", SHEET]])
    );
    const css = bound.sheets.get("assets/styles.css");
    expect(css).toContain("@layer defaults{:root{--paper:var(--bg);--ink:var(--fg);");
    expect(css).toContain("--bg: #f4efe6");
    expect(css).toContain(".hot{color:var(--accent)}");
    expect(bound.html).toContain(".card{border:1px solid var(--fg);font-family:var(--font-body)}");
    expect(bound.html).not.toContain("--bg: #f4efe6");
    expect(templateRoleFindings(bound.html, [...bound.sheets.values()])).toEqual([]);
  });

  it("puts the defaults into the sheet when the page has no style block of its own", () => {
    const bound = bindTemplatePage(
      linked(),
      roles({ colors: { ...colors, "#fff": "surface" } }),
      "demo",
      new Map([["assets/styles.css", `@import url(a.css);\n${SHEET}.c{background:#fff}`]])
    );
    const css = bound.sheets.get("assets/styles.css");
    expect(css.startsWith("@import url(a.css);\n")).toBe(true);
    expect(css).toContain("--surface: #ffffff");
    expect(bound.html).not.toContain("@layer");
  });

  it("stages the rewritten sheet beside the page", () => {
    const dir = makeTempDirSync("design-pack-sheet-");
    const folder = "skills/design-website/templates/own";
    const authored = path.join(dir, "authored");
    mkdirSync(path.join(dir, "out", folder, "assets"), { recursive: true });
    mkdirSync(path.join(authored, folder), { recursive: true });
    writeFileSync(path.join(dir, "out", folder, "example.html"), linked());
    writeFileSync(path.join(dir, "out", folder, "assets/styles.css"), SHEET);
    writeFileSync(path.join(authored, folder, "roles.json"), JSON.stringify({ colors }));
    const templates = [{ id: "own", outputType: "website" }];
    const skills = { website: "design-website" };
    bindStagedTemplates(path.join(dir, "out"), authored, templates, skills);
    expect(readFileSync(path.join(dir, "out", folder, "assets/styles.css"), "utf8")).toContain(
      "--paper:var(--bg)"
    );
    const [entry] = stagedTemplateEntries(path.join(dir, "out"), templates, skills);
    expect(entry.sheets).toHaveLength(1);
    expect(checkStagedTemplates([entry], () => {})).toEqual({ checked: 1 });
  });
});

describe("private font tokens", () => {
  const fonts = { Inter: "body", "Caveat Brush": "--font-script", cursive: "--font-script" };

  it("accepts a private token next to the roles and refuses a schema name spelled as one", () => {
    expect(roles({ fonts }).fonts.get("caveat brush")).toBe("--font-script");
    for (const bad of ["--font-display", "--accent", "script", "--"]) {
      expect(() => roles({ fonts: { Hand: bad } }), bad).toThrow(/private token/);
    }
  });

  it("binds a named family to its private token and declares the default beside the roles", () => {
    const out = bind(
      page(".a{font-family:'Caveat Brush',cursive}.b{font:700 20px/1 Inter,sans-serif}"),
      { fonts }
    );
    const css = cssOf(out);
    expect(css).toContain(".a{font-family:var(--font-script)}");
    expect(css).toContain("--font-script: 'Caveat Brush',cursive");
    expect(css).toContain("--font-body: Inter,sans-serif");
    expect(templateRoleFindings(out)).toEqual([]);
  });

  it("keeps a private token the page declares on its root and reads through", () => {
    const html = page(
      `:root{--hand:'Patrick Hand',cursive;--bg:#f4efe6}.a{font:16px/1.5 var(--hand)}`
    );
    expect(templateRoleFindings(bind(html, { colors }))).toEqual([]);
    expect(templateRoleFindings(page(".a{--hand:'Patrick Hand';font-family:var(--hand)}"))).toEqual(
      ["4: .a --hand: 'Patrick Hand'"]
    );
  });

  it("does not let a private token hold a color literal", () => {
    const findings = templateRoleFindings(page("@layer defaults{:root{--font-script:#c96442}}"));
    expect(findings).toEqual(["3: :root --font-script: #c96442"]);
  });
});

describe("staging check", () => {
  it("fails on a finding in any template and skips media that cannot link a stylesheet", () => {
    const page = "<style>.card{color:#c96442}</style>";
    const entry = (outputType) => ({ key: `x/${outputType}`, outputType, html: page });
    expect(() => checkStagedTemplates([entry("website")], () => {})).toThrow(/x\/website/);
    expect(checkStagedTemplates([entry("html_email")], () => {})).toEqual({ checked: 0 });
  });
});
