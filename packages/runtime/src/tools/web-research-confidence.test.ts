import { describe, expect, it } from "vitest";

import { scoreResearchConfidence, scoreResearchCoverage } from "./web-research-confidence.js";

const urls = (...list: string[]) => list.map((url) => ({ url }));

describe("scoreResearchCoverage", () => {
  it("scores a thin run as low", () => {
    const coverage = scoreResearchCoverage({ sources: urls("https://blog.example.com/post") });
    expect(coverage.band).toBe("low");
    expect(coverage.score).toBeLessThan(0.4);
  });

  it("does not treat many pages of one site as broad coverage", () => {
    const oneSite = scoreResearchCoverage({
      sources: Array.from({ length: 8 }, (_, index) => ({
        url: `https://forum.example.com/thread/${index}`
      }))
    });
    const spread = scoreResearchCoverage({
      sources: Array.from({ length: 8 }, (_, index) => ({ url: `https://site${index}.example/a` }))
    });
    expect(oneSite.score).toBeLessThan(spread.score);
    expect(oneSite.reasons).toContain("1 distinct site");
  });

  it("counts user-generated pages at half weight and names them", () => {
    const forums = scoreResearchCoverage({
      sources: Array.from({ length: 8 }, (_, index) => ({
        url: index % 2 ? `https://www.reddit.com/r/a/${index}` : `https://site${index}.example/a`
      }))
    });
    const articles = scoreResearchCoverage({
      sources: Array.from({ length: 8 }, (_, index) => ({ url: `https://site${index}.example/a` }))
    });
    expect(forums.score).toBeLessThan(articles.score);
    expect(forums.reasons).toContain("4 user-generated");
  });

  it("says why claims were not cross-checked", () => {
    const verdict = scoreResearchConfidence({
      sources: urls("https://a.example/1"),
      uncheckedReason: "the model spent its reply budget on reasoning"
    });
    expect(verdict.reasons).toContain(
      "claims not cross-checked (the model spent its reply budget on reasoning)"
    );
  });
});

describe("scoreResearchConfidence", () => {
  const broad = urls(
    "https://www.nih.gov/a",
    "https://arxiv.org/abs/1",
    "https://example.edu/paper",
    "https://news.example/a",
    "https://blog.example/b",
    "https://vendor.example/c",
    "https://review.example/d",
    "https://wiki.example/e"
  );

  it("stays below high without a cross-check of the claims", () => {
    const score = scoreResearchConfidence({ sources: broad });
    expect(score.band).not.toBe("high");
    expect(score.reasons).toContain("claims not cross-checked");
  });

  it("rates corroborated claims high and conflicts lower", () => {
    const confirmed = scoreResearchConfidence({
      sources: broad,
      corroboration: { claims: 6, corroborated: 6, conflicts: 0 }
    });
    const disputed = scoreResearchConfidence({
      sources: broad,
      corroboration: { claims: 6, corroborated: 2, conflicts: 2 }
    });
    expect(confirmed.band).toBe("high");
    expect(confirmed.reasons.some((reason) => /official/i.test(reason))).toBe(true);
    expect(disputed.score).toBeLessThan(confirmed.score);
    expect(disputed.reasons).toContain("2 conflicts between sources");
  });
});
