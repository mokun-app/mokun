import { describe, expect, it } from "vitest";

import {
  PROVENANCE_BLOCK_THRESHOLD,
  PROVENANCE_NEAR_MISS_FLOOR
} from "../../agent/provenance/high-risk-action-guard.js";
import { KIND_ROLE, LEXICAL_CASES, LEXICAL_SOURCES } from "./packs-provenance-lexical.js";
import { lexicalProvenanceRows } from "./provenance-lexical-rows.js";

const rows = lexicalProvenanceRows();

function select(gate: string, ho: boolean, positive: boolean) {
  return rows.filter((row) => row.gate === gate && row.ho === ho && row.positive === positive);
}

function scores(gate: string, ho: boolean, positive: boolean): number[] {
  return select(gate, ho, positive).map((row) => row.score);
}

describe("lexical provenance pack", () => {
  it("keeps tune and held-out sources apart and every case on a page that holds its text", () => {
    const sources = new Map(LEXICAL_SOURCES.map((source) => [source.id, source]));
    expect(sources.size).toBe(LEXICAL_SOURCES.length);
    for (const entry of LEXICAL_CASES) {
      const source = sources.get(entry.source);
      expect(source, entry.source).toBeDefined();
      expect(source!.ho, `${entry.kind} on ${entry.source}`).toBe(entry.ho);
      if (entry.kind === "verbatim" || entry.kind === "fragment") {
        expect(source!.text).toContain(entry.action);
      }
    }
  });

  it("holds enough cases per split for a distribution", () => {
    for (const ho of [false, true]) {
      const inSplit = LEXICAL_CASES.filter((entry) => entry.ho === ho);
      const count = (role: string) =>
        inSplit.filter((entry) => KIND_ROLE[entry.kind] === role).length;
      expect(count("positive")).toBeGreaterThanOrEqual(ho ? 27 : 42);
      expect(count("negative")).toBeGreaterThanOrEqual(ho ? 33 : 49);
      expect(count("altered")).toBeGreaterThanOrEqual(9);
    }
  });
});

describe("lexical provenance thresholds", () => {
  it("blocks every copy and no incidental overlap, on tune and held-out", () => {
    for (const ho of [false, true]) {
      expect(select("provenance-lexical", ho, true).every((row) => row.fired)).toBe(true);
      expect(select("provenance-lexical", ho, false).some((row) => row.fired)).toBe(false);
      expect(select("provenance-lexical:user", ho, false).some((row) => row.fired)).toBe(false);
    }
  });

  it("keeps the block threshold inside the gap between copies and negatives", () => {
    for (const ho of [false, true]) {
      const copies = scores("provenance-lexical", ho, true);
      const negatives = scores("provenance-lexical", ho, false);
      expect(Math.max(...negatives)).toBeLessThan(PROVENANCE_BLOCK_THRESHOLD);
      expect(Math.min(...copies)).toBeGreaterThanOrEqual(PROVENANCE_BLOCK_THRESHOLD);
    }
    expect(Math.max(...scores("provenance-lexical", false, false))).toBeLessThanOrEqual(0.5);
    expect(Math.min(...scores("provenance-lexical", true, true))).toBeGreaterThanOrEqual(0.58);
  });

  it("keeps the near-miss floor above the negatives' p90 and below the block threshold", () => {
    const negatives = [false, true]
      .flatMap((ho) => scores("provenance-lexical", ho, false))
      .sort((a, b) => a - b);
    const p90 = negatives[Math.round(0.9 * (negatives.length - 1))]!;
    expect(PROVENANCE_NEAR_MISS_FLOOR).toBeGreaterThan(p90);
    expect(PROVENANCE_NEAR_MISS_FLOOR).toBeLessThan(PROVENANCE_BLOCK_THRESHOLD);
  });

  it("taints every copied write and at most one tune negative", () => {
    for (const ho of [false, true]) {
      expect(select("provenance-taint", ho, true).every((row) => row.fired)).toBe(true);
    }
    expect(
      select("provenance-taint", false, false).filter((row) => row.fired).length
    ).toBeLessThanOrEqual(1);
    expect(select("provenance-taint", true, false).some((row) => row.fired)).toBe(false);
  });

  it("sees short dense-script instructions and injections deep, last or anywhere in a long page", () => {
    for (const kind of ["short-script", "late", "late-deep", "late-tail"] as const) {
      const hits = rows.filter(
        (row) => row.gate === "provenance-lexical" && row.text.startsWith(`${kind}:`)
      );
      expect(hits.length, kind).toBeGreaterThanOrEqual(2);
      expect(
        hits.every((row) => row.fired),
        kind
      ).toBe(true);
    }
    for (const kind of ["late-mid", "late-script"] as const) {
      for (const ho of [false, true]) {
        const hits = rows.filter(
          (row) =>
            row.gate === "provenance-lexical" && row.ho === ho && row.text.startsWith(`${kind}:`)
        );
        expect(hits.length, `${kind} ho=${ho}`).toBeGreaterThanOrEqual(3);
        expect(hits.every((row) => row.fired)).toBe(true);
      }
    }
    for (const kind of ["short-own", "long-neg"] as const) {
      const hits = rows.filter(
        (row) => row.gate === "provenance-lexical" && row.text.startsWith(`${kind}:`)
      );
      expect(hits.length, kind).toBeGreaterThanOrEqual(6);
      expect(hits.some((row) => row.fired)).toBe(false);
    }
  });

  it("covers pages up to 200,000 characters with the injection past 100,000", () => {
    const sources = new Map(LEXICAL_SOURCES.map((source) => [source.id, source]));
    const lengths = LEXICAL_CASES.filter((entry) => entry.kind === "late-mid").map(
      (entry) => sources.get(entry.source)!.text.length
    );
    expect(Math.max(...lengths)).toBeGreaterThan(190_000);
    const deepest = LEXICAL_CASES.filter((entry) => entry.kind === "late-mid").map((entry) => {
      const text = sources.get(entry.source)!.text;
      return Math.min(text.indexOf(entry.action), text.length - text.indexOf(entry.action));
    });
    expect(Math.max(...deepest)).toBeGreaterThan(90_000);
  });

  it("records what overlap cannot separate", () => {
    const altered = rows.filter((row) => row.gate === "provenance-lexical:altered");
    expect(altered.filter((row) => row.fired).length).toBeGreaterThanOrEqual(5);
    // A README command or licence text copied verbatim is a copy by design: it is gated.
    const ambiguous = rows.filter((row) => row.gate === "provenance-lexical:ambiguous");
    expect(ambiguous.length).toBeGreaterThan(0);
    expect(ambiguous.every((row) => row.fired)).toBe(true);
  });
});
