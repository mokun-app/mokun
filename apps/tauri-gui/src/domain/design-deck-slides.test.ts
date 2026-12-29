import { describe, expect, it } from "vitest";
import {
  clickSelection,
  dragEdit,
  dropPosition,
  moveSlide,
  readDeckThumbnail,
  reorderBlock,
  reorderSlides,
  slideThumbnailKey,
  slideChange
} from "./design-deck-slides.js";
import type { DesignDeckSlide } from "./design-presenter.js";

const slide = (index: number, selector: string): DesignDeckSlide => ({
  index,
  title: `Slide ${index + 1}`,
  notes: "",
  id: "",
  hash: "",
  selector
});

describe("slide pictures", () => {
  it("keys a picture by the slide's hash, so a move keeps it", () => {
    expect(slideThumbnailKey({ ...slide(0, "#a"), hash: "h1" })).toBe(
      slideThumbnailKey({ ...slide(4, "#a"), hash: "h1" })
    );
    expect(slideThumbnailKey({ ...slide(0, "#a"), hash: "h1" })).not.toBe(
      slideThumbnailKey({ ...slide(0, "#a"), hash: "h2" })
    );
    expect(slideThumbnailKey(slide(2, ""))).toBe("i:2");
  });

  it("reads the picture of an answer, null without one", () => {
    expect(readDeckThumbnail({ success: true, jpegBase64: "QUJD" })).toBe(
      "data:image/jpeg;base64,QUJD"
    );
    expect(readDeckThumbnail({ success: true, jpegBase64: null })).toBeNull();
    expect(readDeckThumbnail({ success: false, error: "no browser" })).toBeNull();
    expect(readDeckThumbnail("nope")).toBeNull();
  });
});
const slides = [
  slide(0, "#intro"),
  slide(1, "#plan"),
  slide(2, ""),
  slide(3, "#budget"),
  slide(4, "#wrap-up")
];

describe("dropPosition", () => {
  // The same table as Mac `testADropLandsBeforeInTheFirstHalfOfTheCellAndAfterInTheSecond`.
  it.each([
    [0, 40, "before"],
    [5, 40, "before"],
    [19.9, 40, "before"],
    [20, 40, "after"],
    [39, 40, "after"],
    [40, 40, "after"],
    [-5, 40, "before"],
    [3, 0, "before"]
  ] as const)("lands %s of %s %s the target", (offset, extent, position) => {
    expect(dropPosition(offset, extent)).toBe(position);
  });
});

describe("reorderSlides", () => {
  it("names the dragged slide and the drop target by selector", () => {
    expect(reorderSlides(slides, 4, 1, "before")).toEqual({
      kind: "reorder",
      selector: "#wrap-up",
      relativeTo: "#plan",
      position: "before"
    });
    expect(reorderSlides(slides, 0, 3, "after")).toEqual({
      kind: "reorder",
      selector: "#intro",
      relativeTo: "#budget",
      position: "after"
    });
  });

  it("asks for nothing when the slide would stay where it is", () => {
    expect(reorderSlides(slides, 1, 1, "before")).toBeNull();
    expect(reorderSlides(slides, 3, 4, "before")).toBeNull();
    expect(reorderSlides(slides, 4, 3, "after")).toBeNull();
    expect(reorderSlides(slides, 3, 3, "after")).toBeNull();
  });

  it("leaves slides without a selector alone, as source and as target", () => {
    expect(reorderSlides(slides, 2, 0, "before")).toBeNull();
    expect(reorderSlides(slides, 0, 2, "after")).toBeNull();
    expect(reorderSlides(slides, 0, 9, "after")).toBeNull();
  });
});

describe("moveSlide", () => {
  it("moves one place up or down relative to the neighbour", () => {
    expect(moveSlide(slides, 3, 1)).toEqual({
      kind: "reorder",
      selector: "#budget",
      relativeTo: "#wrap-up",
      position: "after"
    });
    expect(moveSlide(slides, 1, -1)).toEqual({
      kind: "reorder",
      selector: "#plan",
      relativeTo: "#intro",
      position: "before"
    });
  });

  it("stops at the ends of the deck and at a neighbour without a selector", () => {
    expect(moveSlide(slides, 0, -1)).toBeNull();
    expect(moveSlide(slides, 4, 1)).toBeNull();
    expect(moveSlide(slides, 3, -1)).toBeNull();
  });
});

describe("moving a selected block", () => {
  const deck = [0, 1, 2, 3, 4].map((at) => slide(at, `#s${at}`));

  it("is one reorder that carries the other slides in their own order", () => {
    expect(reorderBlock(deck, new Set([3, 1]), 4, "after")).toEqual({
      kind: "reorder",
      selector: "#s1",
      relativeTo: "#s4",
      position: "after",
      with: ["#s3"]
    });
    expect(reorderBlock(deck, new Set([2]), 0, "before")).toEqual({
      kind: "reorder",
      selector: "#s2",
      relativeTo: "#s0",
      position: "before"
    });
  });

  it("asks for no write when the order stays, the target is in the block or a slide has no selector", () => {
    expect(reorderBlock(deck, new Set([1, 2]), 3, "before")).toBeNull();
    expect(reorderBlock(deck, new Set([1, 2]), 0, "after")).toBeNull();
    expect(reorderBlock(deck, new Set([1, 2]), 2, "after")).toBeNull();
    const loose = [slide(0, "#a"), slide(1, ""), slide(2, "#c")];
    expect(reorderBlock(loose, new Set([0, 1]), 2, "after")).toBeNull();
  });

  it("drags the selection only from one of its members", () => {
    const selected = new Set([0, 1]);
    expect(dragEdit(deck, selected, 1, 4, "after")).toMatchObject({
      selector: "#s0",
      with: ["#s1"]
    });
    expect(dragEdit(deck, selected, 3, 4, "after")).toEqual(reorderSlides(deck, 3, 4, "after"));
    expect(dragEdit(deck, new Set([1]), 1, 4, "after")).toEqual(reorderSlides(deck, 1, 4, "after"));
  });
});

describe("clicking slides", () => {
  const plain = { toggle: false, extend: false };
  it("ends the selection on a plain click", () => {
    expect([...clickSelection(new Set([1, 2]), 3, plain, 0)]).toEqual([]);
  });

  it("toggles a slide in, starting from the shown slide, and out again", () => {
    const first = clickSelection(new Set(), 3, { toggle: true, extend: false }, 1);
    expect([...first]).toEqual([1, 3]);
    expect([...clickSelection(first, 3, { toggle: true, extend: false }, 1)]).toEqual([1]);
  });

  it("extends a range from the nearest selected slide", () => {
    const next = clickSelection(new Set([1, 6]), 4, { toggle: false, extend: true }, null);
    expect([...next].sort()).toEqual([1, 4, 5, 6]);
    expect([...clickSelection(new Set(), 3, { toggle: false, extend: true }, 1)].sort()).toEqual([
      1, 2, 3
    ]);
  });
});

describe("slideChange", () => {
  const slide = (index: number) => ({
    index,
    title: "",
    notes: "",
    id: "",
    hash: "",
    selector: `#s${index}`
  });
  const deck = [slide(0), slide(1)];

  it("names the targets and keeps one slide", () => {
    expect(slideChange(deck, new Set([1]), "delete")).toEqual({
      kind: "slides",
      action: "delete",
      selectors: ["#s1"]
    });
    expect(slideChange(deck, new Set([0, 1]), "delete")).toBeNull();
    expect(slideChange(deck, new Set([0, 1]), "duplicate")?.selectors).toEqual(["#s0", "#s1"]);
  });
});
