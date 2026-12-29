import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designDeckThumbnail, designPageThumbnail } from "./design-thumbnails.js";
import { readPageDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";

describe("designPageThumbnail", () => {
  it("renders a page once per version and serves the cache until it changes", async () => {
    const dir = makeTempDirSync("mokun-thumbs-");
    const page = path.join(dir, "a.html");
    writeFileSync(page, "<p>A</p>");
    const raster = vi.fn(async () => Buffer.from("jpeg-1"));
    expect(await designPageThumbnail(page, raster)).toBe(Buffer.from("jpeg-1").toString("base64"));
    expect(await designPageThumbnail(page, raster)).toBe(Buffer.from("jpeg-1").toString("base64"));
    expect(raster).toHaveBeenCalledTimes(1);
    expect(raster).toHaveBeenCalledWith("<p>A</p>", expect.objectContaining({ baseDir: dir }));

    writeFileSync(page, "<p>A, longer</p>");
    raster.mockResolvedValueOnce(Buffer.from("jpeg-2"));
    expect(await designPageThumbnail(page, raster)).toBe(Buffer.from("jpeg-2").toString("base64"));
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it("renders a phone or tablet page at that device's size, cached apart from the desktop one", async () => {
    const dir = makeTempDirSync("mokun-thumbs-");
    const page = path.join(dir, "d.html");
    writeFileSync(page, "<p>D</p>");
    const raster = vi.fn(async (_html: string, options?: { width?: number }) =>
      Buffer.from(`w${options?.width}`)
    );
    const asBase64 = (text: string) => Buffer.from(text).toString("base64");
    expect(await designPageThumbnail(page, raster)).toBe(asBase64("w1280"));
    expect(await designPageThumbnail(page, raster, "phone")).toBe(asBase64("w390"));
    expect(await designPageThumbnail(page, raster, "tablet")).toBe(asBase64("w820"));
    // Stored at twice the size it is shown at, so a board tile stays sharp.
    expect(raster.mock.calls[0]![1]).toMatchObject({ scale: 0.6 });
    expect(raster.mock.calls[1]![1]).toMatchObject({ width: 390, height: 844, scale: 2 });
    expect(raster.mock.calls[2]![1]).toMatchObject({ width: 820, height: 1180 });
    // `fit` and `desktop` share the default shot; each device is rendered once per page version.
    expect(await designPageThumbnail(page, raster, "desktop")).toBe(asBase64("w1280"));
    expect(await designPageThumbnail(page, raster, "phone")).toBe(asBase64("w390"));
    expect(raster).toHaveBeenCalledTimes(3);
  });

  it("answers null for a missing page or without Chromium", async () => {
    const dir = makeTempDirSync("mokun-thumbs-");
    expect(await designPageThumbnail(path.join(dir, "gone.html"), vi.fn())).toBeNull();
    const page = path.join(dir, "b.html");
    writeFileSync(page, "<p>B</p>");
    expect(
      await designPageThumbnail(
        page,
        vi.fn(async () => null)
      )
    ).toBeNull();
  });

  it("answers null instead of throwing when the rasterizer crashes", async () => {
    const dir = makeTempDirSync("mokun-thumbs-");
    const page = path.join(dir, "c.html");
    writeFileSync(page, "<p>C</p>");
    const crash = vi.fn(async () => {
      throw new Error("browser crashed");
    });
    expect(await designPageThumbnail(page, crash)).toBeNull();
  });
});

describe("designDeckThumbnail", () => {
  const slide = (id: string, text: string): string =>
    `<section data-slide data-slide-id="${id}"><h1>${text}</h1></section>`;
  const deck = (...slides: string[]): string =>
    `<html><body><div data-deck>${slides.join("")}</div></body></html>`;
  const b64 = (text: string) => Buffer.from(text).toString("base64");
  /** A fake stage rasterizer: the picture of a slide is `shot-<index>-<call>`. */
  const fakeRaster = () => {
    const calls: number[][] = [];
    const raster = vi.fn(async (_html: string, options: { indices: readonly number[] }) => {
      calls.push([...options.indices]);
      return new Map(
        options.indices.map((index) => [index, Buffer.from(`shot-${index}-${calls.length}`)])
      );
    });
    return { raster, calls };
  };
  const thumbFiles = (dir: string): string[] =>
    readdirSync(path.join(dir, ".mokun", "thumbs")).sort();

  it("renders every missing slide in one page load and serves the rest from the cache", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One"), slide("b", "Two"), slide("c", "Three")));
    const { raster, calls } = fakeRaster();
    expect(await designDeckThumbnail(page, 1, raster)).toBe(b64("shot-1-1"));
    expect(calls).toEqual([[1, 0, 2]]);
    expect(raster.mock.calls[0]![1]).toMatchObject({ width: 1920, height: 1080, baseDir: dir });
    expect(await designDeckThumbnail(page, 0, raster)).toBe(b64("shot-0-1"));
    expect(await designDeckThumbnail(page, 2, raster)).toBe(b64("shot-2-1"));
    expect(raster).toHaveBeenCalledTimes(1);
  });

  it("draws the slide with the asked hash where it stands now, not the one at the asked index", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One"), slide("b", "Two")));
    const hash = readPageDeckSlideNotes(page)[0]!.hash;
    writeFileSync(page, deck(slide("new", "Zero"), slide("a", "One"), slide("b", "Two")));
    const { raster } = fakeRaster();
    expect(await designDeckThumbnail(page, 0, raster, hash)).toBe(b64("shot-1-1"));
  });

  it("re-renders nothing after a reorder and only the edited slide after an edit", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One"), slide("b", "Two"), slide("c", "Three")));
    const { raster, calls } = fakeRaster();
    await designDeckThumbnail(page, 0, raster);

    writeFileSync(page, deck(slide("c", "Three"), slide("a", "One"), slide("b", "Two")));
    expect(await designDeckThumbnail(page, 0, raster)).toBe(b64("shot-2-1"));
    expect(await designDeckThumbnail(page, 2, raster)).toBe(b64("shot-1-1"));
    expect(raster).toHaveBeenCalledTimes(1);

    writeFileSync(page, deck(slide("c", "Three"), slide("a", "One, edited"), slide("b", "Two")));
    expect(await designDeckThumbnail(page, 0, raster)).toBe(b64("shot-2-1"));
    expect(await designDeckThumbnail(page, 1, raster)).toBe(b64("shot-1-2"));
    expect(calls).toEqual([[0, 1, 2], [1]]);
  });

  it("drops the pictures of slides that left the deck", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One"), slide("b", "Two")));
    const { raster } = fakeRaster();
    await designDeckThumbnail(page, 0, raster);
    expect(thumbFiles(dir)).toHaveLength(2);
    writeFileSync(page, deck(slide("b", "Two"), slide("c", "New")));
    await designDeckThumbnail(page, 1, raster);
    expect(thumbFiles(dir)).toHaveLength(2);
    writeFileSync(page, deck(slide("b", "Two")));
    await designDeckThumbnail(page, 0, raster);
    expect(thumbFiles(dir)).toHaveLength(2);
  });

  it("shares one render between concurrent requests for the same page", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One"), slide("b", "Two")));
    const { raster } = fakeRaster();
    const answers = await Promise.all([
      designDeckThumbnail(page, 0, raster),
      designDeckThumbnail(page, 1, raster),
      designDeckThumbnail(page, 1, raster)
    ]);
    expect(answers).toEqual([b64("shot-0-1"), b64("shot-1-1"), b64("shot-1-1")]);
    expect(raster).toHaveBeenCalledTimes(1);
  });

  it("answers null without Chromium, for an unknown index and for a page without a deck", async () => {
    const dir = makeTempDirSync("mokun-deck-thumbs-");
    const page = path.join(dir, "deck.html");
    writeFileSync(page, deck(slide("a", "One")));
    const none = vi.fn(async () => null);
    expect(await designDeckThumbnail(page, 0, none)).toBeNull();
    const { raster } = fakeRaster();
    expect(await designDeckThumbnail(page, 5, raster)).toBeNull();
    const plain = path.join(dir, "plain.html");
    writeFileSync(plain, "<p>No stage</p>");
    expect(await designDeckThumbnail(plain, 0, raster)).toBeNull();
    expect(await designDeckThumbnail(path.join(dir, "gone.html"), 0, raster)).toBeNull();
    const crash = vi.fn(async () => {
      throw new Error("browser crashed");
    });
    expect(await designDeckThumbnail(page, 0, crash)).toBeNull();
    expect(raster).not.toHaveBeenCalled();
  });
});
