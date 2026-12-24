import { describe, expect, it } from "vitest";

import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { selectGoalPassages } from "../../tools/web/web-passage-select.js";
import { LEXICONS, type PassageLang } from "./packs-web-passages-lexicon.js";
import { PASSAGE_BUDGETS, PASSAGE_CASES, PASSAGE_LEAD_CASES } from "./packs-web-passages.js";
import { webPassageRows } from "./web-passage-rows.js";

const rows = webPassageRows();

function recall(gate: string, ho: boolean): number {
  const inSplit = rows.filter((row) => row.gate === gate && row.ho === ho);
  return inSplit.filter((row) => row.fired).length / inSplit.length;
}

describe("web-passage pack", () => {
  it("holds a balanced grid of languages, shapes and answer positions per split", () => {
    for (const ho of [false, true]) {
      const inSplit = PASSAGE_CASES.filter((entry) => entry.ho === ho);
      expect(inSplit.length).toBeGreaterThanOrEqual(80);
      for (const lang of Object.keys(LEXICONS) as PassageLang[]) {
        expect(inSplit.filter((entry) => entry.lang === lang).length).toBe(12);
      }
      for (const key of ["shape", "position", "style", "size"] as const) {
        const counts = new Map<unknown, number>();
        for (const entry of inSplit) counts.set(entry[key], (counts.get(entry[key]) ?? 0) + 1);
        expect(Math.min(...counts.values()), key).toBeGreaterThanOrEqual(inSplit.length / 6);
      }
    }
  });

  it("puts every answer on its page, on pages longer than the largest budget", () => {
    const largest = Math.max(...PASSAGE_BUDGETS);
    for (const entry of PASSAGE_CASES) {
      expect(entry.content, entry.id).toContain(entry.answer);
      if (entry.context) expect(entry.content, entry.id).toContain(entry.context);
      expect(latinEquivalentLength(entry.content), entry.id).toBeGreaterThan(largest);
    }
  });

  it("keeps held-out pages free of tune entities", () => {
    for (const lang of Object.keys(LEXICONS) as PassageLang[]) {
      const tuneEntities = LEXICONS[lang].entities.slice(0, 12);
      for (const entry of PASSAGE_CASES.filter((e) => e.ho && e.lang === lang)) {
        expect(
          tuneEntities.some((name) => entry.content.includes(name)),
          entry.id
        ).toBe(false);
      }
    }
  });
});

describe("web-passage selection", () => {
  it("keeps the answer sentence at the recorded recall on tune and held-out", () => {
    // Recorded at chunk 700: tune 22 / 35 / 70 / 83 of 84, held-out 24 / 39 / 72 / 82 of 84.
    for (const ho of [false, true]) {
      expect(recall("web-passage@800", ho)).toBeGreaterThanOrEqual(0.25);
      expect(recall("web-passage@1500", ho)).toBeGreaterThanOrEqual(0.4);
      expect(recall("web-passage@6000", ho)).toBeGreaterThanOrEqual(0.83);
      expect(recall("web-passage@14000", ho)).toBeGreaterThanOrEqual(0.97);
    }
  });

  it("keeps whole answer paragraphs at generous budgets", () => {
    // Recorded: 36 / 42 at 6_000 and 42 | 41 of 42 at 14_000.
    for (const ho of [false, true]) {
      expect(recall("web-passage-context@6000", ho)).toBeGreaterThanOrEqual(0.85);
      expect(recall("web-passage-context@14000", ho)).toBeGreaterThanOrEqual(0.97);
    }
  });

  it("keeps the answer when the answer sits at the head of the page", () => {
    const heads = new Set(
      PASSAGE_CASES.filter((entry) => entry.position === "head").map((entry) => entry.id)
    );
    const atHead = rows.filter(
      (row) => row.gate === "web-passage@6000" && heads.has(row.text.split(": ")[1]!)
    );
    expect(atHead.filter((row) => row.fired).length / atHead.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe("web-passage first paragraph", () => {
  it("puts the answer inside the first chunk but mostly past the head slice of the smallest budget", () => {
    const smallestHead = Math.floor(Math.min(...PASSAGE_BUDGETS) * 0.2);
    const offsets = PASSAGE_LEAD_CASES.map((entry) =>
      latinEquivalentLength(entry.content.slice(0, entry.content.indexOf(entry.answer)))
    );
    expect(PASSAGE_LEAD_CASES.length).toBe(84);
    expect(Math.max(...offsets)).toBeLessThan(1_500);
    expect(offsets.filter((offset) => offset > smallestHead).length).toBeGreaterThanOrEqual(70);
  });

  it("keeps an answer in the first paragraph, which chunk 0's ranking used to drop", () => {
    // Recorded: tune 12 / 16 / 38 / 42 of 42, held-out 8 / 24 / 40 / 42 (1 / 9 / 38 / 42 | 2 / 15 / 36 / 42 before).
    const lead = (budget: number, ho: boolean): number => {
      const inSplit = PASSAGE_LEAD_CASES.filter((entry) => entry.ho === ho);
      const kept = inSplit.filter((entry) =>
        selectGoalPassages(entry.content, entry.goal, budget).includes(entry.answer)
      );
      return kept.length / inSplit.length;
    };
    for (const ho of [false, true]) {
      expect(lead(800, ho)).toBeGreaterThanOrEqual(0.15);
      expect(lead(1500, ho)).toBeGreaterThanOrEqual(0.35);
      expect(lead(6000, ho)).toBeGreaterThanOrEqual(0.88);
      expect(lead(14000, ho)).toBe(1);
    }
  });
});

describe("web-passage table header", () => {
  it("shows the header lines with the answer row whenever the row is shown at a generous budget", () => {
    // Recorded: row and header together 15 | 15 of 21 at 6_000 and 20 | 19 at 14_000; 13 | 15 and 20 | 19 without.
    const tables = PASSAGE_CASES.filter((entry) => entry.header);
    for (const budget of PASSAGE_BUDGETS) {
      for (const entry of tables) {
        const selected = selectGoalPassages(entry.content, entry.goal, budget);
        if (selected.includes(entry.answer)) expect(selected, entry.id).toContain(entry.header);
      }
    }
  });

  it("scores the header gate at the recorded recall", () => {
    for (const ho of [false, true]) {
      expect(recall("web-passage-header@6000", ho)).toBeGreaterThanOrEqual(0.7);
      expect(recall("web-passage-header@14000", ho)).toBeGreaterThanOrEqual(0.9);
    }
  });
});
