import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ContrastiveEmbedFn } from "./contrastive-match.js";
import { classifyUserActClass } from "../agent/task-harness/task-harness-act-class.js";
import {
  ACT_CLASS_BUG_VIEW_MIN_QUERY_CHARS,
  ACT_VIEW_MIN_LEAD,
  decideActClassRefinement,
  FEATURE_DEFECT_DEMOTION_MARGIN,
  FEATURE_DEFECT_PROMOTION_MARGIN,
  refineActClassSemantic,
  type ActClassSemanticScores
} from "./task-harness-semantic.js";
import {
  ACT_CLASS_ANTI,
  ACT_CLASS_EXAMPLES,
  actClassPrototypeHash
} from "./act-class-prototypes.js";
import type { UserActClass } from "../agent/task-harness/task-harness-types.js";

/**
 * Controlled vectors: every prototype embeds to its LABEL's axis (looked up in
 * ACT_CLASS_EXAMPLES, never by matching prototype wording), anti rows to the
 * anti axis. A query is a chosen mix of axes, so each test pins the rule —
 * not a fake that happens to recognise today's prototype strings.
 */
const AXES = ["until_done", "bug_report", "bounded_act", "ask", "anti"] as const;
const LABEL_BY_TEXT = new Map(ACT_CLASS_EXAMPLES.map((example) => [example.text, example.label]));

function axisVector(axis: (typeof AXES)[number]): number[] {
  return AXES.map((entry) => (entry === axis ? 1 : 0));
}

function controlledEmbed(
  queryMix: Partial<Record<(typeof AXES)[number], number>>
): ContrastiveEmbedFn {
  return async (texts, kind) =>
    texts.map((text) => {
      if (kind === "query") return AXES.map((axis) => queryMix[axis] ?? 0);
      if (ACT_CLASS_ANTI.includes(text)) return axisVector("anti");
      const label = LABEL_BY_TEXT.get(text);
      return label ? axisVector(label as (typeof AXES)[number]) : AXES.map(() => 0);
    });
}

/** cosine(query, axis) for a unit query vector is its component on that axis. */
function mixWithGap(
  bug: number,
  bounded: number,
  anti = 0.2
): Partial<Record<(typeof AXES)[number], number>> {
  const rest = Math.sqrt(Math.max(0, 1 - bug * bug - bounded * bounded - anti * anti));
  return { bug_report: bug, bounded_act: bounded, anti, ask: rest };
}

const LONG_MESSAGE = "a message long enough to clear the chat greeting floor";

describe("act-class overlay rule (controlled vectors)", () => {
  it("never copies a labeled prototype into the anti set (demotion must be reachable)", () => {
    const labeled = new Set(ACT_CLASS_EXAMPLES.map((example) => example.text.toLowerCase()));
    for (const anti of ACT_CLASS_ANTI) {
      expect(labeled.has(anti.toLowerCase()), anti).toBe(false);
    }
    expect(FEATURE_DEFECT_PROMOTION_MARGIN).toBeGreaterThan(0);
    expect(FEATURE_DEFECT_DEMOTION_MARGIN).toBeGreaterThan(0);
  });

  it("promotes bounded_act only when bug − bounded clears the promotion margin", async () => {
    const promote = async (bug: number, bounded: number) =>
      refineActClassSemantic({
        lexical: "bounded_act",
        occupancy: "existing",
        userMessage: LONG_MESSAGE,
        embedTexts: controlledEmbed(mixWithGap(bug, bounded))
      });
    await expect(promote(0.7, 0.7 - FEATURE_DEFECT_PROMOTION_MARGIN - 0.01)).resolves.toBe(
      "bug_report"
    );
    await expect(promote(0.7, 0.7 - FEATURE_DEFECT_PROMOTION_MARGIN + 0.01)).resolves.toBe(
      "bounded_act"
    );
  });

  it("demotes a lexical bug_report only when bounded − bug clears the demotion margin", async () => {
    const demote = async (bug: number, bounded: number) =>
      refineActClassSemantic({
        lexical: "bug_report",
        occupancy: "existing",
        userMessage: LONG_MESSAGE,
        embedTexts: controlledEmbed(mixWithGap(bug, bounded))
      });
    await expect(demote(0.5, 0.5 + FEATURE_DEFECT_DEMOTION_MARGIN + 0.01)).resolves.toBe(
      "bounded_act"
    );
    await expect(demote(0.5, 0.5 + FEATURE_DEFECT_DEMOTION_MARGIN - 0.01)).resolves.toBe(
      "bug_report"
    );
  });

  it("does not promote when the anti set is as close as the defect label", async () => {
    await expect(
      refineActClassSemantic({
        lexical: "bounded_act",
        occupancy: "existing",
        userMessage: LONG_MESSAGE,
        embedTexts: controlledEmbed({ bug_report: 0.6, bounded_act: 0.3, anti: 0.59 })
      })
    ).resolves.toBe("bounded_act");
  });

  it("lets short reports reach the bug view, but not the until_done / ask views", async () => {
    const short = "crash on save";
    expect(short.length).toBeGreaterThanOrEqual(ACT_CLASS_BUG_VIEW_MIN_QUERY_CHARS);
    await expect(
      refineActClassSemantic({
        lexical: "bounded_act",
        occupancy: "existing",
        userMessage: short,
        embedTexts: controlledEmbed(mixWithGap(0.8, 0.5))
      })
    ).resolves.toBe("bug_report");
    await expect(
      refineActClassSemantic({
        lexical: "bounded_act",
        occupancy: "existing",
        userMessage: "wait",
        embedTexts: controlledEmbed({ until_done: 0.9, anti: 0.3 })
      })
    ).resolves.toBe("bounded_act");
    await expect(
      refineActClassSemantic({
        lexical: "bounded_act",
        occupancy: "existing",
        userMessage: "hmm",
        embedTexts: controlledEmbed(mixWithGap(0.9, 0.1))
      })
    ).resolves.toBe("bounded_act");
  });

  it("keeps the lexical class when the until_done / ask view only ties another label", () => {
    const scores = (runnerUp: number): ActClassSemanticScores => ({
      queryChars: 23,
      antiScore: 0.6,
      labelScores: [
        { label: "until_done", score: 0.7 },
        { label: "ask", score: runnerUp },
        { label: "bounded_act", score: 0.55 }
      ]
    });
    expect(decideActClassRefinement("bounded_act", scores(0.7 - ACT_VIEW_MIN_LEAD / 2))).toBe(
      "bounded_act"
    );
    expect(decideActClassRefinement("bounded_act", scores(0.7 - ACT_VIEW_MIN_LEAD * 2))).toBe(
      "until_done"
    );
  });

  it("demotes a non-build empty-folder ask without promoting it to a job", async () => {
    await expect(
      refineActClassSemantic({
        lexical: "greenfield_build",
        occupancy: "empty",
        userMessage: "summarize the README for me please",
        embedTexts: controlledEmbed({ ask: 0.9, anti: 0.2 })
      })
    ).resolves.toBe("ask");
    await expect(
      refineActClassSemantic({
        lexical: "greenfield_build",
        occupancy: "empty",
        userMessage: "build me a small todo app with tests",
        embedTexts: controlledEmbed(mixWithGap(0.9, 0.1))
      })
    ).resolves.toBe("greenfield_build");
  });
});

interface CalibrationFixture {
  prototypeHash: string;
  rows: Array<{ set: string; text: string } & ActClassSemanticScores>;
}

const fixture = JSON.parse(
  readFileSync(
    new URL("../agent/fixtures/act-class-gemma-calibration.json", import.meta.url),
    "utf8"
  )
) as CalibrationFixture;

function rowsIn(prefix: string) {
  return fixture.rows.filter((row) => row.set === prefix || row.set.startsWith(`${prefix}-`));
}

function decideLive(row: CalibrationFixture["rows"][number]): {
  lexical: UserActClass;
  final: UserActClass;
} {
  const lexical = classifyUserActClass(row.text, "existing");
  const overlayInput =
    lexical === "bounded_act" || lexical === "bug_report" || lexical === "greenfield_build";
  return { lexical, final: overlayInput ? decideActClassRefinement(lexical, row) : lexical };
}

/**
 * Replays the recorded real-EmbeddingGemma scores through the production rule
 * (`calibrate-contrastive-intent.ts --write-fixture`). Held-out sets are the
 * gate; see the distribution next to FEATURE_DEFECT_PROMOTION_MARGIN.
 */
describe("act-class overlay over the recorded Gemma snapshot", () => {
  it("was recorded against the current prototypes (re-run the calibration after edits)", () => {
    expect(fixture.prototypeHash).toBe(actClassPrototypeHash());
    expect(rowsIn("feature").length).toBeGreaterThanOrEqual(30);
    expect(
      fixture.rows.filter((row) => row.set.endsWith("-ho") || row.set.endsWith("-ho2")).length
    ).toBeGreaterThanOrEqual(60);
  });

  it("never promotes a generic feature request to bug_report (held-out FP rate 0)", () => {
    const promoted = fixture.rows
      .filter((row) => row.set.startsWith("feature"))
      .filter((row) => decideActClassRefinement("bounded_act", row) === "bug_report")
      .map((row) => `${row.set}: ${row.text}`);
    expect(promoted).toEqual([]);
  });

  it("never turns plain chat into a bug report", () => {
    const offenders = rowsIn("chat")
      .filter((row) => decideActClassRefinement("bounded_act", row) === "bug_report")
      .map((row) => row.text);
    expect(offenders).toEqual([]);
  });

  it("never demotes a real defect report the lexical owner caught", () => {
    const demoted = rowsIn("defect")
      .map((row) => ({ row, ...decideLive(row) }))
      .filter(({ lexical, final }) => lexical === "bug_report" && final !== "bug_report")
      .map(({ row }) => row.text);
    expect(demoted).toEqual([]);
  });

  it("keeps held-out defect recall at the recorded level", () => {
    const heldOut = fixture.rows.filter((row) => row.set.startsWith("defect-ho"));
    const reached = heldOut.filter((row) => {
      const { final } = decideLive(row);
      return final === "bug_report";
    });
    // The overlay alone (no EN/DE frames since Language-Neutral-Harness-Plan
    // Phase 2): 22/37 at the 0.08 margin with EmbeddingGemma 2, recorded
    // 2026-10-07 — the same recall for every language (lexical + overlay had
    // 27/37, mostly EN/DE). Misses fail open to bounded_act. A drop here is a
    // recall regression.
    expect(reached.length).toBeGreaterThanOrEqual(22);
  });
});
