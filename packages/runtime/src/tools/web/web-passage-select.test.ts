import { describe, expect, it } from "vitest";

import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import {
  PASSAGE_GAP_MARKER,
  selectGoalPassages,
  semanticPassageScores
} from "./web-passage-select.js";

const filler = (label: string) =>
  `${label} ${"general background text about the organisation and its history. ".repeat(12)}`;

describe("selectGoalPassages", () => {
  it("returns content that fits unchanged", () => {
    expect(selectGoalPassages("short page", "anything", 100)).toBe("short page");
  });

  it("keeps the head and pulls the matching passage from deep in the page", () => {
    const page = [
      "# Annual report",
      filler("Intro"),
      ...Array.from({ length: 30 }, (_, index) => filler(`Section ${index}`)),
      "## Pricing\nThe enterprise plan costs 49 EUR per seat and month, billed yearly.",
      ...Array.from({ length: 10 }, (_, index) => filler(`Appendix ${index}`))
    ].join("\n\n");
    const selected = selectGoalPassages(page, "enterprise plan pricing per seat", 3_000);

    expect(selected.length).toBeLessThanOrEqual(3_000);
    expect(selected.startsWith("# Annual report")).toBe(true);
    expect(selected).toContain("49 EUR per seat");
    expect(selected).toContain(PASSAGE_GAP_MARKER);
  });

  it("splits a page without paragraph breaks (extracted PDF text)", () => {
    const page = `${"lorem ipsum dolor sit amet. ".repeat(600)}The measured half-life is 12.3 days. ${"lorem ipsum dolor sit amet. ".repeat(600)}`;
    const selected = selectGoalPassages(page, "measured half-life", 2_000);
    expect(selected).toContain("half-life is 12.3 days");
  });

  it("finds the passage on a Japanese page without spaces or paragraph breaks", () => {
    const background = "当社は長い歴史を持つ企業であり、多くの事業を展開しています。".repeat(150);
    const page = `${background}エンタープライズプランの料金は一席あたり月額四十九ユーロです。${background}`;
    const selected = selectGoalPassages(page, "エンタープライズプランの料金", 2_000);
    expect(selected).toContain("一席あたり月額四十九ユーロ");
  });

  it("takes the whole first chunk when the answer sits in it past the head slice", () => {
    const opening = `# Tariff guide\n\n${"The office is open on weekdays and closed on public holidays. ".repeat(8)}The harbour pass costs 18 EUR for adults.`;
    const page = [
      opening,
      ...Array.from({ length: 40 }, (_, index) => filler(`Chapter ${index}`))
    ].join("\n\n");
    const selected = selectGoalPassages(page, "harbour pass cost", 1_000);
    expect(opening.indexOf("harbour pass")).toBeGreaterThan(200);
    expect(selected).toContain("harbour pass costs 18 EUR");
    expect(selected.startsWith("# Tariff guide")).toBe(true);
  });

  it("keeps the head slice of the first chunk when the goal never matches it", () => {
    const opening = `# Welcome\n\n${"Cookie banner and navigation text for every visitor. ".repeat(12)}`;
    const page = [
      opening,
      ...Array.from({ length: 40 }, (_, index) => filler(`Chapter ${index}`)),
      "The harbour pass costs 18 EUR for adults.",
      ...Array.from({ length: 10 }, (_, index) => filler(`Appendix ${index}`))
    ].join("\n\n");
    const selected = selectGoalPassages(page, "harbour pass cost", 1_000);
    expect(selected.startsWith("# Welcome")).toBe(true);
    expect(selected).toContain("harbour pass costs 18 EUR");
  });

  it("never exceeds the budget, gap markers and separators included", () => {
    const page = Array.from({ length: 60 }, (_, index) =>
      index === 31 ? "The harbour pass costs 18 EUR for adults." : filler(`Chapter ${index}`)
    ).join("\n\n");
    for (const budget of [400, 800, 1_500, 4_000]) {
      const selected = selectGoalPassages(page, "harbour pass cost", budget);
      expect(latinEquivalentLength(selected)).toBeLessThanOrEqual(budget);
    }
  });

  it("repeats the table header above rows picked from the middle of a table", () => {
    const rows = Array.from({ length: 120 }, (_, index) =>
      index === 96
        ? "| Harlow | 31.4 | 52 |"
        : `| Pier ${index + 1} | ${10 + (index % 40)}.${index % 10} | ${index * 3} |`
    );
    const header = "| Pier | Depth in m | Berths |\n| --- | --- | --- |";
    const page = [filler("Intro"), [header, ...rows].join("\n"), filler("Outro")].join("\n\n");
    const selected = selectGoalPassages(page, "Harlow", 1_500);
    expect(selected).toContain("| Harlow |");
    expect(selected).toContain(header);
    expect(selected.indexOf(header)).toBeLessThan(selected.indexOf("| Harlow |"));
  });

  it("shows the table header once per run of adjacent picked chunks", () => {
    const rows = Array.from({ length: 120 }, (_, index) => `| Pier ${index + 1} | ${index * 3} |`);
    const header = "| Pier | Berths |\n| --- | --- |";
    const page = [filler("Intro"), [header, ...rows].join("\n"), filler("Outro")].join("\n\n");
    const selected = selectGoalPassages(page, "Pier berths", 6_000);
    for (const run of selected.split(PASSAGE_GAP_MARKER)) {
      expect(run.split(header).length - 1).toBeLessThanOrEqual(1);
    }
  });

  it("falls back to the head when nothing matches the goal", () => {
    const page = filler("Alpha").repeat(20);
    expect(selectGoalPassages(page, "zzzz qqqq", 500)).toBe(page.slice(0, 500));
  });
});

describe("selectGoalPassages in any script", () => {
  const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

  it("fills a Japanese page to the Latin-equivalent budget, not the raw character count", () => {
    const background = "𠮷野家は長い歴史を持つ企業であり、多くの事業を展開しています。".repeat(150);
    const page = `${background}エンタープライズプランの料金は一席あたり月額四十九ユーロです。${background}`;
    const selected = selectGoalPassages(page, "エンタープライズプランの料金", 2_000);

    expect(selected).toContain("一席あたり月額四十九ユーロ");
    expect(latinEquivalentLength(selected)).toBeLessThanOrEqual(2_000);
    // Three Latin equivalents per glyph: well under 2000 raw characters.
    expect(selected.length).toBeLessThan(1_000);
    expect(selected).not.toMatch(LONE_SURROGATE);
  });

  it("returns a page that fits the budget in Latin equivalents unchanged", () => {
    const page = "短いページです。".repeat(20);
    expect(latinEquivalentLength(page)).toBeLessThanOrEqual(600);
    expect(selectGoalPassages(page, "ページ", 600)).toBe(page);
    expect(selectGoalPassages(page, "ページ", 300)).not.toBe(page);
  });

  it("never splits a ZWJ emoji sequence when it falls back to the head", () => {
    const family = "👨\u200D👩\u200D👧\u200D👦";
    const page = family.repeat(400);
    const selected = selectGoalPassages(page, "zzzz", 500);

    expect(selected.length).toBeGreaterThan(0);
    expect(selected).toBe(family.repeat(selected.length / family.length));
    expect(latinEquivalentLength(selected)).toBeLessThanOrEqual(500);
  });

  it("never splits an Arabic letter from its vowel mark when it falls back to the head", () => {
    const unit = "بَ";
    const page = `${unit.repeat(900)} ${unit.repeat(900)}`;
    const selected = selectGoalPassages(page, "قققق", 501);

    expect(selected.length % unit.length).toBe(0);
    expect(selected).toBe(unit.repeat(selected.length / unit.length));
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.length).toBeLessThan(page.length);
  });
});

describe("semantic passage ranking", () => {
  const page = [
    "# Annual report",
    ...Array.from({ length: 20 }, (_, index) => filler(`Section ${index}`)),
    "Staff turnover fell to four percent after the new onboarding programme.",
    ...Array.from({ length: 20 }, (_, index) => filler(`Appendix ${index}`))
  ].join("\n\n");
  const goal = "how many employees left the company";
  // A stand-in embedder: vectors point at one axis for "leaving staff" texts, another for the rest.
  const embedder = {
    embed: async (texts: string[]) =>
      texts.map((text) => (/turnover|left/.test(text) ? [1, 0] : [0, 1]))
  };

  it("finds a passage that shares no term with the goal", async () => {
    expect(selectGoalPassages(page, goal, 2_000)).not.toContain("Staff turnover");
    const semantic = await semanticPassageScores(page, goal, embedder);
    expect(selectGoalPassages(page, goal, 2_000, semantic)).toContain("Staff turnover");
  });

  it("selects identically for the same page, goal and scores", async () => {
    const semantic = await semanticPassageScores(page, goal, embedder);
    expect(selectGoalPassages(page, goal, 2_000, semantic)).toBe(
      selectGoalPassages(page, goal, 2_000, semantic)
    );
  });

  it("falls back to the lexical ranking when the embedder fails or answers empty", async () => {
    const failing = {
      embed: async () => {
        throw new Error("model not loaded");
      }
    };
    const empty = { embed: async (texts: string[]) => texts.map(() => []) };
    expect(await semanticPassageScores(page, goal, failing)).toBeNull();
    expect(await semanticPassageScores(page, goal, empty)).toBeNull();
    expect(selectGoalPassages(page, goal, 2_000, null)).toBe(selectGoalPassages(page, goal, 2_000));
  });

  it("ignores scores computed for another page", () => {
    expect(selectGoalPassages(page, goal, 2_000, { scores: [1, 2, 3] })).toBe(
      selectGoalPassages(page, goal, 2_000)
    );
  });
});
