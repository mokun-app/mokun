/**
 * Confidence of a deep_research run, in two stages.
 *
 * Coverage (during the rounds): how broad the reading is — sources actually
 * read, distinct sites, official/academic hosts. It drives round control and
 * the `min_confidence` floor. Volume alone is not confidence: eight threads
 * of one forum are one site.
 *
 * Confidence (the final verdict): coverage plus corroboration from the
 * evidence map — the share of key claims stated by two or more independent
 * sites — minus disagreements between sources. Without a cross-check the
 * verdict says so and stays below "high".
 */

import { classifySourceHost } from "./web-search-filters.js";
import { sourceSiteKey } from "./web-search-url-normalize.js";

export interface ResearchConfidence {
  score: number;
  band: "low" | "medium" | "high";
  reasons: string[];
}

export interface ResearchCorroboration {
  /** Key claims the evidence map extracted. */
  claims: number;
  /** Claims stated by sources from two or more distinct sites. */
  corroborated: number;
  /** Points where sources disagree. */
  conflicts: number;
}

const SOURCE_TARGET = 8;
const SITE_TARGET = 6;
const OFFICIAL_TARGET = 2;
const UNCHECKED_CEILING = 0.65;

function round2(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

function band(score: number): ResearchConfidence["band"] {
  return score >= 0.7 ? "high" : score >= 0.4 ? "medium" : "low";
}

/** Breadth of what was read: count, distinct sites, official/academic hosts. */
export function scoreResearchCoverage(input: {
  sources: ReadonlyArray<{ url: string }>;
}): ResearchConfidence {
  const classes = input.sources.map((source) => classifySourceHost(source.url));
  const count = input.sources.length;
  const community = classes.filter((kind) => kind === "community").length;
  // A forum thread or a video is a lead, not a citable source: half weight.
  const weightedCount = count - community / 2;
  const sites = new Set(input.sources.map((source) => sourceSiteKey(source.url))).size;
  const official = classes.filter((kind) => kind === "official" || kind === "academic").length;
  const score =
    0.45 * Math.min(1, weightedCount / SOURCE_TARGET) +
    0.35 * Math.min(1, sites / SITE_TARGET) +
    0.2 * Math.min(1, official / OFFICIAL_TARGET);
  const reasons = [
    `${count} source${count === 1 ? "" : "s"} read`,
    `${sites} distinct site${sites === 1 ? "" : "s"}`,
    official > 0 ? `${official} official/academic` : "no official/academic source",
    ...(community > 0 ? [`${community} user-generated`] : [])
  ];
  const rounded = round2(score);
  return { score: rounded, band: band(rounded), reasons };
}

/** Final verdict: coverage plus cross-source corroboration of the key claims. */
export function scoreResearchConfidence(input: {
  sources: ReadonlyArray<{ url: string }>;
  corroboration?: ResearchCorroboration | null;
  /** Why the cross-check did not run or failed — shown in the verdict. */
  uncheckedReason?: string;
}): ResearchConfidence {
  const coverage = scoreResearchCoverage(input);
  const evidence = input.corroboration;
  if (!evidence || evidence.claims === 0) {
    const score = round2(Math.min(UNCHECKED_CEILING, coverage.score));
    return {
      score,
      band: band(score),
      reasons: [
        ...coverage.reasons,
        input.uncheckedReason
          ? `claims not cross-checked (${input.uncheckedReason})`
          : "claims not cross-checked"
      ]
    };
  }
  const corroborationShare = evidence.corroborated / evidence.claims;
  const conflictPenalty = Math.min(0.2, 0.07 * evidence.conflicts);
  const score = round2(0.55 * coverage.score + 0.45 * corroborationShare - conflictPenalty);
  return {
    score,
    band: band(score),
    reasons: [
      ...coverage.reasons,
      `${evidence.corroborated}/${evidence.claims} key claims confirmed by 2+ sites`,
      ...(evidence.conflicts > 0
        ? [`${evidence.conflicts} conflict${evidence.conflicts === 1 ? "" : "s"} between sources`]
        : [])
    ]
  };
}
