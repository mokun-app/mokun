import { describe, expect, it } from "vitest";

import { applyDesignEdit, readDesignTokens, readEditRules } from "./design-edits.js";

const PAGE = `<!doctype html><html><head><title>A</title>
<style>:root { --accent: #d9480f; --radius: 8px; --font: "Inter"; } body { color: var(--accent); }</style>
</head><body><h1 class="hero">Welcome &amp; hello</h1><p>Start</p><p>Start</p></body></html>`;

function ok(result: ReturnType<typeof applyDesignEdit>): string {
  if (!result.ok) throw new Error(result.error);
  return result.html;
}

describe("design edits", () => {
  it("writes style edits into one block at the end of <head>, mergeable and removable", () => {
    const once = ok(
      applyDesignEdit(PAGE, {
        kind: "style",
        selector: "h1.hero",
        props: { color: "#112233", "font-size": "48px" }
      })
    );
    expect(once).toContain(
      '<style id="mokun-design-edits">\nh1.hero { color: #112233 !important; font-size: 48px !important; }\n</style>\n</head>'
    );
    const twice = ok(
      applyDesignEdit(once, { kind: "style", selector: "h1.hero", props: { "font-size": "" } })
    );
    expect(readEditRules(twice).get("h1.hero")).toEqual(new Map([["color", "#112233"]]));
    expect(twice.match(/mokun-design-edits/g)).toHaveLength(1);
    const cleared = ok(
      applyDesignEdit(twice, { kind: "style", selector: "h1.hero", props: { color: "" } })
    );
    expect(cleared).toBe(PAGE);
  });

  it("refuses properties, values and selectors that could break out of the block", () => {
    expect(
      applyDesignEdit(PAGE, { kind: "style", selector: "h1", props: { position: "fixed" } })
    ).toMatchObject({ code: "edit_property_refused", args: { property: "position" } });
    expect(
      applyDesignEdit(PAGE, { kind: "style", selector: "h1", props: { color: "red; } body {" } })
    ).toMatchObject({ code: "edit_value_refused", args: { value: "red; } body {" } });
    expect(
      applyDesignEdit(PAGE, { kind: "style", selector: "h1 } </style>", props: { color: "red" } })
    ).toMatchObject({ code: "edit_not_styleable" });
    expect(applyDesignEdit(PAGE, { kind: "tokens", vars: { accent: "red" } })).toMatchObject({
      code: "edit_not_a_token",
      error: "“accent” is not a design token."
    });
  });

  it("replaces text the source holds once, escaped or not, and refuses ambiguous text", () => {
    expect(
      ok(applyDesignEdit(PAGE, { kind: "text", from: "Welcome & hello", to: "Hi <there>" }))
    ).toContain('<h1 class="hero">Hi &lt;there&gt;</h1>');
    expect(
      ok(applyDesignEdit(PAGE, { kind: "text", from: "Welcome & hello", to: "Save $& more $1" }))
    ).toContain('<h1 class="hero">Save $&amp; more $1</h1>');
    expect(applyDesignEdit(PAGE, { kind: "text", from: "Start", to: "Go" })).toEqual({
      ok: false,
      code: "edit_text_ambiguous",
      args: { count: 2 },
      error: "This text appears 2 times in the page — ask Mokun to change the one you mean."
    });
    expect(applyDesignEdit(PAGE, { kind: "text", from: "Nowhere", to: "x" })).toMatchObject({
      ok: false
    });
  });

  it("leaves the system switch plumbing out of the page's tokens", () => {
    const page =
      "<style>@layer defaults{:root{--design-system:initial;--sw-0a1b2c3d:var(--design-system) #fff;--accent:#d9480f}}</style>";
    expect(readDesignTokens(page)).toEqual([{ name: "--accent", value: "#d9480f", kind: "color" }]);
  });

  it("reads the page's tokens with their kinds and the user's tweaks applied", () => {
    expect(readDesignTokens(PAGE)).toEqual([
      { name: "--accent", value: "#d9480f", kind: "color" },
      { name: "--radius", value: "8px", kind: "length" },
      { name: "--font", value: '"Inter"', kind: "text" }
    ]);
    const tweaked = ok(applyDesignEdit(PAGE, { kind: "tokens", vars: { "--radius": "16px" } }));
    expect(tweaked).toContain(":root { --radius: 16px; }");
    expect(readDesignTokens(tweaked)[1]).toEqual({
      name: "--radius",
      value: "16px",
      kind: "length",
      edited: true
    });
    expect(applyDesignEdit(PAGE, { kind: "tokens", vars: { color: "red" } })).toMatchObject({
      ok: false
    });
    expect(readDesignTokens("<p>no styles</p>")).toEqual([]);
  });

  it("accepts the selectors the picker emits, child combinators included", () => {
    const page = `<body><main><p>One</p><p>Two</p></main><section id="hero-1"><h1>Hi</h1><div class="card"><a href="#">Go</a></div></section><ul><li>a</li><li>b</li><li>c</li></ul></body>`;
    const result = ok(
      applyDesignEdit(page, {
        kind: "style",
        selector: "body > main > p:nth-of-type(2)",
        props: { color: "red !important" }
      })
    );
    expect(result).toContain("body > main > p:nth-of-type(2) { color: red !important; }");
    expect(result).not.toContain("!important !important");
    for (const selector of ["#hero-1 > h1", "section .card a", "ul > li:nth-child(3)", "*"]) {
      expect(
        applyDesignEdit(page, { kind: "style", selector, props: { color: "red" } }).ok,
        selector
      ).toBe(true);
    }
  });

  it("refuses a style edit whose selector names nothing in the page source, but still takes one back", () => {
    const missing = applyDesignEdit(PAGE, {
      kind: "style",
      selector: "body > main > p:nth-of-type(2)",
      props: { color: "red" }
    });
    expect(missing).toMatchObject({ ok: false, code: "edit_target_missing" });
    // A rule the page already carries can always be removed.
    const styled = ok(
      applyDesignEdit(PAGE, { kind: "style", selector: "h1.hero", props: { color: "red" } })
    );
    const stripped = ok(
      applyDesignEdit(styled.replace("<h1", "<h2").replace("</h1>", "</h2>"), {
        kind: "style",
        selector: "h1.hero",
        props: { color: "" }
      })
    );
    expect(readEditRules(stripped).size).toBe(0);
  });

  it("refuses selectors outside the grammar and unbalanced values", () => {
    for (const selector of [
      "p > ",
      "p[data-x]",
      "p, h1",
      "p { x",
      "p/**/",
      "a\\<b",
      "h1:hover",
      "p:nth-of-type(0)",
      ""
    ]) {
      expect(
        applyDesignEdit(PAGE, { kind: "style", selector, props: { color: "red" } }).ok,
        selector
      ).toBe(false);
    }
    for (const color of ['"red', "rgb(1,2,3", "red)", "'x\""]) {
      expect(
        applyDesignEdit(PAGE, { kind: "style", selector: "h1", props: { color } }).ok,
        color
      ).toBe(false);
    }
  });

  it("edits the text of the picked element, not a look-alike", () => {
    const edited = ok(
      applyDesignEdit(PAGE, {
        kind: "text",
        from: "Start",
        to: "Go",
        selector: "body > p:nth-of-type(2)"
      })
    );
    expect(edited).toContain("<p>Start</p><p>Go</p>");
  });

  it("never lets a text match inside an attribute break the page", () => {
    const page = '<html><body><img alt="Hello" title="x"><a title="Hello">Hello</a></body></html>';
    const edited = ok(applyDesignEdit(page, { kind: "text", from: "Hello", to: 'He said "hi"' }));
    expect(edited).toBe(
      '<html><body><img alt="Hello" title="x"><a title="Hello">He said "hi"</a></body></html>'
    );
  });

  it("keeps a token edit from overriding other themes and normalises !important", () => {
    const themed = `<html><head><style>:root{--bg:#fff} @media (prefers-color-scheme: dark){:root{--bg:#000}}</style></head><body></body></html>`;
    expect(readDesignTokens(themed)).toEqual([{ name: "--bg", value: "#fff", kind: "color" }]);
    const tweaked = ok(
      applyDesignEdit(themed, { kind: "tokens", vars: { "--bg": "#eee !important" } })
    );
    expect(tweaked).toContain(":root { --bg: #eee; }");
  });

  it("lets a linked system's tokens win over the page's layered defaults, whatever the order", () => {
    const page = `<html><head><link rel="stylesheet" href="design-system/tokens.css"><style>@layer defaults { :root { --bg: #f4efe6; --paper: #fff; } } :root { --pad: 8px; }</style></head><body></body></html>`;
    const tokens = readDesignTokens(page, (href) =>
      href === "design-system/tokens.css" ? ":root { --bg: #101216; --fg: #eee; }" : null
    );
    expect(tokens.map((t) => [t.name, t.value])).toEqual([
      ["--bg", "#101216"],
      ["--fg", "#eee"],
      ["--paper", "#fff"],
      ["--pad", "8px"]
    ]);
  });

  it("lets a later layered default replace an earlier layered one and an unlayered rule replace both", () => {
    const page = `<html><head><style>@layer defaults { :root { --a: 1; --b: 1 } } @layer defaults { :root { --a: 2 } } :root { --b: 3 } @layer defaults { :root { --b: 4 } }</style></head><body></body></html>`;
    expect(readDesignTokens(page).map((t) => [t.name, t.value])).toEqual([
      ["--a", "2"],
      ["--b", "3"]
    ]);
  });

  it("reads tokens from a linked local stylesheet", () => {
    const page = '<html><head><link rel="stylesheet" href="tokens.css"></head><body></body></html>';
    const tokens = readDesignTokens(page, (href) =>
      href === "tokens.css" ? "@layer base { :root { --gap: 12px; } } .x{--y:1}" : null
    );
    expect(tokens).toEqual([{ name: "--gap", value: "12px", kind: "length" }]);
  });
});
