import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isDeckStagePage } from "../tools/artifact/artifact-export.js";
import { readDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";

/** The starter a deck is copied from: the opening of a complete, still open page. */
const STARTER = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const CLOSING = "</div>\n</body>\n</html>\n";

const appendSlides = (n: number): string =>
  Array.from(
    { length: n },
    (_, i) =>
      `<section data-slide><h1>Slide ${i + 1}</h1><aside data-notes>Note ${i + 1}</aside></section>\n`
  ).join("");

describe("deck stage starter", () => {
  it("opens a complete page and leaves the stage open for appended slides", () => {
    expect(STARTER).toMatch(/^<!doctype html>\s*<html>/i);
    expect(STARTER).toContain('<meta charset="utf-8"');
    expect(STARTER).toContain('<meta name="viewport"');
    expect(STARTER).toContain("<title>");
    expect(STARTER).not.toMatch(/<html[^>]*\slang\s*=/i);
    expect(STARTER.trimEnd().endsWith("<div data-deck>")).toBe(true);
    expect(STARTER).not.toMatch(/<\/(?:body|html)>/i);
  });

  it("carries the stage style and script once each, in the head", () => {
    const head = STARTER.slice(0, STARTER.search(/<\/head>/i));
    expect(head.match(/<style data-deck-stage>/g)).toHaveLength(1);
    expect(head.match(/<script data-deck-stage>/g)).toHaveLength(1);
    expect(STARTER.match(/data-deck-stage/g)).toHaveLength(2);
  });

  it("forms a deck page the consumers read once slides are appended and the stage is closed", () => {
    const page = STARTER + appendSlides(3) + CLOSING;
    expect(isDeckStagePage(page)).toBe(true);
    expect(readDeckSlideNotes(page).map((slide) => [slide.title, slide.notes])).toEqual([
      ["Slide 1", "Note 1"],
      ["Slide 2", "Note 2"],
      ["Slide 3", "Note 3"]
    ]);
  });
});
