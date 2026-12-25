import { describe, expect, it } from "vitest";

import { TURN_CYCLE_SIMILARITY_THRESHOLD } from "../../agent/orchestrator/turn-cycle-fingerprint.js";
import { KIND_SPEC, TURN_CYCLE_CASES } from "./packs-turn-cycle.js";
import { turnCycleRows } from "./turn-cycle-rows.js";

const rows = turnCycleRows();

function select(gate: string, ho: boolean, positive: boolean) {
  return rows.filter((row) => row.gate === gate && row.ho === ho && row.positive === positive);
}

/** Rows on the wrong side of `threshold`: missed repeats plus progress pairs flagged as cycles. */
function errorsAt(threshold: number, ho: boolean): number {
  return (
    select("turn-cycle", ho, true).filter((row) => row.score < threshold).length +
    select("turn-cycle", ho, false).filter((row) => row.score >= threshold).length
  );
}

describe("turn-cycle pack", () => {
  it("holds enough pairs per split for a distribution", () => {
    for (const ho of [false, true]) {
      expect(select("turn-cycle", ho, true).length).toBeGreaterThanOrEqual(ho ? 20 : 40);
      expect(select("turn-cycle", ho, false).length).toBeGreaterThanOrEqual(ho ? 20 : 40);
    }
  });

  it("covers spaced and unspaced scripts, and keeps the splits on their own families", () => {
    const langs = new Set(TURN_CYCLE_CASES.map((entry) => entry.lang));
    for (const lang of ["en", "de", "es", "fr", "ru", "ar", "ja", "zh", "th"]) {
      expect(langs.has(lang), lang).toBe(true);
    }
    const hoFamilies = new Set(TURN_CYCLE_CASES.filter((entry) => entry.ho).map((e) => e.family));
    expect(TURN_CYCLE_CASES.every((entry) => entry.ho === hoFamilies.has(entry.family))).toBe(true);
  });

  it("restates every repeat in different bytes", () => {
    for (const entry of TURN_CYCLE_CASES) {
      if (KIND_SPEC[entry.kind].role === "split" || entry.kind.endsWith("verbatim")) continue;
      expect(
        JSON.stringify(entry.a) === JSON.stringify(entry.b),
        `${entry.kind} ${entry.family}`
      ).toBe(false);
    }
  });
});

describe("turn-cycle similarity threshold", () => {
  it("separates held-out repeats from progress completely", () => {
    expect(errorsAt(TURN_CYCLE_SIMILARITY_THRESHOLD, true)).toBe(0);
  });

  it("sits on the tune error plateau", () => {
    const sweep = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95].map((t) => errorsAt(t, false));
    expect(errorsAt(TURN_CYCLE_SIMILARITY_THRESHOLD, false)).toBeLessThanOrEqual(
      Math.min(...sweep) + 3
    );
  });

  it("misses at most the few repeats whose counters tick across a short turn", () => {
    const missed = select("turn-cycle", false, true).filter((row) => !row.fired);
    expect(missed.length).toBeLessThanOrEqual(6);
    expect(missed.every((row) => /^(u-)?(counter|clause) /.test(row.text))).toBe(true);
  });

  it("flags only progress pairs that restate a long preamble", () => {
    const flagged = select("turn-cycle", false, false).filter((row) => row.fired);
    expect(flagged.length).toBeLessThanOrEqual(8);
    expect(flagged.every((row) => /t-(find|callers)/.test(row.text))).toBe(true);
  });

  it("never reaches the text gate for turns whose tool pattern differs", () => {
    const split = rows.filter((row) => row.gate === "turn-cycle:split");
    expect(split.length).toBeGreaterThan(0);
    expect(split.some((row) => row.fired)).toBe(false);
    // The text alone would have flagged most of them: the pattern carries the verdict.
    expect(
      split.filter((row) => row.score >= TURN_CYCLE_SIMILARITY_THRESHOLD).length
    ).toBeGreaterThan(0);
  });

  it("records what text similarity cannot separate", () => {
    const templated = rows.filter((row) => row.gate === "turn-cycle:ambiguous");
    expect(templated.length).toBeGreaterThan(0);
    expect(templated.every((row) => row.fired)).toBe(true);
  });

  it("scores scripts written without spaces like the spaced ones", () => {
    const unspaced = (ho: boolean, positive: boolean) =>
      select("turn-cycle", ho, positive).filter((row) => row.text.startsWith("u-"));
    expect(unspaced(true, true).length).toBeGreaterThanOrEqual(12);
    expect(unspaced(true, true).every((row) => row.fired)).toBe(true);
    expect(unspaced(true, false).some((row) => row.fired)).toBe(false);
    expect(unspaced(false, false).some((row) => row.fired)).toBe(false);
    const fired = unspaced(false, true).filter((row) => row.fired).length;
    expect(fired / unspaced(false, true).length).toBeGreaterThanOrEqual(0.8);
    const verbatim = unspaced(true, true).filter((row) => row.text.startsWith("u-verbatim"));
    expect(verbatim.length).toBeGreaterThan(0);
    expect(verbatim.every((row) => row.score === 1)).toBe(true);
  });
});
