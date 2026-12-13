import { describe, expect, it } from "vitest";
import type { DesignMotionState } from "./design-motion.js";
import type { DesignDeckSlide } from "./design-presenter.js";
import { pageFieldFacts } from "./design-page-field.js";

const slide = (index: number, title: string): DesignDeckSlide => ({
  index,
  title,
  notes: "",
  id: `s${index}`,
  hash: "",
  selector: ""
});
const slides = [slide(0, "Welcome"), slide(1, "  "), slide(2, "Roadmap")];
const film: DesignMotionState = {
  duration: 12,
  scenes: [
    { id: "hook", at: 1 },
    { id: "reveal", at: 3.2 },
    { id: "outro", at: 9.5 }
  ],
  time: 4,
  playing: false
};

describe("pageFieldFacts", () => {
  it("shows a deck's shown slide title with its position and the steps its ends allow", () => {
    const at = (index: number) =>
      pageFieldFacts({ label: "Pitch", deck: { index, total: 3 }, slides, motion: null });
    expect(at(0)).toEqual({
      title: "Welcome",
      trail: { kind: "deck", current: 1, total: 3, canPrev: false, canNext: true }
    });
    expect(at(1).trail).toMatchObject({ canPrev: true, canNext: true });
    expect(at(2)).toMatchObject({
      title: "Roadmap",
      trail: { current: 3, canPrev: true, canNext: false }
    });
  });

  it("keeps the page label while no title is known", () => {
    const blank = pageFieldFacts({
      label: "Pitch",
      deck: { index: 1, total: 3 },
      slides,
      motion: null
    });
    expect(blank.title).toBe("Pitch");
    const unread = pageFieldFacts({
      label: "Pitch",
      deck: { index: 0, total: 3 },
      slides: [],
      motion: null
    });
    expect(unread.title).toBe("Pitch");
  });

  it("shows a film's scene by the comment moment's rule and the time as the bar formats it", () => {
    expect(pageFieldFacts({ label: "Teaser", deck: null, slides: [], motion: film })).toEqual({
      title: "Teaser",
      trail: { kind: "film", scene: { current: 2, total: 3 }, time: "0:04.0" }
    });
    const before = pageFieldFacts({
      label: "Teaser",
      deck: null,
      slides: [],
      motion: { ...film, time: 0.4 }
    });
    expect(before.trail).toEqual({ kind: "film", scene: null, time: "0:00.4" });
  });

  it("adds nothing for a page that is neither", () => {
    expect(pageFieldFacts({ label: "Landing", deck: null, slides, motion: null })).toEqual({
      title: "Landing",
      trail: null
    });
  });
});
