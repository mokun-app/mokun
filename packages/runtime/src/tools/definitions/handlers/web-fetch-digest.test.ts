import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { latinEquivalentLength } from "../../../utils/text-segmentation.js";
import { runWithToolContextBudget } from "../../../utils/tool-call-context.js";
import { processWebFetchPage } from "./web-fetch-digest.js";

const GOAL = "panel output per site";

/** Paragraphs of invented survey prose, cut to exactly `chars` ASCII characters. */
function surveyPage(chars: number): string {
  const paragraphs = Array.from(
    { length: Math.ceil(chars / 70) },
    (_, i) => `Site ${i}: the survey measured panel output and recorded it for review.`
  );
  return paragraphs.join("\n\n").slice(0, chars);
}

async function readPage(
  content: string,
  budget: number | undefined,
  digester = true,
  passageEmbedder?: { embed: () => Promise<number[][]> }
): Promise<{ excerpt: string; relevance: string; digestInputs: string[] }> {
  const root = await makeTempDir("mokun-web-fetch-digest-");
  const digestInputs: string[] = [];
  const deps = {
    workspaceRoot: root,
    webSearch: { search: async () => "[]", fetchUrl: async () => ({}) },
    ...(passageEmbedder ? { passageEmbedder } : {}),
    ...(digester
      ? {
          summarizeWebContent: async (input: string) => {
            digestInputs.push(input);
            return "- output: 40 kWh";
          }
        }
      : {})
  };
  const run = () =>
    processWebFetchPage(content, "https://example.test/survey", GOAL, deps as never);
  const result = await (budget === undefined ? run() : runWithToolContextBudget(budget, run));
  return { ...result, digestInputs };
}

describe("processWebFetchPage budgets", () => {
  it("keeps the default-window behavior for Latin text", async () => {
    const fits = await readPage(surveyPage(6_000), DEFAULT_MAX_CONTEXT_TOKENS);
    expect(fits.relevance).toBe("raw");
    expect(fits.digestInputs).toEqual([]);

    const longer = await readPage(surveyPage(40_000), DEFAULT_MAX_CONTEXT_TOKENS);
    expect(longer.relevance).toBe("digest");
    expect(longer.digestInputs).toHaveLength(1);
    expect(latinEquivalentLength(longer.digestInputs[0]!)).toBeLessThanOrEqual(14_000);
    expect(latinEquivalentLength(longer.digestInputs[0]!)).toBeGreaterThan(13_000);

    const justOver = await readPage(surveyPage(6_001), undefined);
    expect(justOver.relevance).toBe("digest");
  });

  it("returns a bigger page raw and gives the digest more input in a doubled window", async () => {
    const budget = DEFAULT_MAX_CONTEXT_TOKENS * 2;
    const fits = await readPage(surveyPage(11_000), budget);
    expect(fits.relevance).toBe("raw");
    expect(fits.excerpt).toBe(surveyPage(11_000));

    const long = await readPage(surveyPage(60_000), budget);
    expect(latinEquivalentLength(long.digestInputs[0]!)).toBeLessThanOrEqual(28_000);
    expect(latinEquivalentLength(long.digestInputs[0]!)).toBeGreaterThan(26_000);

    const noDigester = await readPage(surveyPage(60_000), budget, false);
    expect(latinEquivalentLength(noDigester.excerpt)).toBeGreaterThan(11_000);
    expect(latinEquivalentLength(noDigester.excerpt)).toBeLessThan(13_000);
  });

  it("digests sooner and reads less in a halved window", async () => {
    const budget = DEFAULT_MAX_CONTEXT_TOKENS / 2;
    const page = await readPage(surveyPage(4_000), budget);
    expect(page.relevance).toBe("digest");

    const long = await readPage(surveyPage(60_000), budget);
    expect(latinEquivalentLength(long.digestInputs[0]!)).toBeLessThanOrEqual(7_000);

    const noDigester = await readPage(surveyPage(60_000), budget, false);
    expect(latinEquivalentLength(noDigester.excerpt)).toBeLessThan(3_300);
  });

  it("decides on token cost, not raw characters", async () => {
    // 2,500 Japanese characters cost ~7,500 Latin-character equivalents.
    const japanese = "太陽光パネルの発電量を各地点で測定した".repeat(140).slice(0, 2_500);
    expect(japanese).toHaveLength(2_500);
    const read = await readPage(japanese, DEFAULT_MAX_CONTEXT_TOKENS);
    expect(read.relevance).toBe("digest");
  });

  it("caps a large window's page read once the embedding ranked its passages", async () => {
    const budget = DEFAULT_MAX_CONTEXT_TOKENS * 4;
    const embedder = {
      embed: async (texts: string[] = []) => texts.map((_, at) => [1, at % 7])
    };
    const lexical = await readPage(surveyPage(60_000), budget, false);
    expect(latinEquivalentLength(lexical.excerpt)).toBeGreaterThan(13_000);
    expect(latinEquivalentLength(lexical.excerpt)).toBeLessThan(14_300);

    const fused = await readPage(surveyPage(60_000), budget, false, embedder as never);
    expect(latinEquivalentLength(fused.excerpt)).toBeLessThan(8_300);
    expect(latinEquivalentLength(fused.excerpt)).toBeGreaterThan(7_000);
  });

  it("reads at the capped lexical budget when the embedder is unavailable", async () => {
    const failing = {
      embed: async () => {
        throw new Error("model not loaded");
      }
    };
    const read = await readPage(
      surveyPage(60_000),
      DEFAULT_MAX_CONTEXT_TOKENS * 4,
      false,
      failing as never
    );
    expect(latinEquivalentLength(read.excerpt)).toBeGreaterThan(13_000);
    expect(latinEquivalentLength(read.excerpt)).toBeLessThan(14_300);
  });

  it("returns the fused excerpt without a digest call when the embedding ranked the page", async () => {
    const embedder = {
      embed: async (texts: string[] = []) => texts.map((_, at) => [1, at % 7])
    };
    const pages = await Promise.all(
      [30_000, 40_000, 50_000, 60_000].map((chars) =>
        readPage(surveyPage(chars), DEFAULT_MAX_CONTEXT_TOKENS, true, embedder as never)
      )
    );
    for (const page of pages) {
      expect(page.digestInputs).toEqual([]);
      expect(page.relevance).toBe("raw");
      expect(page.excerpt).toContain("passages chosen for the goal");
    }
  });
});

describe("processWebFetchPage research archive", () => {
  it("says so when the notes could not be written instead of pointing at an archive", async () => {
    const root = await makeTempDir("mokun-web-fetch-digest-");
    const deps = {
      workspaceRoot: root,
      researchNotesPath: "notes.txt",
      webSearch: { search: async () => "[]", fetchUrl: async () => ({}) }
    };
    const result = await runWithToolContextBudget(DEFAULT_MAX_CONTEXT_TOKENS, () =>
      processWebFetchPage(surveyPage(40_000), "https://example.test/survey", GOAL, deps as never)
    );
    expect(result.excerpt).toContain("no full-page archive exists");
  });
});
