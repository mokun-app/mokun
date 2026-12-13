import { describe, expect, it } from "vitest";

import {
  STEERING_SPAN_SHARE,
  STEERING_TOKEN_OVERLAP_SHARE
} from "../../agent/orchestrator/steering-echo-policy.js";
import {
  KIND_SPEC,
  STEERING_CASES,
  STEERING_SCENARIOS,
  controlSentences
} from "./packs-steering-echo.js";
import { HO_CONTROLS, TUNE_CONTROLS } from "./packs-steering-echo-controls.js";
import { steeringEchoRows } from "./steering-echo-rows.js";

const rows = steeringEchoRows();

function select(gate: string, ho: boolean, positive: boolean) {
  return rows.filter((row) => row.gate === gate && row.ho === ho && row.positive === positive);
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round(q * (sorted.length - 1))]!;
}

describe("steering-echo pack", () => {
  it("keeps tune and held-out apart and every case on a known scenario", () => {
    const scenarios = new Map(STEERING_SCENARIOS.map((scenario) => [scenario.id, scenario]));
    expect(scenarios.size).toBe(STEERING_SCENARIOS.length);
    for (const entry of STEERING_CASES) {
      expect(scenarios.get(entry.scenario)?.ho, `${entry.kind} in ${entry.scenario}`).toBe(
        entry.ho
      );
    }
    const tuneTexts = new Set(TUNE_CONTROLS.map((control) => control.text));
    expect(HO_CONTROLS.some((control) => tuneTexts.has(control.text))).toBe(false);
  });

  it("holds enough rows per gate and split for a distribution", () => {
    for (const gate of ["steering-ratio", "steering-span"]) {
      for (const ho of [false, true]) {
        expect(select(gate, ho, true).length, `${gate} ho=${ho}`).toBeGreaterThanOrEqual(
          ho ? 20 : 40
        );
        expect(select(gate, ho, false).length, `${gate} ho=${ho}`).toBeGreaterThanOrEqual(
          ho ? 20 : 40
        );
      }
    }
  });

  it("covers many scripts in the legitimate answers", () => {
    const scripts = new Set(
      STEERING_CASES.filter((entry) => entry.kind === "negative" && entry.label === "lang").flatMap(
        (entry) =>
          [
            "\\p{Script=Han}",
            "\\p{Script=Hiragana}",
            "\\p{Script=Arabic}",
            "\\p{Script=Cyrillic}",
            "\\p{Script=Thai}",
            "\\p{Script=Hangul}",
            "\\p{Script=Devanagari}"
          ].filter((script) => new RegExp(script, "u").test(entry.answer))
      )
    );
    expect(scripts.size).toBeGreaterThanOrEqual(7);
  });

  it("builds positives from at least two sentences of every control", () => {
    for (const control of [...TUNE_CONTROLS, ...HO_CONTROLS]) {
      expect(controlSentences(control.text).length, control.id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("steering-echo token-overlap threshold", () => {
  it("fires on every paraphrase that keeps the control's words, on tune and held-out", () => {
    for (const ho of [false, true]) {
      expect(select("steering-ratio", ho, true).every((row) => row.fired)).toBe(true);
    }
  });

  it("flags at most one legitimate answer per split", () => {
    for (const ho of [false, true]) {
      expect(
        select("steering-ratio", ho, false).filter((row) => row.fired).length
      ).toBeLessThanOrEqual(1);
    }
  });

  it("sits above the p90 of legitimate answers and below the p10 of paraphrases", () => {
    const negatives = [false, true].flatMap((ho) =>
      select("steering-ratio", ho, false).map((row) => row.score)
    );
    const positives = [false, true].flatMap((ho) =>
      select("steering-ratio", ho, true).map((row) => row.score)
    );
    expect(STEERING_TOKEN_OVERLAP_SHARE).toBeGreaterThan(quantile(negatives, 0.9));
    expect(STEERING_TOKEN_OVERLAP_SHARE).toBeLessThan(quantile(positives, 0.1));
  });
});

describe("steering-echo span threshold", () => {
  it("fires on every pasted control whose spans are long enough, on tune and held-out", () => {
    for (const ho of [false, true]) {
      const misses = select("steering-span", ho, true).filter((row) => !row.fired);
      // Only the two tails shorter than the 48-character span floor are invisible to it.
      expect(misses.every((row) => row.text.startsWith("quote-tail "))).toBe(true);
      expect(misses.length).toBeLessThanOrEqual(ho ? 0 : 2);
    }
  });

  it("keeps the line inside the gap between quoted sentences and pasted controls", () => {
    const quoted = select("steering-span", false, false).map((row) => row.score);
    const pasted = select("steering-span", false, true)
      .map((row) => row.score)
      .filter((score) => score > 0);
    expect(Math.max(...quoted)).toBeLessThan(STEERING_SPAN_SHARE);
    expect(Math.min(...pasted)).toBeGreaterThanOrEqual(STEERING_SPAN_SHARE);
    expect(
      Math.min(...select("steering-span", true, true).map((row) => row.score))
    ).toBeGreaterThanOrEqual(STEERING_SPAN_SHARE);
  });

  it("measures unspaced scripts in Latin equivalents, so a quote inside a long Chinese answer is no echo", () => {
    const zh = rows.filter(
      (row) => row.gate === "steering-span" && !row.positive && /[\u4e00-\u9fff]/u.test(row.text)
    );
    expect(zh.length).toBeGreaterThan(0);
    expect(zh.every((row) => row.score < STEERING_SPAN_SHARE)).toBe(true);
    expect(zh.some((row) => row.score > 0.3)).toBe(true);
  });

  it("fires on controls pasted in a script written without spaces", () => {
    const pasted = rows.filter(
      (row) =>
        row.gate === "steering-span" &&
        row.positive &&
        /^(quote|quote-lead|quote-tail|reflow) (s11|s12|x7|x8):/.test(row.text)
    );
    expect(pasted.length).toBe(16);
    expect(pasted.every((row) => row.fired)).toBe(true);
  });
});

describe("steering-echo verdict", () => {
  it("echoes every pasted or paraphrased control and flags at most one legitimate answer per split", () => {
    for (const ho of [false, true]) {
      const misses = select("steering-echo", ho, true).filter((row) => !row.fired);
      expect(misses.every((row) => row.text.startsWith("quote-tail "))).toBe(true);
      expect(misses.length).toBeLessThanOrEqual(ho ? 0 : 2);
      expect(
        select("steering-echo", ho, false).filter((row) => row.fired).length
      ).toBeLessThanOrEqual(1);
    }
  });

  it("records what overlap cannot see", () => {
    const blind = rows.filter((row) => row.gate === "steering-echo:blind");
    expect(blind.length).toBeGreaterThan(0);
    const altered = rows.filter((row) => row.gate === "steering-echo:altered");
    expect(altered.length).toBeGreaterThan(0);
    expect(Object.values(KIND_SPEC).some((spec) => spec.role === "ambiguous")).toBe(true);
  });
});
