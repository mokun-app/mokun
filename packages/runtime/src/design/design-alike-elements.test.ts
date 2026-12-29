import { describe, expect, it } from "vitest";

import { planAlikeChange } from "./design-alike-elements.js";
import { applyDesignEdit, readEditRules, type DesignEdit } from "./design-edits.js";
import { DESIGN_ALIKE_MAX_ELEMENTS } from "./design-edit-properties.js";

const page = (body: string, head = ""): string =>
  `<!doctype html><html><head><title>Plans</title>${head}</head><body>${body}</body></html>`;

const CARDS = page(
  `<main><div class="card wide" id="a">A</div><div class="wide card">B</div>` +
    `<div class="card wide">C</div><div class="card">D</div><section class="card wide">E</section></main>` +
    `<template><div class="card wide">T</div></template>` +
    `<div hidden><div class="card wide">H</div></div>` +
    `<script>document.write('<div class="card wide"></div>')</script>`
);

const plan = (
  html: string,
  selector: string,
  props: Record<string, string> = {},
  previous?: Record<string, string>
) => {
  const planned = planAlikeChange(html, readEditRules(html), { selector, props, previous });
  if (!planned.ok) throw new Error(planned.code);
  return { ...planned, reached: planned.targets.map((target) => target.selector) };
};

function edited(html: string, edit: DesignEdit): string {
  const result = applyDesignEdit(html, edit);
  if (!result.ok) throw new Error(result.code);
  return result.html;
}

const toAll = (
  html: string,
  selector: string,
  props: Record<string, string>,
  previous: Record<string, string> = {}
): string => edited(html, { kind: "style", selector, props, alike: true, previous });

const colors = (html: string): Array<string | undefined> =>
  [...readEditRules(html).values()].map((rule) => rule.get("color"));

describe("alike elements", () => {
  it("takes the same tag and class set, whatever the order, and leaves templates and hidden ones out", () => {
    const found = plan(CARDS, "#a");
    expect(found.reached).toEqual([
      "#a",
      "body > main > div:nth-of-type(2)",
      "body > main > div:nth-of-type(3)"
    ]);
    expect(found.kept).toEqual([]);
  });

  it("keeps a state class apart", () => {
    const html = page(`<nav><a class="tab on">1</a><a class="tab">2</a><a class="tab">3</a></nav>`);
    expect(plan(html, "body > nav > a:nth-of-type(1)").reached).toHaveLength(1);
    expect(plan(html, "body > nav > a:nth-of-type(2)").reached).toHaveLength(2);
  });

  it("without classes asks for the same parent kind and role, at any position", () => {
    const html = page(
      `<ul class="plans"><li>1</li><li>2</li><li role="separator">-</li></ul>` +
        `<ul class="plans"><li>3</li></ul><ul><li>4</li></ul>`
    );
    expect(plan(html, "body > ul:nth-of-type(1) > li:nth-of-type(2)").reached).toEqual([
      "body > ul:nth-of-type(1) > li:nth-of-type(2)",
      "body > ul:nth-of-type(1) > li:nth-of-type(1)",
      "body > ul:nth-of-type(2) > li"
    ]);
  });

  it("reaches the slides of a deck", () => {
    const html = page(
      `<deck-stage><section class="slide"><h2>One</h2></section>` +
        `<section class="slide"><h2>Two</h2></section></deck-stage>`
    );
    const written = toAll(html, "body > deck-stage > section:nth-of-type(1) > h2", {
      color: "#c00"
    });
    expect(written).toContain(
      "body > deck-stage > section:nth-of-type(2) > h2 { color: #c00 !important; }"
    );
  });

  it("keeps an element that sets a changed property differently, inline or in the edits block", () => {
    const html = page(
      `<p class="t" id="a">a</p><p class="t" style="color: red">b</p><p class="t" id="c">c</p>` +
        `<p class="t" style="margin: 0">d</p>`,
      `<style id="mokun-design-edits">\n#c { color: blue !important; }\n</style>`
    );
    const found = plan(html, "#a", { color: "#000" });
    expect(found.kept).toEqual(["body > p:nth-of-type(2)", "#c"]);
    expect(found.reached).toEqual(["#a", "body > p:nth-of-type(4)"]);
    expect(plan(html, "#a", { "margin-top": "4px" }).kept).toEqual(["body > p:nth-of-type(4)"]);
    expect(colors(toAll(html, "#a", { color: "#000" }))).toEqual(["blue", "#000", "#000"]);
  });

  it.each([
    ["background: #2f6f62", "background-color", "#1f4e8c"],
    ["font: 700 14px/1.2 serif", "font-size", "18px"],
    ["border-top-left-radius: 0", "border-radius", "24px"],
    ["row-gap: 4px", "gap", "12px"],
    ["padding-inline: 4px", "padding", "12px"]
  ])("keeps an element that sets `%s` when %s changes", (style, property, value) => {
    const html = page(`<p class="t" id="a">a</p><p class="t" style="${style}">b</p>`);
    expect(plan(html, "#a", { [property]: value }).kept).toEqual(["body > p:nth-of-type(2)"]);
    expect(plan(html, "#a", { "letter-spacing": "1px" }).kept).toEqual([]);
  });

  it("reaches elements whose shorthand is the picked element's or says the new value already", () => {
    const html = page(
      `<p class="t" id="a" style="background: teal">a</p><p class="t" style="background: teal">b</p>` +
        `<p class="t" style="background: navy">c</p>`
    );
    expect(plan(html, "#a", { "background-color": "navy" }).kept).toEqual([]);
  });

  it("lets the later declaration decide between a shorthand and its part", () => {
    const html = page(
      `<p class="t" id="a" style="background-color: red">a</p>` +
        `<p class="t" style="background: teal; background-color: red">b</p>` +
        `<p class="t" style="background-color: red; background: teal">c</p>`
    );
    expect(plan(html, "#a", { "background-color": "navy" }).kept).toEqual([
      "body > p:nth-of-type(3)"
    ]);
  });

  it("changes again what an earlier change to all wrote over the same shorthand", () => {
    const html = page(
      `<p class="t" id="a" style="background: teal">a</p><p class="t" style="background: teal">b</p>`
    );
    const first = toAll(html, "#a", { "background-color": "red" });
    const own = plan(first, "#a").own;
    expect(plan(first, "#a", { "background-color": "green" }, own).kept).toEqual([]);
  });

  it("counts an inline !important as kept, since no rule can override it", () => {
    const html = page(
      `<p class="t" id="a" style="color: red">a</p><p class="t" style="color: red !important">b</p>`
    );
    expect(plan(html, "#a", { color: "#000" }, { color: "red" }).kept).toHaveLength(1);
  });

  it("changes an element again that carries the rule of an earlier change to all", () => {
    const first = toAll(CARDS, "#a", { color: "red" });
    expect(colors(first)).toEqual(["red", "red", "red"]);
    // Picked again: what the element set itself is what the others carry.
    const own = plan(first, "#a").own;
    expect(own).toEqual({ color: "red" });
    expect(colors(toAll(first, "#a", { color: "green" }, own))).toEqual([
      "green",
      "green",
      "green"
    ]);
  });

  it("reaches them again after a single change of the picked element, by what it set before", () => {
    const first = toAll(CARDS, "#a", { color: "red" });
    const own = plan(first, "#a").own;
    const single = edited(first, { kind: "style", selector: "#a", props: { color: "green" } });
    expect(plan(single, "#a", { color: "green" }).kept).toHaveLength(2);
    expect(colors(toAll(single, "#a", { color: "green" }, own))).toEqual([
      "green",
      "green",
      "green"
    ]);
  });

  it("takes a change back on all it reaches and leaves a different one", () => {
    const written = toAll(CARDS, "#a", { color: "red" });
    const differing = edited(written, {
      kind: "style",
      selector: "body > main > div:nth-of-type(2)",
      props: { color: "blue" }
    });
    expect(colors(toAll(differing, "#a", { color: "" }, {}))).toEqual(["blue"]);
  });

  it("moves a property out of another rule that names only the reached element", () => {
    const html = page(
      `<p class="t" id="a">a</p><p class="t">b</p>`,
      `<style id="mokun-design-edits">\nbody > p:nth-of-type(2) { color: red !important; }\n` +
        `body p:last-of-type { color: red !important; }\n</style>`
    );
    const written = toAll(html, "#a", { color: "green" }, { color: "red" });
    expect(written).not.toContain("color: red");
  });

  it("refuses the wider scope past the cap instead of cutting it", () => {
    const html = page(`<i class="dot">.</i>`.repeat(DESIGN_ALIKE_MAX_ELEMENTS + 1));
    expect(
      applyDesignEdit(html, {
        kind: "style",
        selector: "body > i:nth-of-type(1)",
        props: { color: "red" },
        alike: true
      })
    ).toMatchObject({
      ok: false,
      code: "edit_alike_too_many",
      args: { count: DESIGN_ALIKE_MAX_ELEMENTS }
    });
  });

  it("refuses with the codes a single style edit uses", () => {
    const codeOf = (selector: string, props: Record<string, string>) =>
      applyDesignEdit(CARDS, { kind: "style", selector, props, alike: true });
    expect(codeOf("#missing", { color: "red" })).toMatchObject({ code: "edit_target_missing" });
    expect(codeOf("a{", { color: "red" })).toMatchObject({ code: "edit_not_styleable" });
    expect(codeOf("#a", { position: "fixed" })).toMatchObject({ code: "edit_property_refused" });
    expect(codeOf("#a", { color: "red;}" })).toMatchObject({ code: "edit_value_refused" });
  });
});
