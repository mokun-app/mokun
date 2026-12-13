import { describe, expect, it } from "vitest";

import {
  buildGapAnalysisBrief,
  freshQueries,
  gapDoneAllowed,
  gapReframe,
  researchEarlyExitEligible,
  heuristicFollowUpQueries,
  parseResearchRoundTargets,
  researchQualityFloorPending,
  resolveFollowUpRoundDecision,
  STALE_ROUND_LIMIT,
  recordQueryYields,
  userTermQueries
} from "./deep-research-round-control.js";

const BASE = {
  topic: "topic",
  focus: "",
  round: 1,
  priorQueries: [] as string[],
  roundAddedSources: 2,
  staleRounds: 0,
  year: 2026
};

describe("deep-research-round-control", () => {
  it("parses explicit both floors from tool args", () => {
    expect(
      parseResearchRoundTargets({
        min_sources: 30,
        min_confidence: 0.9,
        stop_when: "both"
      })
    ).toEqual({ minSources: 30, minConfidence: 0.9, stopWhen: "both" });
  });

  it("rejects gap done while quality floors are pending", () => {
    const targets = parseResearchRoundTargets({
      min_sources: 30,
      min_confidence: 0.9,
      stop_when: "both"
    });
    expect(gapDoneAllowed(targets, 4, 0.45)).toBe(false);
    expect(researchQualityFloorPending(targets, 4, 0.45)).toBe(true);
    expect(gapDoneAllowed(targets, 30, 0.92)).toBe(true);
  });

  it("falls back to heuristic queries when planner says done too early", () => {
    const targets = parseResearchRoundTargets({ min_sources: 20, stop_when: "sources" });
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { done: true },
      targets,
      sourceCount: 4,
      confidenceScore: 0.45,
      topic: "Solar panel recycling",
      focus: "costs",
      priorQueries: ["Solar panel recycling overview"],
      roundAddedSources: 4
    });
    expect(decision.kind).toBe("queries");
    if (decision.kind === "queries") {
      expect(decision.reason).toBe("floor_retry");
      expect(decision.queries.length).toBeGreaterThan(0);
    }
  });

  it("stops on planner done when floors are satisfied", () => {
    const targets = parseResearchRoundTargets({ min_sources: 8, stop_when: "sources" });
    expect(
      resolveFollowUpRoundDecision({
        ...BASE,
        gapParsed: { done: true },
        targets,
        sourceCount: 10,
        confidenceScore: 0.5,
        round: 3
      }).kind
    ).toBe("stop");
  });

  it("runs the queries a done reply carries instead of dropping them", () => {
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { done: true, queries: ["harbour ferry timetable winter"] },
      targets: parseResearchRoundTargets({}),
      sourceCount: 9,
      confidenceScore: 0.5,
      round: 2
    });
    expect(decision).toEqual({
      kind: "queries",
      queries: ["harbour ferry timetable winter"],
      reason: "planner"
    });
  });

  it("does not stop on done while the planner names uncovered aspects", () => {
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: {
        uncovered: ["harbour ferry ticket prices", "harbour ferry accessibility"],
        done: true,
        queries: []
      },
      targets: parseResearchRoundTargets({}),
      sourceCount: 9,
      confidenceScore: 0.5,
      round: 2
    });
    expect(decision).toEqual({
      kind: "queries",
      queries: ["harbour ferry ticket prices", "harbour ferry accessibility"],
      reason: "planner"
    });
  });

  it("stops on done once nothing is uncovered", () => {
    expect(
      resolveFollowUpRoundDecision({
        ...BASE,
        gapParsed: { uncovered: [], done: true, queries: [] },
        targets: parseResearchRoundTargets({}),
        sourceCount: 9,
        confidenceScore: 0.5,
        round: 2
      }).kind
    ).toBe("stop");
  });

  it("tells the gap planner which topic words no page or search result contains", () => {
    const brief = buildGapAnalysisBrief({
      topic: "Lindholm ferries Zarvo",
      focus: "",
      today: "2026-11-22",
      priorQueries: [],
      coverage: "Sources so far: ...",
      targets: parseResearchRoundTargets({}),
      confidence: { score: 0.4, band: "medium", reasons: [] },
      sourceCount: 3,
      unseenTerms: ["Zarvo"]
    });
    expect(brief).toContain("Searched for, but no search result or page contains so far: Zarvo.");
    expect(brief.indexOf("Zarvo.")).toBeLessThan(brief.indexOf("Sources so far"));
  });

  it("drops planner queries that already ran and falls back when none are new", () => {
    const targets = parseResearchRoundTargets({});
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { queries: ['"Topic" history', "new angle"] },
      targets,
      sourceCount: 3,
      confidenceScore: 0.3,
      priorQueries: ["topic history"]
    });
    expect(decision).toEqual({ kind: "queries", queries: ["new angle"], reason: "planner" });

    const repeated = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { queries: ["Topic History"] },
      targets,
      sourceCount: 3,
      confidenceScore: 0.3,
      priorQueries: ["topic history"],
      roundAddedSources: 0,
      staleRounds: 1
    });
    expect(repeated.kind).toBe("stop");
  });

  it("stops after stale rounds even when the planner offers new queries", () => {
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { queries: ["something new"] },
      targets: parseResearchRoundTargets({}),
      sourceCount: 5,
      confidenceScore: 0.4,
      roundAddedSources: 0,
      staleRounds: STALE_ROUND_LIMIT
    });
    expect(decision.kind).toBe("stop");
  });

  it("keeps going on stale rounds while an explicit floor is unmet", () => {
    const decision = resolveFollowUpRoundDecision({
      ...BASE,
      gapParsed: { queries: ["something new"] },
      targets: parseResearchRoundTargets({ min_sources: 20, stop_when: "sources" }),
      sourceCount: 5,
      confidenceScore: 0.4,
      roundAddedSources: 0,
      staleRounds: STALE_ROUND_LIMIT
    });
    expect(decision.kind).toBe("queries");
  });

  it("puts floors, today, prior queries and entity in the gap brief, coverage last", () => {
    const brief = buildGapAnalysisBrief({
      topic: "Album",
      focus: "themes",
      entity: "Jane Doe",
      today: "2026-10-04",
      priorQueries: ["album reviews"],
      coverage: "Sources so far:\n- one",
      targets: parseResearchRoundTargets({
        min_sources: 30,
        min_confidence: 0.9,
        stop_when: "both"
      }),
      confidence: { score: 0.45, band: "medium", reasons: ["4 sources read"] },
      sourceCount: 4
    });
    expect(brief).toContain("30");
    expect(brief).toContain('do NOT answer {"done": true}');
    expect(brief).toContain("Today: 2026-10-04");
    expect(brief).toContain("- album reviews");
    expect(brief).toContain("Exact entity (keep verbatim in every query): Jane Doe");
    expect(brief.endsWith("Sources so far:\n- one")).toBe(true);
  });

  it("rotates topic-neutral heuristic follow-ups across rounds", () => {
    const q1 = heuristicFollowUpQueries("topic", "focus", 1, ["topic overview"], 2026);
    const q2 = heuristicFollowUpQueries("topic", "focus", 3, ["topic overview", ...q1], 2026);
    expect(q1[0]).not.toBe(q2[0]);
    const all = heuristicFollowUpQueries("topic", "", 1, [], 2026).concat(
      heuristicFollowUpQueries("topic", "", 5, [], 2026)
    );
    expect(all.some((query) => query.includes("2026"))).toBe(true);
    expect(all.every((query) => !/20(?:1|2[0-5])\d?\b/.test(query.replace("2026", "")))).toBe(true);
  });

  it("adds no words to the topic, so every language keeps its own query", () => {
    const topic = "量子コンピュータの実用化";
    const queries = [1, 3, 5].flatMap((round) =>
      heuristicFollowUpQueries(topic, "", round, [], 2026)
    );
    for (const query of queries) {
      const rest = query.replace(topic, "").replace(/\b(?:filetype|site):\S+|\b2026\b/g, "");
      expect(rest.trim(), query).toBe("");
    }
  });

  it("dedupes queries case-, quote- and whitespace-insensitively", () => {
    expect(freshQueries(['"Foo"  bar', "foo bar", "baz"], ["BAZ"])).toEqual(['"Foo"  bar']);
  });

  it("searches the user's own spelling of a term the paraphrase changed, and only that", () => {
    const request = "Wie fahren die Fähren nach Lindholmm, und was kostet Nordkai?";
    const plan = {
      user_terms: [
        { term: "Vesterby", query: "Vesterby Fähre" },
        { term: "Lindholmm", query: "Lindholmm Fähre Fahrplan" },
        { term: "Nordkai", query: "Fährgesellschaft Preise" },
        { term: "Fähren", query: "Fähren Lindholm" }
      ],
      queries: ["Lindholm Fähre Fahrplan 2026"]
    };
    // "Vesterby" is not the user's word; a query without the term gets it in front; two at most.
    expect(userTermQueries(plan, request)).toEqual([
      "Lindholmm Fähre Fahrplan",
      "Nordkai Fährgesellschaft Preise"
    ]);
    expect(userTermQueries(plan, "")).toEqual([]);
    expect(userTermQueries(["only", "queries"], request)).toEqual([]);
  });

  it("treats a reordered query as the one already run, but not one with another number", () => {
    const prior = ["Lindholm ferry history from the beginnings to 2025"];
    expect(
      freshQueries(
        [
          "Lindholm ferry history to 2025 from the beginnings",
          "Lindholm ferry history from the beginnings to 2026",
          "Lindholm M5 ferry",
          "Lindholm M4 ferry"
        ],
        prior
      )
    ).toEqual([
      "Lindholm ferry history from the beginnings to 2026",
      "Lindholm M5 ferry",
      "Lindholm M4 ferry"
    ]);
  });

  it("shows the gap planner what each query brought", () => {
    const yields = new Map<string, number>();
    recordQueryYields(
      yields,
      ["ferry timetable", "ferry prices"],
      [{ queryIndex: 1 }, { queryIndex: 1 }]
    );
    const brief = buildGapAnalysisBrief({
      topic: "Lindholm ferries",
      focus: "",
      today: "2026-11-22",
      priorQueries: ["ferry timetable", "ferry prices"],
      coverage: "Sources so far: ...",
      targets: parseResearchRoundTargets({}),
      confidence: { score: 0.4, band: "medium", reasons: [] },
      sourceCount: 2,
      queryYields: yields
    });
    expect(brief).toContain("- ferry timetable (0 new sources)");
    expect(brief).toContain("- ferry prices (2 new sources)");
  });

  it("treats min_* as floors and stops on them only with an explicit stop_when", () => {
    const floorOnly = parseResearchRoundTargets({ min_sources: 15 });
    expect(floorOnly.stopWhen).toBe("saturated");
    expect(researchEarlyExitEligible(floorOnly, 22, 0.6)).toBe(false);
    expect(researchQualityFloorPending(floorOnly, 10, 0.6)).toBe(true);
    expect(researchQualityFloorPending(floorOnly, 22, 0.6)).toBe(false);

    const explicit = parseResearchRoundTargets({ min_sources: 15, stop_when: "sources" });
    expect(researchEarlyExitEligible(explicit, 22, 0.6)).toBe(true);
    // A confidence floor still holds a "sources" stop open.
    const both = parseResearchRoundTargets({
      min_sources: 5,
      min_confidence: 0.8,
      stop_when: "sources"
    });
    expect(researchQualityFloorPending(both, 8, 0.5)).toBe(true);
  });

  it("reads a corrected framing from the gap reply", () => {
    expect(gapReframe({ queries: ["x"], reframe: "  Topic B  as defined " }, "Topic A")).toBe(
      "Topic B as defined"
    );
    expect(gapReframe({ reframe: "topic a" }, "Topic A")).toBeNull();
    expect(gapReframe({ queries: ["x"] }, "Topic A")).toBeNull();
    expect(gapReframe(null, "Topic A")).toBeNull();
  });
});
