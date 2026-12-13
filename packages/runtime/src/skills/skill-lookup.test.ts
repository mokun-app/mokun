import { describe, expect, it } from "vitest";

import {
  describeUnresolvedSkillKey,
  findSkillByKey,
  resolveSkillKey,
  type SkillLookupEntry
} from "./skill-lookup.js";

const alphaReview: SkillLookupEntry = { id: "alpha:review", name: "review", legacyIds: ["review"] };
const betaReview: SkillLookupEntry = { id: "beta:review", name: "review", legacyIds: ["review"] };
const tools = { matchName: true, loose: true } as const;

describe("resolveSkillKey", () => {
  it("resolves a namespaced plugin id exactly", () => {
    expect(findSkillByKey([alphaReview, betaReview], "beta:review", tools)).toBe(betaReview);
  });

  it("treats a bare name two plugins ship as ambiguous, listing both", () => {
    const result = resolveSkillKey([alphaReview, betaReview], "review", tools);
    expect(result.match).toBeUndefined();
    expect(result.candidates.map((c) => c.id)).toEqual(["alpha:review", "beta:review"]);
    // Typed slash commands (no name/loose matching) are just as ambiguous.
    expect(findSkillByKey([alphaReview, betaReview], "review")).toBeUndefined();
  });

  it("lets an exact standalone id beat plugin aliases of the same name", () => {
    const standalone = { id: "review", name: "Review" };
    expect(findSkillByKey([alphaReview, standalone, betaReview], "review", tools)).toBe(standalone);
  });

  it("lets prefer skip an unusable exact id for the one usable plugin skill", () => {
    const standalone = { id: "review", name: "Review" };
    const usable = (e: SkillLookupEntry) => e !== standalone;
    expect(findSkillByKey([standalone, alphaReview], "review", { ...tools, prefer: usable })).toBe(
      alphaReview
    );
    // Without a usable alternative the exact id still decides (caller explains why).
    expect(findSkillByKey([standalone], "review", { ...tools, prefer: usable })).toBe(standalone);
  });

  it("keeps several preferred later-tier hits ambiguous", () => {
    const standalone = { id: "review", name: "Review" };
    const result = resolveSkillKey([standalone, alphaReview, betaReview], "review", {
      ...tools,
      prefer: (e) => e !== standalone
    });
    expect(result.match).toBeUndefined();
    expect(result.candidates.map((c) => c.id)).toEqual(["alpha:review", "beta:review"]);
  });

  it("resolves a bare plugin name one plugin ships", () => {
    expect(findSkillByKey([alphaReview, { id: "x", name: "x" }], "review", tools)).toBe(
      alphaReview
    );
  });

  it("is ambiguous on the loose tier too", () => {
    const a = { id: "a:last-30-days", name: "Recent A" };
    const b = { id: "b:last_30_days", name: "Recent B" };
    expect(resolveSkillKey([a, b], "last 30 days", tools).candidates).toHaveLength(2);
    expect(findSkillByKey([a], "last 30 days", tools)).toBe(a);
  });

  it("narrows an ambiguous tier to preferred entries", () => {
    const prefer = (e: SkillLookupEntry) => e.id === "beta:review";
    expect(findSkillByKey([alphaReview, betaReview], "review", { ...tools, prefer })).toBe(
      betaReview
    );
    // No preferred hit: stays ambiguous over every candidate.
    const none = resolveSkillKey([alphaReview, betaReview], "review", {
      ...tools,
      prefer: () => false
    });
    expect(none.candidates).toHaveLength(2);
  });
});

describe("describeUnresolvedSkillKey", () => {
  it("names the tool and the candidate ids, sorted", () => {
    expect(describeUnresolvedSkillKey("review", [betaReview, alphaReview], "load_skill")).toBe(
      'Skill "review" is ambiguous — call load_skill again with one of these ids: alpha:review, beta:review.'
    );
    expect(describeUnresolvedSkillKey("nope", [], "load_skill")).toBe("Skill not found: nope");
  });
});
