import { describe, expect, it } from "vitest";

import { elementsByStart, matchesSelector, selectorKey } from "./design-pack-selector-match.mjs";

const HTML = `<html><body><main class="deck">
<section id="s1" data-theme="dark-ink"><p class="a" style="color: red">x</p><p class="b">y</p><p class="c">z</p></section>
<section id="s2"><p class="a">q</p></section>
</main></body></html>`;

const find = (selector) =>
  [...elementsByStart(HTML).values()].filter((el) => matchesSelector(el, selector));
const ids = (selector) => find(selector).map((el) => el.attrs.get("class") ?? el.attrs.get("id"));

describe("matchesSelector", () => {
  it("tests types, classes, ids and every attribute operator", () => {
    expect(ids("p.a")).toEqual(["a", "a"]);
    expect(ids("#s2")).toEqual(["s2"]);
    expect(ids('[data-theme="dark-ink"]')).toEqual(["s1"]);
    expect(ids("[data-theme|=dark]")).toEqual(["s1"]);
    expect(ids("[data-theme^=dark][data-theme$=ink]")).toEqual(["s1"]);
    expect(ids('p[style*="red"]')).toEqual(["a"]);
    expect(ids("[style*='']")).toEqual([]);
    expect(ids("[data-theme~=dark]")).toEqual([]);
  });

  it("follows descendant, child and sibling combinators", () => {
    expect(ids(".deck p")).toEqual(["a", "b", "c", "a"]);
    expect(ids(".deck > p")).toEqual([]);
    expect(ids("section > p.b")).toEqual(["b"]);
    expect(ids("p.a + p")).toEqual(["b"]);
    expect(ids("p.a ~ p")).toEqual(["b", "c"]);
    expect(ids("#s1 p, #s2 p")).toEqual(["a", "b", "c", "a"]);
  });

  it("counts positions among element siblings, of the same type or not", () => {
    expect(ids("p:first-child")).toEqual(["a", "a"]);
    expect(ids("p:last-child")).toEqual(["c", "a"]);
    expect(ids("section:only-child")).toEqual([]);
    expect(ids("p:only-child")).toEqual(["a"]);
    expect(ids("#s1 p:nth-child(2)")).toEqual(["b"]);
    expect(ids("#s1 p:nth-child(odd)")).toEqual(["a", "c"]);
    expect(ids("#s1 p:nth-child(-n+2)")).toEqual(["a", "b"]);
    expect(ids("section:nth-of-type(2)")).toEqual(["s2"]);
  });

  it("matches nothing for a selector it cannot read", () => {
    expect(ids("p:hover")).toEqual([]);
    expect(ids("p::before")).toEqual([]);
  });
});

describe("selectorKey", () => {
  it("writes a selector list in one spelling whatever the whitespace", () => {
    const one = ".a > .b, .c .d + .e";
    expect(selectorKey(".a>.b ,.c   .d+.e")).toBe(one);
    expect(selectorKey("  .a >\n .b,\n.c .d +.e ")).toBe(one);
    expect(selectorKey(one)).toBe(one);
  });

  it("keeps strings, brackets and functions verbatim", () => {
    expect(selectorKey('.pill[style*="color:var(--x),  y"]>b')).toBe(
      '.pill[style*="color:var(--x),  y"] > b'
    );
    expect(selectorKey(":is(.a,.b)>.c")).toBe(":is(.a,.b) > .c");
  });
});
