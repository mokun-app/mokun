import { describe, expect, it } from "vitest";

import { mergePages } from "./design-merge3.js";

const page = (body: string, head = "<title>Garden</title>"): string =>
  `<!doctype html>\n<html lang="en">\n<head>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

const BASE = page(
  [
    '<h1 id="hero">Garden days</h1>',
    '<p class="lead">Tomatoes and beans.</p>',
    "<ul>\n<li>Water</li>\n<li>Weed</li>\n</ul>",
    '<button class="cta">Sign up</button>'
  ].join("\n")
);

describe("mergePages", () => {
  it("takes a change only the source made, keeping the copy's formatting", () => {
    const theirs = BASE.replace("Tomatoes and beans.", "Tomatoes, beans and peas.");
    const result = mergePages(BASE, BASE, theirs);
    expect(result.counts).toEqual({ theirs: 1, ours: 0, both: 0 });
    expect(result.changes[0]).toMatchObject({ side: "theirs", action: "changed", tag: "p" });
    expect(result.changes[0]?.text).toContain("Tomatoes");
    expect(result.apply()).toBe(theirs);
  });

  it("keeps a change only the copy made and finds nothing to take", () => {
    const ours = BASE.replace("Garden days", "Garden weeks");
    const result = mergePages(BASE, ours, BASE);
    expect(result.counts).toEqual({ theirs: 0, ours: 1, both: 0 });
    expect(result.apply()).toBe(ours);
  });

  it("merges independent changes of different elements", () => {
    const ours = BASE.replace("Garden days", "Garden weeks");
    const theirs = BASE.replace("Sign up", "Join now");
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts).toEqual({ theirs: 1, ours: 1, both: 0 });
    expect(result.apply()).toBe(ours.replace("Sign up", "Join now"));
  });

  it("merges attribute changes of one element per attribute", () => {
    const ours = BASE.replace('class="cta"', 'class="cta big"');
    const theirs = BASE.replace('<button class="cta">', '<button class="cta" data-track="x">');
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts).toMatchObject({ both: 0 });
    expect(result.apply()).toContain('<button class="cta big" data-track="x">');
  });

  it("reports the same element changed on both sides as a conflict and resolves it", () => {
    const ours = BASE.replace("Garden days", "Garden weeks");
    const theirs = BASE.replace("Garden days", "Garden months");
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts).toEqual({ theirs: 0, ours: 0, both: 1 });
    const conflict = result.changes[0]!;
    expect(result.apply()).toBe(ours);
    expect(result.apply({ [conflict.id]: "theirs" })).toBe(theirs);
    expect(result.apply({}, "theirs")).toBe(theirs);
  });

  it("changes a style attribute without touching the rest", () => {
    const ours = BASE.replace('<p class="lead">', '<p class="lead" style="color: red">');
    const theirs = BASE.replace('<p class="lead">', '<p class="lead" style="color: blue">');
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts.both).toBe(1);
    expect(result.apply({}, "theirs")).toBe(theirs);
  });

  it("takes an element the source added after the right sibling", () => {
    const theirs = BASE.replace(
      '<p class="lead">Tomatoes and beans.</p>',
      '<p class="lead">Tomatoes and beans.</p>\n<p>Bring gloves.</p>'
    );
    const ours = BASE.replace("Garden days", "Garden weeks");
    const result = mergePages(BASE, ours, theirs);
    expect(result.changes.find((c) => c.action === "added")).toMatchObject({
      side: "theirs",
      tag: "p",
      text: "Bring gloves."
    });
    const merged = result.apply();
    expect(merged).toContain("Garden weeks");
    expect(merged.indexOf("Bring gloves.")).toBeGreaterThan(merged.indexOf("Tomatoes"));
    expect(merged.indexOf("Bring gloves.")).toBeLessThan(merged.indexOf("<ul>"));
  });

  it("removes an element the source removed when the copy left it alone", () => {
    const theirs = BASE.replace('\n<button class="cta">Sign up</button>', "");
    const result = mergePages(BASE, BASE, theirs);
    expect(result.changes).toMatchObject([{ side: "theirs", action: "removed", tag: "button" }]);
    expect(result.apply()).toBe(theirs);
  });

  it("reports a removal against an edit as a conflict that keeps the edit by default", () => {
    const ours = BASE.replace("Sign up", "Sign up today");
    const theirs = BASE.replace('\n<button class="cta">Sign up</button>', "");
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts.both).toBe(1);
    expect(result.apply()).toBe(ours);
    expect(result.apply({}, "theirs")).not.toContain("<button");
  });

  it("restores an element the copy removed and the source edited when resolved to theirs", () => {
    const ours = BASE.replace('\n<button class="cta">Sign up</button>', "");
    const theirs = BASE.replace("Sign up", "Join us");
    const result = mergePages(BASE, ours, theirs);
    expect(result.counts.both).toBe(1);
    expect(result.apply()).toBe(ours);
    expect(result.apply({}, "theirs")).toContain("Join us");
  });

  it("follows an element that moved while its text changed on the other side", () => {
    const moved = BASE.replace(
      [
        '<p class="lead">Tomatoes and beans.</p>',
        "<ul>\n<li>Water</li>\n<li>Weed</li>\n</ul>"
      ].join("\n"),
      [
        "<ul>\n<li>Water</li>\n<li>Weed</li>\n</ul>",
        '<p class="lead">Tomatoes and beans.</p>'
      ].join("\n")
    );
    const ours = BASE.replace("Water", "Water daily");
    const result = mergePages(BASE, ours, moved);
    expect(result.changes.find((c) => c.action === "reordered")).toMatchObject({ side: "both" });
    expect(result.apply({}, "theirs")).toBe(moved);
  });

  it("takes a reorder the copy did not touch", () => {
    const theirs = BASE.replace("<li>Water</li>\n<li>Weed</li>", "<li>Weed</li>\n<li>Water</li>");
    const result = mergePages(BASE, BASE, theirs);
    expect(result.changes).toMatchObject([{ side: "theirs", action: "reordered", tag: "ul" }]);
    expect(result.apply()).toBe(theirs);
  });

  it("takes a reorder of the page's top-level sections", () => {
    const sections = (order: string[]) =>
      page(order.map((id) => `<section data-slide-id="${id}"><h2>${id}</h2></section>`).join("\n"));
    const base = sections(["intro", "plan", "end"]);
    const theirs = sections(["intro", "end", "plan"]);
    const result = mergePages(base, base, theirs);
    expect(result.changes).toMatchObject([{ side: "theirs", action: "reordered", tag: "body" }]);
    expect(result.apply()).toBe(theirs);
  });

  it("matches by stable id when the elements move and change together", () => {
    const sections = (items: Array<[string, string]>) =>
      page(
        items
          .map(([id, text]) => `<section data-slide-id="${id}"><p>${text}</p></section>`)
          .join("\n")
      );
    const base = sections([
      ["a", "Alpha"],
      ["b", "Beta"]
    ]);
    const ours = sections([
      ["a", "Alpha edited"],
      ["b", "Beta"]
    ]);
    const theirs = sections([
      ["b", "Beta"],
      ["a", "Alpha"]
    ]);
    const result = mergePages(base, ours, theirs);
    expect(result.changes.map((c) => c.action)).toEqual(["reordered"]);
    expect(result.counts.both).toBe(1);
  });

  it("merges the design edits block per rule", () => {
    const block = (rules: string[]) =>
      `<style id="mokun-design-edits">\n${rules.join("\n")}\n</style>`;
    const rule = (selector: string, value: string) => `${selector} { color: ${value} !important; }`;
    const base = page("<h1>One</h1>", `<title>T</title>\n${block([rule("h1", "red")])}`);
    const ours = page(
      "<h1>One</h1>",
      `<title>T</title>\n${block([rule("h1", "red"), rule("p", "green")])}`
    );
    const theirs = page("<h1>One</h1>", `<title>T</title>\n${block([rule("h1", "blue")])}`);
    const result = mergePages(base, ours, theirs);
    expect(result.counts).toEqual({ theirs: 1, ours: 1, both: 0 });
    expect(result.changes.find((c) => c.side === "theirs")).toMatchObject({
      tag: "style",
      text: "h1"
    });
    const merged = result.apply();
    expect(merged).toContain("h1 { color: blue !important; }");
    expect(merged).toContain("p { color: green !important; }");
  });

  it("takes a rule the source added to the edits block", () => {
    const withBlock = (rules: string) =>
      page("<h1>One</h1>", `<title>T</title>\n<style id="mokun-design-edits">\n${rules}\n</style>`);
    const base = withBlock("h1 { color: red !important; }");
    const theirs = withBlock("h1 { color: red !important; }\nh2 { margin: 0 !important; }");
    const merged = mergePages(base, base, theirs).apply();
    expect(merged).toBe(theirs);
  });

  it("compares two-way without a base: every difference is a conflict", () => {
    const theirs = BASE.replace("Tomatoes and beans.", "Peas.").replace("Sign up", "Join");
    const result = mergePages(null, BASE, theirs);
    expect(result.twoWay).toBe(true);
    expect(result.counts).toEqual({ theirs: 0, ours: 0, both: 2 });
    expect(result.apply()).toBe(BASE);
    expect(result.apply({}, "theirs")).toBe(theirs);
  });

  it("reproduces theirs exactly when the copy kept the base, for any mix of edits", () => {
    const paragraphs = Array.from(
      { length: 8 },
      (_, n) => `<p>Row ${n} says ${"word ".repeat(n + 2)}</p>`
    );
    let seed = 7;
    const next = (max: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let round = 0; round < 40; round += 1) {
      const edited = [...paragraphs];
      for (let step = 0; step < 1 + next(3); step += 1) {
        const at = next(edited.length);
        const kind = next(3);
        if (kind === 0) edited[at] = edited[at]!.replace("says", `says again ${round}`);
        else if (kind === 1 && edited.length > 2) edited.splice(at, 1);
        else edited.splice(at, 0, `<p>Fresh ${round}-${step} note</p>`);
      }
      const base = page(paragraphs.join("\n"));
      const theirs = page(edited.join("\n"));
      expect(mergePages(base, base, theirs).apply(), `round ${round}`).toBe(theirs);
    }
  });

  it("finds no change between identical pages", () => {
    const result = mergePages(BASE, BASE, BASE);
    expect(result.changes).toEqual([]);
    expect(result.apply()).toBe(BASE);
  });

  it("gives the same ids for the same inputs", () => {
    const theirs = BASE.replace("Tomatoes and beans.", "Peas.");
    expect(mergePages(BASE, BASE, theirs).changes).toEqual(mergePages(BASE, BASE, theirs).changes);
  });

  it("matches an edited element among siblings by similarity, not position", () => {
    const base = page(
      "<p>Alpha beta gamma delta</p>\n<p>One two three four</p>\n<p>Red green blue</p>"
    );
    const theirs = page("<p>Alpha beta gamma delta</p>\n<p>Red green blue yellow</p>");
    const result = mergePages(base, base, theirs);
    expect(result.changes.map((c) => c.action).sort()).toEqual(["changed", "removed"]);
    expect(result.apply()).toBe(theirs);
  });
});
