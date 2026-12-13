import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readArtifactComments, updateArtifactComments } from "./artifact-comments.js";
import { artifactCommentsSend } from "./artifact-comments-send.js";

const slide = (id: string, title: string, body = "<p>Body text</p>") =>
  `<section data-slide data-slide-id="${id}"><h2>${title}</h2>${body}</section>`;
const deck = (...slides: string[]) =>
  `<html><body><div data-deck>${slides.join("")}</div></body></html>`;

const ALPHA = slide("s-alpha", "Alpha", "<p>Alpha text</p><ul><li>one</li><li>two</li></ul>");
const BETA = slide("s-beta", "Beta", "<p>Beta text</p>");
const GAMMA = slide("s-gamma", "Gamma", "<p>Gamma text</p>");
const ORIGINAL = deck(ALPHA, BETA, GAMMA);

const anchorFor = (selector: string) => ({
  selector,
  label: "pin",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
});

function pageWith(html: string): string {
  const dir = makeTempDirSync("mokun-pin-slides-");
  const abs = path.join(dir, "artifacts", "pitch", "index.html");
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, html);
  return abs;
}

function pin(abs: string, selector: string) {
  const added = updateArtifactComments(abs, 0, [
    { op: "add", anchor: anchorFor(selector), text: "change this" }
  ]);
  expect(added.ok).toBe(true);
  return readArtifactComments(abs).comments[0]!;
}

describe("comment pins on deck slides", () => {
  it("records the slide id and the position inside the slide", () => {
    const abs = pageWith(ORIGINAL);
    const inner = pin(abs, "body > div > section:nth-of-type(2) > p");
    expect(inner.anchor).toMatchObject({ slideId: "s-beta", slidePath: [1] });
    expect(inner.slide).toEqual({ index: 1, title: "Beta" });
  });

  it("keeps a pin on its slide through a reorder", () => {
    const abs = pageWith(ORIGINAL);
    const onSlide = pin(abs, "body > div > section:nth-of-type(3)");
    expect(onSlide.anchor.slidePath).toEqual([]);
    writeFileSync(abs, deck(GAMMA, ALPHA, BETA));
    const [moved] = readArtifactComments(abs).comments;
    expect(moved!.detached).toBeUndefined();
    expect(moved!.anchor.selector).toBe("body > div > section:nth-of-type(1)");
    expect(moved!.slide).toEqual({ index: 0, title: "Gamma" });
  });

  it("keeps a pin inside a slide on its element through a reorder and an insert", () => {
    const abs = pageWith(ORIGINAL);
    pin(abs, "body > div > section:nth-of-type(1) > ul > li:nth-of-type(2)");
    writeFileSync(abs, deck(BETA, slide("s-new", "New"), ALPHA));
    const [moved] = readArtifactComments(abs).comments;
    expect(moved!.anchor.selector).toBe(
      "body > div > section:nth-of-type(3) > ul > li:nth-of-type(2)"
    );
    expect(moved!.slide).toEqual({ index: 2, title: "Alpha" });
  });

  it("finds an element that moved within its slide by its fingerprint", () => {
    const abs = pageWith(ORIGINAL);
    pin(abs, "body > div > section:nth-of-type(2) > p");
    writeFileSync(abs, deck(ALPHA, slide("s-beta", "Beta", "<p>Intro</p><p>Beta text</p>"), GAMMA));
    const [moved] = readArtifactComments(abs).comments;
    expect(moved!.anchor.selector).toBe("body > div > section:nth-of-type(2) > p:nth-of-type(2)");
  });

  it("detaches a pin whose slide was removed", () => {
    const abs = pageWith(ORIGINAL);
    pin(abs, "body > div > section:nth-of-type(2) > p");
    writeFileSync(abs, deck(ALPHA, GAMMA));
    const [gone] = readArtifactComments(abs).comments;
    expect(gone!.detached).toBe(true);
    expect(gone!.slide).toBeUndefined();
  });

  it("leaves pins on pages without a stage or without slide ids as before", () => {
    const plain = `<html><body><main><p>Pick a plan</p></main></body></html>`;
    const abs = pageWith(plain);
    const first = pin(abs, "body > main > p");
    expect(first.anchor.slideId).toBeUndefined();
    expect(first.slide).toBeUndefined();
    const unnamed = pageWith(deck("<section data-slide><h2>A</h2><p>x</p></section>"));
    const second = pin(unnamed, "body > div > section > p");
    expect(second.anchor.slideId).toBeUndefined();
  });

  it("names the slide as it is now in the Send message", () => {
    const abs = pageWith(ORIGINAL);
    pin(abs, "body > div > section:nth-of-type(2) > p");
    writeFileSync(abs, deck(BETA.replace("<h2>Beta</h2>", "<h2>Beta v2</h2>"), ALPHA, GAMMA));
    const message = artifactCommentsSend(
      { ref: "artifacts/pitch/index.html", abs },
      readArtifactComments(abs)
    );
    expect(message!.pins[0]!.markdown).toContain("- Slide: 1 — Beta v2 (zero-based index 0)");
  });
});
