import { describe, expect, it } from "vitest";

import { contrastOn } from "../packages/runtime/src/design/design-on-roles.ts";
import { bindTemplateRoles, readTemplateRoles } from "./design-pack-template-roles.mjs";

const roles = (json) => readTemplateRoles(json, "demo/roles.json");
const bind = (css, json) =>
  bindTemplateRoles(
    `<!doctype html><html><head><style>${css}</style></head><body></body></html>`,
    roles(json),
    "demo"
  );
const cssOf = (html) => /<style>([\s\S]*?)<\/style>/.exec(html)[1];
const rule = (css, selector) =>
  new RegExp(
    `(?:^|\\n|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`
  ).exec(css)?.[1] ?? null;

const PAGE = `
:root { --ink: #0a0a0a; --paper: #f4efe6; --gold: #e8a33d; --teal: #2d7e73; --snow: #fafafa; }
body { background: var(--paper); color: var(--ink); }
.card { background: var(--gold); color: var(--ink); }
.card .n { color: var(--ink); border-bottom: 2px solid var(--ink); }
.chip { background: var(--teal); color: var(--snow); }
.tint { background: color-mix(in srgb, var(--gold) 30%, transparent); color: #0a0a0a; }
`;
const COLORS = {
  "#0a0a0a": "fg",
  "#f4efe6": "bg",
  "#e8a33d": "warn",
  "#2d7e73": "success",
  "#fafafa": "surface"
};

describe("roles.json contexts", () => {
  it("reads selectors, literals, template tokens and declarations", () => {
    const { contexts } = roles({
      colors: COLORS,
      contexts: {
        ".card  .n,.chip": {
          "#0a0a0a": "warn-on",
          "var(--ink)": "on(var(--warn))",
          "--ink": "warn-on"
        }
      }
    });
    const entry = contexts.get(".card .n, .chip");
    expect(entry.colors.get("#0a0a0a").role).toBe("warn-on");
    expect(entry.vars.get("--ink").expr).toBe(contrastOn("var(--warn)"));
    expect(entry.decls.get("--ink").expr).toBe("var(--warn-on)");
  });

  it("matches a key against a rule in any spelling of commas and combinators", () => {
    const page = (prelude) =>
      cssOf(
        bind(`:root{--ink:#0a0a0a} ${prelude}{color:#0a0a0a}`, {
          colors: { "#0a0a0a": "fg" },
          contexts: { ".a>.b ,.c": { "#0a0a0a": "accent" } }
        })
      );
    for (const prelude of [".a > .b, .c", ".a>.b,.c", ".a >\n .b ,\n.c"]) {
      expect(rule(page(prelude), prelude)).toContain("var(--accent)");
    }
  });

  it("refuses what cannot be a context", () => {
    const bad = (contexts) => () => roles({ contexts });
    expect(bad({ ".a": { "No pe": "fg" } })).toThrow(/not a color literal/);
    expect(bad({ ".a": { "--fg": "bg" } })).toThrow(/does not redeclare a role/);
    expect(bad({ ".a": { "#fff@40%": "fg" } })).toThrow(/alpha/);
    expect(bad({ ".a{}": { "#fff": "fg" } })).toThrow(/plain selector/);
    expect(bad({ ".a": { "#fff": "color-mix(in srgb, red, var(--fg))" } })).toThrow(/expression/);
    expect(bad({ ".a": "fg" })).toThrow(/must map literals/);
  });
});

describe("structural default", () => {
  const out = cssOf(bind(PAGE, { colors: COLORS }));

  it("gives the text of a rule on a ground role the ground's on-role", () => {
    expect(rule(out, ".card")).toContain("color: var(--warn-on)");
    expect(rule(out, ".chip")).toContain("color: var(--success-on)");
  });

  it("defaults the on-role to the literal the text had, so the plain page is unchanged", () => {
    expect(out).toMatch(/--warn-on: #0a0a0a/);
    expect(out).toMatch(/--success-on: #fafafa/);
  });

  it("leaves descendants, other grounds and tints to colors", () => {
    expect(rule(out, ".card .n")).toContain("color: var(--ink)");
    expect(rule(out, "body")).toContain("color: var(--ink)");
    expect(rule(out, ".tint")).toContain("color: var(--fg)");
  });

  it("is overridden by the rule's context", () => {
    const html = cssOf(
      bind(PAGE, { colors: COLORS, contexts: { ".card": { "var(--ink)": "fg" } } })
    );
    expect(rule(html, ".card")).toContain("color: var(--fg)");
    expect(html).not.toMatch(/--warn-on/);
  });

  it("fails when two rules on one ground family put different inks on its on-role", () => {
    const clash = `${PAGE}.pill { background: var(--gold); color: var(--paper); }`;
    expect(() => bind(clash, { colors: COLORS })).toThrow(/role warn-on .*#0a0a0a, #f4efe6/s);
  });
});

describe("contexts", () => {
  it("maps a literal differently inside the rules of its selector only", () => {
    const html = cssOf(
      bind(PAGE, {
        colors: COLORS,
        contexts: { ".tint": { "#0a0a0a": "warn-on" } }
      })
    );
    expect(rule(html, ".tint")).toContain("color: var(--warn-on)");
    expect(rule(html, "body")).toContain("color: var(--ink)");
  });

  it("replaces a template token read in the rule and defaults the role to its literal", () => {
    const html = cssOf(
      bind(PAGE, { colors: COLORS, contexts: { ".card .n": { "var(--ink)": "warn-on" } } })
    );
    expect(rule(html, ".card .n")).toContain("color: var(--warn-on)");
    expect(rule(html, ".card .n")).toContain("2px solid var(--warn-on)");
    expect(html).toMatch(/--warn-on: #0a0a0a/);
  });

  it("re-declares a template token in the rule so descendants follow", () => {
    const html = cssOf(
      bind(`${PAGE}.deck .card { background: var(--gold); }`, {
        colors: COLORS,
        contexts: { ".deck .card": { "--ink": "warn-on" } }
      })
    );
    expect(rule(html, ".deck .card")).toMatch(
      /background: var\(--gold\);\s*--ink: var\(--warn-on\);/
    );
    expect(html).toMatch(/--warn-on: #0a0a0a/);
  });

  it("declares a property in the rule, so inheriting descendants follow", () => {
    const html = cssOf(
      bind(PAGE, {
        colors: COLORS,
        contexts: { ".tint": { "#0a0a0a": "fg", color: "warn-on", "--ink": "warn-on" } }
      })
    );
    expect(rule(html, ".tint")).toMatch(/color: var\(--fg\);\s*color: var\(--warn-on\);/);
    expect(html).toMatch(/--warn-on: #0a0a0a/);
  });

  it("derives a contrast pick for an expression ground, without a literal default", () => {
    const html = cssOf(
      bind(PAGE, {
        colors: COLORS,
        contexts: {
          ".tint": { "#0a0a0a": "on(color-mix(in srgb, var(--warn) 30%, var(--bg)))" }
        }
      })
    );
    expect(rule(html, ".tint")).toContain(
      contrastOn("color-mix(in srgb, var(--warn) 30%, var(--bg))")
    );
  });

  it("defaults an on-role whose token holds no literal to the contrast pick of its ground", () => {
    const page = `:root { --ink: color-mix(in srgb, #000 90%, #fff); --gold: #e8a33d; }
.card { background: var(--gold); } .card .n { color: var(--ink); }`;
    const html = cssOf(
      bind(page, {
        colors: { "#e8a33d": "warn" },
        contexts: { ".card .n": { "var(--ink)": "warn-on" } }
      })
    );
    expect(html).toContain(`--warn-on: ${contrastOn("var(--warn)")}`);
  });

  it("fails on a selector or a key the page does not have", () => {
    expect(() =>
      bind(PAGE, { colors: COLORS, contexts: { ".nowhere": { "#0a0a0a": "fg" } } })
    ).toThrow(/contexts\["\.nowhere"\]: no rule with that selector/);
    expect(() =>
      bind(PAGE, { colors: COLORS, contexts: { ".card": { "#123456": "fg" } } })
    ).toThrow(/\["#123456"\]: not in that rule/);
    expect(() =>
      bind(PAGE, { colors: COLORS, contexts: { ".chip": { "var(--ink)": "fg" } } })
    ).toThrow(/not read in that rule/);
  });
});

describe("contexts on style attributes", () => {
  const BODY = `
<div class="deck"><span class="pill" style="background:var(--gold); color:var(--ink)">a</span>
<span class="pill" style="background:var(--teal); color:var(--snow)">b</span>
<span class="pill" style="background:var(--gold); color:var(--ink)">c</span>
<svg><circle class="dot" fill="#0a0a0a" stroke="#f4efe6"/><animate fill="freeze"/></svg></div>`;
  const page = (contexts) =>
    bindTemplateRoles(
      `<!doctype html><html><head><style>${PAGE}</style></head><body>${BODY}</body></html>`,
      roles({ colors: COLORS, contexts }),
      "demo"
    );
  const pills = (html) =>
    [...html.matchAll(/<span class="pill" style="([^"]*)"/g)].map((m) => m[1]);

  it("maps a token read in the style attribute of the elements a key selects", () => {
    const [first, second, third] = pills(
      page({ '.pill[style*="background:var(--gold)"]': { "var(--ink)": "warn-on" } })
    );
    expect(first).toBe("background:var(--gold); color:var(--warn-on)");
    expect(second).toBe("background:var(--teal); color:var(--snow)");
    expect(third).toBe(first);
    expect(page({ '.pill[style*="--gold"]': { "var(--ink)": "warn-on" } })).toMatch(
      /--warn-on: #0a0a0a/
    );
  });

  it("addresses elements by position and by their ancestors", () => {
    const [first, second, third] = pills(
      page({
        ".deck > .pill:nth-child(odd)": { "var(--ink)": "fg" },
        ".pill:nth-child(2n)": { "var(--snow)": "bg" }
      })
    );
    expect(first).toContain("color:var(--fg)");
    expect(second).toContain("color:var(--bg)");
    expect(third).toContain("color:var(--fg)");
    const sibling = pills(page({ ".pill + .pill ~ .pill": { "var(--ink)": "fg" } }));
    expect(sibling.map((style) => style.includes("var(--fg)"))).toEqual([false, false, true]);
  });

  it("maps color literals of SVG presentation attributes, never the timing attribute", () => {
    const html = page({ ".dot": { "#0a0a0a": "accent", "#f4efe6": "on(var(--accent))" } });
    expect(html).toMatch(
      /<circle class="dot" fill="var\(--accent\)" stroke="color\(from var\(--accent\)/
    );
    expect(html).toContain('<animate fill="freeze"');
  });

  it("combines the keys that select one element: the first to map a token wins", () => {
    const [first] = pills(
      page({
        '.pill[style*="--gold"]': { "var(--ink)": "fg" },
        ".pill:first-child": { "var(--gold)": "surface" }
      })
    );
    expect(first).toBe("background:var(--surface); color:var(--fg)");
    expect(() =>
      page({
        '.pill[style*="--gold"]': { "var(--ink)": "fg" },
        ".pill:first-child": { "var(--ink)": "bg" }
      })
    ).toThrow(/\["var\(--ink\)"\]: not read/);
  });

  it("fails on a key that selects no element with style attributes and no rule", () => {
    expect(() => page({ ".pill:first-child + .nowhere": { "var(--ink)": "fg" } })).toThrow(
      /no rule with that selector, and no element with style attributes/
    );
    expect(() => page({ ".pill": { "var(--nowhere)": "fg" } })).toThrow(/not read/);
  });

  it("says what to key instead when a role name is keyed and the page's source does not read it", () => {
    expect(() => page({ ".pill": { "var(--warn)": "fg" } })).toThrow(
      /--warn is a role.*key the literal or the template token/
    );
  });
});

describe("properties of a context on style attributes", () => {
  const BODY = `
<p class="note" style="font-size:24px; opacity:0.6; text-transform:uppercase">a</p>
<p class="note" style="color:#0a0a0a">b</p>
<svg><circle class="mark" fill="#0a0a0a"/></svg>`;
  const page = (contexts, body = BODY) =>
    bindTemplateRoles(
      `<!doctype html><html><head><style>${PAGE}</style></head><body>${body}</body></html>`,
      roles({ colors: COLORS, contexts }),
      "demo"
    );
  const notes = (html) => [...html.matchAll(/<p class="note" style="([^"]*)"/g)].map((m) => m[1]);
  const SWITCH = /--sw-[0-9a-f]{8}/;

  it("replaces a number the attribute has and adds a color it lacks", () => {
    const [first, second] = notes(
      page({
        ".note": { "style:opacity": "system(1, .6)", "style:color": "fade(fg, 60%, opacity)" }
      })
    );
    expect(first).toMatch(
      /^(?:--sw-[0-9a-f]{8}: var\(--design-system\) [^;]+;){2}color: var\(--sw-/
    );
    expect(first).toMatch(/opacity:var\(--sw-[0-9a-f]{8}, \.6\); text-transform:uppercase$/);
    expect(first).not.toContain("opacity:0.6");
    expect(second).toMatch(/;color:var\(--sw-[0-9a-f]{8}, var\(--fg\)\)$/);
    expect(second).not.toContain("opacity");
  });

  it("refuses a number that differs from what the key reads without a system", () => {
    expect(() => page({ ".note": { "style:opacity": "system(1, .5)" } })).toThrow(
      /reads \.5 without a system, the style attribute says 0\.6/
    );
  });

  it("fails on a property no rule and no element takes", () => {
    expect(() => page({ ".mark": { "style:opacity": "system(1, .6)" } })).toThrow(
      /\["style:opacity"\]: no element it selects has a style attribute/
    );
    expect(() =>
      page({ ".note": { "style:color": "fg" }, ".nowhere": { "style:color": "fg" } })
    ).toThrow(/contexts\["\.nowhere"\]/);
  });

  it("keeps a plain property key for the rule: it is dead when no rule has the selector", () => {
    expect(() => page({ ".note": { color: "fg" } })).toThrow(
      /\["color"\]: no rule with that selector takes it \(an element's style attribute is "style:color"\)/
    );
  });

  it("gives an element with only a presentation attribute a style attribute for a property", () => {
    const html = page({ ".mark": { "style:color": "accent" } });
    expect(html).toMatch(
      /<circle style="color: var\(--accent\);" class="mark" fill="var\(--fg\)"\/>/
    );
    expect(SWITCH.test(html)).toBe(false);
  });
});
