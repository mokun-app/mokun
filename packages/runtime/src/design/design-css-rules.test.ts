import { describe, expect, it } from "vitest";

import { declarationsOf, parseCss, styleRules } from "./design-css-rules.js";

const inLayerOrMedia = (prelude: string): boolean => /^@(?:layer|media)\b/i.test(prelude);

describe("styleRules", () => {
  it("reads the rules that follow an @import statement", () => {
    const css = "@import url('f.css?a=1;b=2');\n@layer defaults{:root{--a:1}}\n.b{c:d}";
    expect(styleRules(css, inLayerOrMedia)).toEqual([
      { selectors: [":root"], body: "--a:1", layered: true },
      { selectors: [".b"], body: "c:d" }
    ]);
  });

  it("keeps commas, braces and semicolons of strings, comments and parentheses to themselves", () => {
    const css =
      '/* a { b } */ a[x="1,2"], b:is(c, d){content:"};{";/* ; */ e:f(g;h)} @keyframes k{to{x:y}}';
    expect(styleRules(css, inLayerOrMedia)).toEqual([
      { selectors: ['a[x="1,2"]', "b:is(c, d)"], body: 'content:"};{"; e:f(g;h)' }
    ]);
  });
});

describe("declarationsOf", () => {
  it("splits at the semicolons outside quotes, comments and parentheses", () => {
    expect(declarationsOf("a:url(x;y);b:'c;d';/* ; */e:f")).toEqual([
      "a:url(x;y)",
      "b:'c;d'",
      "/* ; */e:f"
    ]);
  });
});

describe("parseCss", () => {
  it("records offsets so a value can be spliced", () => {
    const css = "a{color:red !important;--x: 1}";
    const rule = parseCss(css)[0];
    if (rule?.kind !== "block") throw new Error("expected a block");
    const [color] = rule.items;
    if (color?.kind !== "declaration") throw new Error("expected a declaration");
    expect(css.slice(color.valueStart, color.valueEnd)).toBe("red");
  });
});
