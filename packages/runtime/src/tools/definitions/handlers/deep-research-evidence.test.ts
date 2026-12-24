import { describe, expect, it, vi } from "vitest";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { runWithToolContextBudget } from "../../../utils/tool-call-context.js";

import {
  EVIDENCE_REPLY_SCHEMA,
  buildEvidenceMap,
  evidenceCorroboration,
  markUnseenClaims,
  parseEvidenceMap,
  renderEvidenceMap,
  withoutUnusableSources
} from "./deep-research-evidence.js";

const LABELS = new Set(["S1", "S2", "S3"]);

describe("deep-research-evidence", () => {
  it("parses the map leniently and drops unknown labels", () => {
    const map = parseEvidenceMap(
      'Here you go: {"claims":[{"claim":"A is 5","sources":["S1","[S2]","S7"]},{"claim":"orphan","sources":["S9"]}],"conflicts":[{"issue":"B: 1 vs 2","sources":["s3"]}],"gaps":["C"]}',
      LABELS
    );
    expect(map).toEqual({
      claims: [{ claim: "A is 5", sources: ["S1", "S2"] }],
      conflicts: [{ issue: "B: 1 vs 2", sources: ["S3"] }],
      gaps: ["C"],
      unusable: []
    });
    expect(parseEvidenceMap("no json at all", LABELS)).toBeNull();
  });

  it("reads the unusable sources the cross-check names", () => {
    const map = parseEvidenceMap(
      '{"unusable":["S2","S9"],"claims":[{"claim":"A is 5","sources":["S1","S3"]}],"conflicts":[],"gaps":[]}',
      LABELS
    );
    expect(map?.unusable).toEqual(["S2"]);
  });

  it("never confirms a claim that uses a topic word no page contains, and says which", () => {
    const map = markUnseenClaims(
      {
        claims: [
          { claim: "Zarvo runs the winter ferry", sources: ["S1", "S2"] },
          { claim: "The ferry runs hourly", sources: ["S1", "S2"] }
        ],
        conflicts: [],
        gaps: [],
        unusable: []
      },
      ["Zarvo"]
    );
    const sites = new Map([
      ["S1", "a.test"],
      ["S2", "b.test"]
    ]);
    expect(evidenceCorroboration(map, sites)).toEqual({ claims: 2, corroborated: 1, conflicts: 0 });
    const rendered = renderEvidenceMap(map!, sites);
    expect(rendered).toContain(
      "- Zarvo runs the winter ferry [S1][S2] (no page read contains “Zarvo”)"
    );
    expect(rendered).toContain("- The ferry runs hourly [S1][S2] ✓ confirmed");
  });

  it("treats a source a gap names as unusable", () => {
    const map = parseEvidenceMap(
      '{"unusable":[],"claims":[{"claim":"A is 5","sources":["S1"]}],"conflicts":[],"gaps":["Details on Zarvo: S3 is about a namesake podcast guest"]}',
      LABELS
    );
    expect(map?.unusable).toEqual(["S3"]);
  });

  it("drops unusable sources and renumbers the labels the map cites", () => {
    const sources = ["page one", "error page", "page three", "namesake page"];
    const {
      sources: kept,
      map,
      dropped
    } = withoutUnusableSources(sources, {
      claims: [{ claim: "A is 5", sources: ["S1", "S3"] }],
      conflicts: [{ issue: "B: 1 vs 2", sources: ["S3"] }],
      gaps: ["C"],
      unusable: ["S2", "S4"]
    });
    expect(kept).toEqual(["page one", "page three"]);
    expect(dropped).toBe(2);
    expect(map?.claims).toEqual([{ claim: "A is 5", sources: ["S1", "S2"] }]);
    expect(map?.conflicts).toEqual([{ issue: "B: 1 vs 2", sources: ["S2"] }]);
  });

  it("keeps a source the map still cites and never empties the list", () => {
    const cited = withoutUnusableSources(["a", "b"], {
      claims: [{ claim: "x", sources: ["S2"] }],
      conflicts: [],
      gaps: [],
      unusable: ["S2"]
    });
    expect(cited.sources).toEqual(["a", "b"]);
    expect(cited.dropped).toBe(0);
    const all = withoutUnusableSources(["a"], {
      claims: [],
      conflicts: [{ issue: "y", sources: [] }],
      gaps: [],
      unusable: ["S1"]
    });
    expect(all.sources).toEqual(["a"]);
  });

  it("counts a claim as confirmed only across distinct sites", () => {
    const map = {
      claims: [
        { claim: "x", sources: ["S1", "S2"] },
        { claim: "y", sources: ["S1", "S3"] }
      ],
      conflicts: [],
      gaps: [],
      unusable: []
    };
    const sites = new Map([
      ["S1", "a.test"],
      ["S2", "a.test"],
      ["S3", "b.test"]
    ]);
    expect(evidenceCorroboration(map, sites)).toEqual({ claims: 2, corroborated: 1, conflicts: 0 });
    const rendered = renderEvidenceMap(map, sites);
    expect(rendered).toContain("- x [S1][S2] (single source)");
    expect(rendered).toContain("- y [S1][S3] ✓ confirmed");
    expect(evidenceCorroboration(null, sites)).toBeNull();
  });

  it("asks once with a larger reply budget and reports why a map is missing", async () => {
    const input = {
      topic: "t",
      focus: "",
      today: "2026-10-04",
      findings: "### S1 · a\nfact",
      labels: ["S1"]
    };
    const calls: Array<{ replyTokens?: number }> = [];
    const exhausted = await buildEvidenceMap(async (_system, user, options) => {
      calls.push(options ?? {});
      expect(user).toContain("Today: 2026-10-04");
      options?.onDiagnostics?.({
        outcome: "reasoning_exhausted",
        replyChars: 0,
        reasoningChars: 9_000
      });
      return null;
    }, input);
    expect(exhausted).toEqual({
      map: null,
      failure: "the model spent its reply budget on reasoning"
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.replyTokens).toBeGreaterThan(1_200);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unusable = await buildEvidenceMap(async () => "I cannot do that.", input);
    expect(unusable.failure).toBe("the reply was not a usable claims list");
    warn.mockRestore();
  });

  it("sizes the planner's input cap from the live window", async () => {
    const input = { topic: "t", focus: "", today: "2026-10-04", findings: "f", labels: ["S1"] };
    const capAt = async (tokens: number | undefined): Promise<number | undefined> => {
      let cap: number | undefined;
      const ask = () =>
        buildEvidenceMap(async (_system, _user, options) => {
          cap = options?.maxInputChars;
          return null;
        }, input);
      await (tokens === undefined ? ask() : runWithToolContextBudget(tokens, ask));
      return cap;
    };
    expect(await capAt(undefined)).toBe(16_000);
    expect(await capAt(DEFAULT_MAX_CONTEXT_TOKENS)).toBe(16_000);
    expect(await capAt(DEFAULT_MAX_CONTEXT_TOKENS * 2)).toBe(32_000);
    expect(await capAt(DEFAULT_MAX_CONTEXT_TOKENS / 2)).toBe(8_000);
  });
  it("asks for the map under its own schema, whose shape the parser accepts", async () => {
    let schema: { name: string; schema: Record<string, unknown> } | undefined;
    const reply = JSON.stringify({
      unusable: [],
      claims: [{ claim: "Air from 1,199 EUR", sources: ["S1", "S2"] }],
      conflicts: [{ issue: "battery 18 h vs 15 h", sources: ["S1", "S2"] }],
      gaps: []
    });
    const result = await buildEvidenceMap(
      async (_system, _user, options) => {
        schema = options?.replySchema;
        return reply;
      },
      { topic: "t", focus: "", today: "2026-11-20", findings: "f", labels: ["S1", "S2"] }
    );
    expect(schema).toBe(EVIDENCE_REPLY_SCHEMA);
    expect(Object.keys(EVIDENCE_REPLY_SCHEMA.schema.properties)).toEqual([
      "unusable",
      "claims",
      "conflicts",
      "gaps"
    ]);
    expect(result.map?.claims).toEqual([{ claim: "Air from 1,199 EUR", sources: ["S1", "S2"] }]);
    expect(result.map?.conflicts).toHaveLength(1);
  });
});
