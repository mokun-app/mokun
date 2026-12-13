import { describe, expect, it } from "vitest";

import { contrastOn } from "../packages/runtime/src/design/design-on-roles.ts";
import { compile, leftoverFunctions } from "./design-pack-switch.mjs";
import {
  bindTemplateRoles,
  readTemplateRoles,
  templateRoleFindings
} from "./design-pack-template-roles.mjs";

const TOKEN = /--sw-[0-9a-f]{8}/;
const page = (css, body = "") =>
  `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`;
const bind = (css, json, body) =>
  bindTemplateRoles(page(css, body), readTemplateRoles(json, "demo/roles.json"), "demo");
const cssOf = (html) => /<style>([\s\S]*?)<\/style>/.exec(html)[1];

describe("compile", () => {
  it("turns system(<with>, <without>) into the toggle pattern and one token to declare", () => {
    const entry = compile("system(muted, fg)", "color", "t");
    const [token] = entry.switches;
    expect(entry.expr).toBe(`var(${token.name}, var(--fg))`);
    expect(token.value).toBe("var(--design-system) var(--muted)");
    expect(token.name).toMatch(/^--sw-[0-9a-f]{8}$/);
    expect(entry.defaultRole).toBe("fg");
    expect(entry.role).toBeNull();
    expect(compile("system(muted, fg)", "color", "t").switches[0].name).toBe(token.name);
    expect(compile("system(muted, bg)", "color", "t").switches[0].name).not.toBe(token.name);
  });

  it("expands functions anywhere in a value, innermost first", () => {
    const entry = compile(
      "color-mix(in oklab, on(var(--accent)), system(fg-2, color-mix(in srgb, var(--fg) 70%, transparent)) 20%)",
      "color",
      "t"
    );
    expect(entry.expr).toContain(contrastOn("var(--accent)"));
    expect(entry.expr).not.toMatch(/\bon\(|system\(/);
    expect(entry.switches).toHaveLength(1);
    const nested = compile("system(on(var(--bg)), system(muted, fg))", "color", "t");
    expect(nested.switches).toHaveLength(2);
  });

  it("fades by the role: the page ink steps down a tier, any other ink keeps its role", () => {
    const withSystem = (text) => compile(text, "color", "t").switches.at(-1).value;
    expect(withSystem("fade(fg, 58%)")).toBe("var(--design-system) var(--muted)");
    expect(withSystem("fade(fg, 85%)")).toBe("var(--design-system) var(--fg-2)");
    expect(withSystem("fade(fg-2, 50%)")).toBe("var(--design-system) var(--muted)");
    expect(withSystem("fade(accent-on, 64%)")).toBe("var(--design-system) var(--accent-on)");
    expect(withSystem("fade(bg, .6)")).toBe("var(--design-system) var(--bg)");
    expect(withSystem("fade(color-mix(in srgb, var(--fg), var(--bg)), 60%)")).toBe(
      "var(--design-system) color-mix(in srgb, var(--fg), var(--bg))"
    );
    const plain = compile("fade(accent-on, 64%)", "color", "t");
    expect(plain.expr).toMatch(
      /^var\(--sw-[0-9a-f]{8}, color\(from var\(--accent-on\) srgb r g b \/ calc\(alpha \* 0\.64\)\)\)$/
    );
    expect(plain.defaultRole).toBe("accent-on");
  });

  it("fades an element's opacity: the color keeps its ink without a system", () => {
    const entry = compile("fade(fg, 60%, opacity)", "color", "t");
    expect(entry.expr).toMatch(/^var\(--sw-[0-9a-f]{8}, var\(--fg\)\)$/);
    expect(entry.switches[0].value).toBe("var(--design-system) var(--muted)");
    const number = compile("system(1, .6)", "number", "t");
    expect(number.expr).toMatch(/^var\(--sw-[0-9a-f]{8}, \.6\)$/);
    expect(number.switches[0].value).toBe("var(--design-system) 1");
  });

  it("refuses malformed calls and values", () => {
    const bad =
      (text, kind = "color") =>
      () =>
        compile(text, kind, "t");
    expect(bad("system(fg)")).toThrow(/takes/);
    expect(bad("fade(fg)")).toThrow(/takes/);
    expect(bad("fade(fg, 60%, dim)")).toThrow(/takes/);
    expect(bad("fade(fg, 160%)")).toThrow(/takes/);
    expect(bad("on(fg, bg)")).toThrow(/one color/);
    expect(bad("system(red, fg)")).toThrow(/role|expression/);
    expect(bad("system(fg, bg")).toThrow(/unbalanced/);
    expect(bad("on(fg)", "number")).toThrow(/color function/);
    expect(bad("0.6 solid", "number")).toThrow(/number/);
  });
});

describe("leftoverFunctions", () => {
  it("finds a mapping function left in a value but not in a string or url()", () => {
    expect(leftoverFunctions("color-mix(in oklab, on(var(--accent)), red)")).toEqual(["on()"]);
    expect(leftoverFunctions('url("a/fade(x).png") "system(a, b)" var(--on)')).toEqual([]);
    expect(leftoverFunctions("var(--sw-0a1b2c3d, rgb(0 0 0))")).toEqual([]);
  });
});

const PAGE_CSS = `
:root { --ink: #1b1b1b; --paper: #f4efe6; --acc: #c96442; }
body { background: var(--paper); color: var(--ink); }
.sub { color: rgba(27,27,27,.58); }
.dim { color: var(--ink); opacity: .6; }
.hero { background: var(--acc); color: #ffffff; }
.hero .meta { color: rgba(255,255,255,.7); }
`;
const COLORS = {
  "#1b1b1b": "fg",
  "#f4efe6": "bg",
  "#c96442": "accent",
  "#1b1b1b@58%": "fade(fg, 58%)",
  "#ffffff@70%": "fade(accent-on, 70%)"
};

describe("bound pages", () => {
  const html = bind(
    PAGE_CSS,
    {
      colors: COLORS,
      contexts: { ".dim": { color: "fade(fg, 60%, opacity)", opacity: "system(1, .6)" } }
    },
    '<p class="sub">a</p><p class="dim">b</p>'
  );
  const css = cssOf(html);

  it("reads each fade through its token, declared in the rule that reads it", () => {
    const sub = /\.sub\s*\{([^}]*)\}/.exec(css)[1];
    const token = TOKEN.exec(sub)[0];
    expect(sub).toContain(
      `color: var(${token}, color(from var(--fg) srgb r g b / calc(alpha * 0.58)))`
    );
    expect(sub).toContain(`${token}: var(--design-system) var(--muted)`);
    const meta = /\.hero \.meta\s*\{([^}]*)\}/.exec(css)[1];
    expect(meta).toMatch(
      /color: var\(--sw-[0-9a-f]{8}, color\(from var\(--accent-on\) srgb r g b \/ calc\(alpha \* 0\.7\)\)\)/
    );
    expect(meta).toMatch(/--sw-[0-9a-f]{8}: var\(--design-system\) var\(--accent-on\)/);
  });

  it("adds the opacity and color a context sets, with their tokens", () => {
    const dim = /\.dim\s*\{([^}]*)\}/.exec(css)[1];
    expect(dim).toMatch(/opacity: var\(--sw-[0-9a-f]{8}, \.6\)/);
    expect(dim).toMatch(/color: var\(--sw-[0-9a-f]{8}, var\(--fg\)\)/);
    expect(dim.match(/--sw-[0-9a-f]{8}: var\(--design-system\)/g)).toHaveLength(2);
  });

  it("declares the marker as initial in the defaults layer, and the plain defaults stay", () => {
    expect(css).toMatch(/@layer defaults\{:root\{--design-system: initial;/);
    expect(css).toContain("--accent-on: #ffffff");
    expect(css).toContain("--fg: #1b1b1b");
  });

  it("conforms to the contract", () => {
    expect(templateRoleFindings(html)).toEqual([]);
  });

  it("does not declare the marker for a page that uses no switch", () => {
    const plain = cssOf(bind(PAGE_CSS, { colors: { "#1b1b1b": "fg" } }));
    expect(plain).not.toContain("--design-system");
  });

  it("declares a root rule's tokens in the defaults layer", () => {
    const out = cssOf(
      bind(":root { --dim: rgba(27,27,27,.5); --ink: #1b1b1b; }", {
        colors: { "#1b1b1b": "fg", "#1b1b1b@50%": "fade(fg, 50%)" }
      })
    );
    expect(out).toMatch(/@layer defaults\{:root\{[^}]*--dim: var\(--sw-[0-9a-f]{8}, color\(from/);
    expect(out).toMatch(/--sw-[0-9a-f]{8}: var\(--design-system\) var\(--muted\)/);
  });

  it("writes the tokens into a style attribute", () => {
    const styled = bind(
      ":root { --ink: #1b1b1b; }",
      { colors: { "#1b1b1b": "fg", "#1b1b1b@40%": "fade(fg, 40%)" } },
      '<p style="color: rgba(27,27,27,.4)">x</p>'
    );
    expect(styled).toMatch(
      /style="--sw-[0-9a-f]{8}: var\(--design-system\) var\(--muted\);color: var\(--sw-[0-9a-f]{8}, color\(from/
    );
  });

  it("moves an SVG presentation attribute that needs a token into the style attribute", () => {
    const roles = { colors: { "#1b1b1b": "fg", "#1b1b1b@40%": "fade(fg, 40%)" } };
    const css = ":root { --ink: #1b1b1b; }";
    const plain = bind(css, roles, '<svg><rect fill="#1b1b1b" stroke="rgba(27,27,27,.4)"/></svg>');
    expect(plain).toMatch(
      /<rect fill="var\(--fg\)" style="--sw-[0-9a-f]{8}: var\(--design-system\) var\(--muted\);stroke: var\(--sw-[0-9a-f]{8}, color\(from[^"]*\);"\/>/
    );
    expect(plain).not.toMatch(/stroke="/);
    expect(templateRoleFindings(plain)).toEqual([]);
    const styled = bind(
      css,
      roles,
      '<svg><rect stroke="rgba(27,27,27,.4)" style="opacity:1"/></svg>'
    );
    expect(styled).toMatch(
      /style="--sw-[0-9a-f]{8}: [^"]*stroke: var\(--sw-[0-9a-f]{8}, [^"]*;opacity:1"/
    );
    expect(styled).not.toMatch(/stroke="/);
  });

  it("refuses to move an attribute a rule of the page also sets", () => {
    expect(() =>
      bind(
        ":root { --ink: #1b1b1b; }\nrect { stroke: #1b1b1b; }",
        { colors: { "#1b1b1b": "fg", "#1b1b1b@40%": "fade(fg, 40%)" } },
        '<svg><rect stroke="rgba(27,27,27,.4)"/></svg>'
      )
    ).toThrow(/beat that rule/);
  });

  it("keeps refusing the switch functions for script colors", () => {
    const html = `<!doctype html><html><head><style>:root{--ink:#1b1b1b}</style></head><body><script>ctx.fillStyle = "#1b1b1b";</script></body></html>`;
    expect(() =>
      bindTemplateRoles(
        html,
        readTemplateRoles({ colors: { "#1b1b1b": "fade(fg, 40%)" } }, "demo/roles.json"),
        "demo"
      )
    ).toThrow(/script/);
  });

  it("reads a section's own roles: the token is declared in the section's rule", () => {
    const out = cssOf(
      bind(
        ":root { --fg: #1b1b1b; --bg: #f4efe6; }\n.slide.dark { --fg: #f4efe6; --bg: #1b1b1b; }\n.slide.dark .sub { color: rgba(244,239,230,.6); }",
        { colors: { "#1b1b1b": "fg", "#f4efe6": "bg", "#f4efe6@60%": "fade(bg, 60%)" } }
      )
    );
    const sub = /\.slide\.dark \.sub\s*\{([^}]*)\}/.exec(out)[1];
    expect(sub).toMatch(/--sw-[0-9a-f]{8}: var\(--design-system\) var\(--root-bg\)/);
    expect(sub).toContain("color(from var(--root-bg) srgb r g b / calc(alpha * 0.6))");
  });
});

describe("contract finding for a leftover mapping function", () => {
  it("reports an unexpanded function and a switch token that is read but not declared", () => {
    const broken = page(
      ".a { color: color-mix(in oklab, on(var(--accent)), red); }\n.b { color: var(--sw-0a1b2c3d, #fff); }\n:root { --design-system: initial; }",
      '<p style="color: var(--sw-0a1b2c3d, red)">x</p>'
    );
    const findings = templateRoleFindings(broken).filter((f) => f.startsWith("8:"));
    expect(findings.some((f) => f.includes(".a color") && f.includes("on()"))).toBe(true);
    expect(findings.filter((f) => f.includes("--sw-0a1b2c3d"))).toHaveLength(2);
  });
});

describe("a switch in a page rule", () => {
  it("declares its token in the defaults layer, as a root rule's tokens are", () => {
    const css = "html, body { background: #1a1a1a; }\nbody { color: #f4efe6; }";
    const json = {
      colors: {
        "#1a1a1a": "system(color-mix(in oklab, var(--bg), var(--fg) 90%), fg)",
        "#f4efe6": "bg"
      }
    };
    const html = bind(css, json);
    const out = cssOf(html);
    const token = TOKEN.exec(out)[0];
    expect(out).toMatch(
      new RegExp(`@layer defaults\\{:root\\{[^}]*${token}: var\\(--design-system\\) color-mix`)
    );
    expect(/html, body\s*\{([^}]*)\}/.exec(out)[1]).toContain(
      `background: var(${token}, var(--fg))`
    );
    expect(/html, body\s*\{([^}]*)\}/.exec(out)[1]).not.toContain(`${token}:`);
    expect(templateRoleFindings(html)).toEqual([]);
  });
});

describe("var(--role) as a role, and tokens the page declares", () => {
  const css =
    ":root { --ink: #1b1b1b; --mark: #2d7e73; --cream: #f4efe6; }\n.a { color: var(--ink); background: var(--cream); }";

  it("gives a role read as var(--role) its default, like the bare name", () => {
    const entry = compile(
      "system(color-mix(in oklab, var(--success), var(--bg)), var(--success))",
      "color",
      "t"
    );
    expect(entry.defaultRole).toBe("success");
    const out = cssOf(
      bind(css, {
        colors: {
          "#1b1b1b": "fg",
          "#f4efe6": "bg",
          "#2d7e73": "system(color-mix(in oklab, var(--success), var(--bg)), var(--success))"
        }
      })
    );
    expect(out).toMatch(/--success: #2d7e73/);
    expect(
      templateRoleFindings(
        bind(css, { colors: { "#1b1b1b": "fg", "#f4efe6": "bg", "#2d7e73": "var(--success)" } })
      )
    ).toEqual([]);
  });

  it("reads a token the page declares inside a mapping, and refuses a name that exists nowhere", () => {
    const entry = compile("on(var(--cream))", "color", "t");
    expect(entry.reads).toEqual(["--cream"]);
    const out = cssOf(
      bind(css, {
        colors: { "#1b1b1b": "fg", "#f4efe6": "bg", "#2d7e73": "system(on(var(--cream)), accent)" }
      })
    );
    expect(out).toContain(contrastOn("var(--cream)"));
    expect(() =>
      bind(css, {
        colors: { "#1b1b1b": "fg", "#2d7e73": "color-mix(in srgb, var(--nowhere), var(--fg))" }
      })
    ).toThrow(/reads --nowhere, which is neither a role nor declared by the page/);
    expect(() => compile("color-mix(in srgb, var(--paper), #000)", "color", "t")).toThrow(
      /not a role/
    );
  });
});

describe("contract rule 9: a read needs a value without a system", () => {
  it("reports a role read that has no default in the page, and passes the ones that have", () => {
    const broken = page(
      ".a { color: color-mix(in oklab, var(--success), var(--fg)); }\n.b { color: var(--fg, red); background: var(--tint); }\n:root { --fg: #111; }"
    );
    const findings = templateRoleFindings(broken).filter((f) => f.startsWith("9:"));
    expect(findings).toHaveLength(2);
    expect(findings[0]).toContain("var(--success)");
    expect(findings[1]).toContain("var(--tint)");
    const fine = page(
      ":root { --fg: #111; --tint: #eee; --success: #0a0; }\n.a { color: color-mix(in oklab, var(--success), var(--fg)); background: var(--tint); }\n.b { --local: red; border-color: var(--local); }\n.c { color: var(--sw-0a1b2c3d, red); --sw-0a1b2c3d: var(--design-system) var(--muted); }"
    );
    expect(templateRoleFindings(fine).filter((f) => f.startsWith("9:"))).toEqual([]);
  });

  it("accepts a token a style attribute, an @property rule or a script sets", () => {
    const html = page(
      "@property --angle { syntax: '<angle>'; inherits: false; initial-value: 0deg; }\n:root { --fg: #111; }\n.a { transform: rotate(var(--angle)); width: var(--w); height: var(--i); }",
      '<i style="--i: 3px"></i><script>el.style.setProperty("--w", "4px")</script>'
    );
    expect(templateRoleFindings(html).filter((f) => f.startsWith("9:"))).toEqual([]);
  });
});
