import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readPageDeckSlideNotes } from "./design-deck-notes.js";

const page = (style: string, second = "<h1>Meadow</h1>"): string =>
  `<!doctype html><html><head><style>${style}</style></head><body><div data-deck>` +
  `<section data-slide><h1>Harbor</h1><img src="images/sky.png" alt=""></section>` +
  `<section data-slide>${second}</section></div></body></html>`;

function written(html: string, files: Record<string, string> = {}): () => string[] {
  const dir = makeTempDirSync("deck-key-");
  const abs = path.join(dir, "deck.html");
  writeFileSync(abs, html);
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return () => readPageDeckSlideNotes(abs).map((slide) => slide.hash);
}

const keys = (html: string, files?: Record<string, string>): string[] => written(html, files)();

describe("deck picture keys", () => {
  it("changes every slide's key when a style in the head changes its look", () => {
    const [a, b] = keys(page("section { background: white }"));
    const [c, d] = keys(page("section { background: navy }"));
    expect(c).not.toBe(a);
    expect(d).not.toBe(b);
  });

  it("changes only the edited slide's key", () => {
    const before = keys(page(""));
    const after = keys(page("", "<h1>Orchard</h1>"));
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it("changes the key of the slide whose picture file was written after the markup", () => {
    const dir = makeTempDirSync("deck-key-asset-");
    const abs = path.join(dir, "deck.html");
    writeFileSync(abs, page("").replace("images/sky.png", "sky.png"));
    const before = readPageDeckSlideNotes(abs).map((slide) => slide.hash);
    writeFileSync(path.join(dir, "sky.png"), "pixels");
    const after = readPageDeckSlideNotes(abs).map((slide) => slide.hash);
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });

  it("keys a numbered slide by its place too", () => {
    const numbered = `<span data-slide-number>1</span>`;
    const plain = `<h1>Orchard</h1>`;
    const deckOf = (...slides: string[]): string =>
      `<div data-deck>${slides.map((body) => `<section data-slide>${body}</section>`).join("")}</div>`;
    const before = keys(deckOf(numbered, plain));
    const after = keys(deckOf(plain, numbered));
    expect(after[0]).toBe(before[1]);
    expect(after[1]).not.toBe(before[0]);
  });
});
