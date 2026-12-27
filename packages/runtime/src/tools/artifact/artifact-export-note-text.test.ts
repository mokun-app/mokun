import { describe, expect, it } from "vitest";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { deckNotePhrases, soundNotePhrases } from "./artifact-export-note-text.js";

const DECK = {
  pictureSlides: [2, 5],
  missingFonts: ["Brand Sans", "Zeta"],
  chartFallbacks: [{ slide: 5 }, { slide: 3 }, { slide: 5 }],
  tableFallbacks: [{ slide: 6 }],
  template: {
    name: "Northwind.potx",
    layoutFallbacks: [3, 4],
    ratio: "4:3",
    letterboxed: true
  }
};

describe("the export note as sentences", () => {
  it("words every part of a deck note in the base language, in reading order", () => {
    expect(renderStepPhrase("en", deckNotePhrases(DECK))).toBe(
      [
        "Built on template “Northwind.potx”",
        "On the template's blank layout, no matching layout declared: slide 3, slide 4",
        "Template is 4:3: slides are letterboxed",
        "Kept as pictures, not editable: slide 2, slide 5",
        "Charts kept as pictures, not editable: slide 3, slide 5",
        "Tables kept as text boxes and pictures, not editable as tables: slide 6",
        "Fonts not embedded, PowerPoint may substitute them: Brand Sans, Zeta"
      ].join(" · ")
    );
  });

  it.each(DISPLAY_LOCALES)("words every note key in %s with its data", (locale) => {
    const deck = renderStepPhrase(locale, deckNotePhrases(DECK));
    for (const data of ["Northwind.potx", "4:3", "Brand Sans, Zeta", "6"]) {
      expect(deck).toContain(data);
    }
    expect(deck?.split(" · ")).toHaveLength(7);
    for (const reason of ["opus", "encoder", "failed"] as const) {
      const sound = renderStepPhrase(locale, soundNotePhrases([reason]));
      expect(sound).toBeTruthy();
      if (locale !== "en") {
        expect(sound).not.toBe(renderStepPhrase("en", soundNotePhrases([reason])));
      }
    }
  });

  it("says nothing when there is nothing to report", () => {
    expect(deckNotePhrases({ pictureSlides: [], missingFonts: [] })).toEqual([]);
    expect(soundNotePhrases([])).toEqual([]);
  });
});
