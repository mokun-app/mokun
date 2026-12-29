import { describe, expect, it } from "vitest";

import { applyDesignEdit } from "./design-edits.js";
import { parseSlideEdit } from "./design-slide-edit.js";
import { readDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";

const section = (id: string, title: string): string =>
  `<section data-slide data-slide-id="${id}">\n  <h1>${title}</h1>\n  <aside data-notes><p>About ${title}</p></aside>\n</section>`;

const deck = (rules = ""): string =>
  `<!doctype html><html><head>${
    rules ? `<style id="mokun-design-edits">\n${rules}\n</style>\n` : ""
  }</head><body>\n<div data-deck>\n${section("a", "Harbor")}\n${section("b", "Meadow")}\n${section(
    "c",
    "Orchard"
  )}\n</div>\n</body></html>\n`;

const selectors = (html: string, ...indices: number[]): string[] =>
  indices.map((index) => readDeckSlideNotes(html)[index]!.selector);

const run = (html: string, action: "delete" | "duplicate", ...indices: number[]) =>
  applyDesignEdit(html, { kind: "slides", action, selectors: selectors(html, ...indices) });

const written = (result: ReturnType<typeof applyDesignEdit>): string => {
  if (!result.ok) throw new Error(result.code);
  return result.html;
};

const rule = (nth: number, color: string): string =>
  `body > div > section:nth-of-type(${nth}) > h1 { color: ${color} !important; }`;

describe("deck slide edits", () => {
  it("deletes the named slides with their speaker notes", () => {
    const after = written(run(deck(), "delete", 0, 2));
    expect(readDeckSlideNotes(after).map((slide) => [slide.title, slide.notes])).toEqual([
      ["Meadow", "About Meadow"]
    ]);
    expect(after).not.toContain("Harbor");
  });

  it("keeps one slide", () => {
    expect(run(deck(), "delete", 0, 1, 2)).toMatchObject({ ok: false, code: "deck_last_slide" });
  });

  it("refuses a selector that names no slide", () => {
    const result = applyDesignEdit(deck(), {
      kind: "slides",
      action: "delete",
      selectors: ["#nowhere"]
    });
    expect(result).toMatchObject({ ok: false, code: "deck_slide_not_found" });
  });

  it("drops a deleted slide's rules and renumbers those behind it", () => {
    const html = deck(`${rule(1, "red")}\n${rule(3, "blue")}`);
    const after = written(run(html, "delete", 0));
    expect(after).not.toContain("color: red");
    expect(after).toContain(rule(2, "blue"));
  });

  it("copies the slides behind the last of them, with ids of their own and their rules", () => {
    const html = deck(`${rule(1, "red")}\n${rule(3, "blue")}`);
    const after = written(run(html, "duplicate", 0, 1));
    expect(readDeckSlideNotes(after).map((slide) => [slide.title, slide.id])).toEqual([
      ["Harbor", "a"],
      ["Meadow", "b"],
      ["Harbor", "a-copy"],
      ["Meadow", "b-copy"],
      ["Orchard", "c"]
    ]);
    expect(after).toContain(rule(1, "red"));
    expect(after).toContain(rule(3, "red"));
    expect(after).toContain(rule(5, "blue"));
    // A second copy does not reuse the first one's id.
    const again = written(run(after, "duplicate", 0));
    expect(readDeckSlideNotes(again)[1]!.id).toBe("a-copy-2");
  });

  it("reads only a whole request off the wire", () => {
    expect(parseSlideEdit({ action: "delete", selectors: ["#a"] })).toEqual({
      kind: "slides",
      action: "delete",
      selectors: ["#a"]
    });
    expect(parseSlideEdit({ action: "delete", selectors: [] })).toBeNull();
    expect(parseSlideEdit({ action: "hide", selectors: ["#a"] })).toBeNull();
    expect(parseSlideEdit({ action: "duplicate", selectors: ["#a", 2] })).toBeNull();
  });
});
