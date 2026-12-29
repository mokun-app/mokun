import { describe, expect, it } from "vitest";
import {
  isPendingSlide,
  slidesAsWritten,
  deckKeyCommand,
  formatElapsed,
  indexOfSlideId,
  nextSlideSrc,
  readDeckNotes,
  slideAt,
  withoutHash
} from "./design-presenter.js";

describe("readDeckNotes", () => {
  it("reads the slides by index and drops malformed entries", () => {
    const slides = readDeckNotes({
      success: true,
      slides: [
        {
          index: 0,
          title: "Welcome",
          notes: "Say hello.\nIntroduce the team.",
          id: "welcome",
          hash: "h-welcome",
          selector: "#welcome"
        },
        { index: 1, title: 7, notes: null, id: 3, hash: [] },
        { index: -1, title: "x", notes: "" },
        { title: "no index" },
        "nope"
      ]
    });
    expect(slides).toEqual([
      {
        index: 0,
        title: "Welcome",
        notes: "Say hello.\nIntroduce the team.",
        id: "welcome",
        hash: "h-welcome",
        selector: "#welcome"
      },
      { index: 1, title: "", notes: "", id: "", hash: "", selector: "" }
    ]);
    expect(indexOfSlideId(slides, "welcome")).toBe(0);
    expect(indexOfSlideId(slides, "")).toBeNull();
    expect(indexOfSlideId(slides, "gone")).toBeNull();
    expect(slideAt(slides, 1)?.index).toBe(1);
    expect(slideAt(slides, 5)).toBeNull();
    expect(slideAt(slides, null)).toBeNull();
    expect(readDeckNotes({ success: false })).toEqual([]);
  });
});

describe("deckKeyCommand", () => {
  it("maps arrows, space and the page keys to the deck", () => {
    expect(deckKeyCommand({ key: "ArrowRight" })).toEqual({ command: "next" });
    expect(deckKeyCommand({ key: "PageDown" })).toEqual({ command: "next" });
    expect(deckKeyCommand({ key: " " })).toEqual({ command: "next" });
    expect(deckKeyCommand({ key: " ", shiftKey: true })).toEqual({ command: "prev" });
    expect(deckKeyCommand({ key: "ArrowLeft" })).toEqual({ command: "prev" });
    expect(deckKeyCommand({ key: "PageUp" })).toEqual({ command: "prev" });
  });

  it("leaves other keys and shortcuts alone", () => {
    expect(deckKeyCommand({ key: "a" })).toBeNull();
    expect(deckKeyCommand({ key: "ArrowRight", metaKey: true })).toBeNull();
    expect(deckKeyCommand({ key: "ArrowRight", altKey: true })).toBeNull();
  });
});

describe("nextSlideSrc", () => {
  const src =
    "mokun-design://localhost/0123456789abcdef0123456789abcdef/artifacts/d/index.html?r=3";

  it("points at the slide after the shown one, numbered from 1", () => {
    expect(nextSlideSrc(src, { index: 0, total: 5 })).toBe(`${src}#2`);
    expect(nextSlideSrc(`${src}#9`, { index: 3, total: 5 })).toBe(`${src}#5`);
  });

  it("has no next slide at the end, without a deck or without a page", () => {
    expect(nextSlideSrc(src, { index: 4, total: 5 })).toBeNull();
    expect(nextSlideSrc(src, null)).toBeNull();
    expect(nextSlideSrc(null, { index: 0, total: 2 })).toBeNull();
    expect(withoutHash("a#b")).toBe("a");
  });
});

describe("formatElapsed", () => {
  it("counts minutes and, past an hour, hours", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(247_000)).toBe("4:07");
    expect(formatElapsed(3_729_000)).toBe("1:02:09");
    expect(formatElapsed(-5)).toBe("0:00");
  });
});

describe("starter slides", () => {
  const slides = readDeckNotes({
    slides: [
      { index: 0, title: "Kiln and clay", notes: "" },
      { index: 1, title: "Sample agenda", notes: "", starter: true }
    ]
  });

  it("are nameless and pending only while a run writes the deck", () => {
    expect(slidesAsWritten(slides, true).map((slide) => slide.title)).toEqual([
      "Kiln and clay",
      ""
    ]);
    expect(slidesAsWritten(slides, false)).toBe(slides);
    expect(slides.map((slide) => isPendingSlide(slide, true))).toEqual([false, true]);
    expect(slides.map((slide) => isPendingSlide(slide, false))).toEqual([false, false]);
  });
});
