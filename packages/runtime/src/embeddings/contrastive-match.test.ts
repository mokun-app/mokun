import { describe, expect, it } from "vitest";

import {
  CONTRASTIVE_MIN_QUERY_CHARS,
  cosineSimilarity,
  matchContrastiveIntent,
  matchContrastiveIntents,
  unitDot,
  unitVector,
  type ContrastiveEmbedFn
} from "./contrastive-match.js";

function fakeEmbed(text: string, kind?: string): number[] {
  const t = text.toLowerCase();
  const web = /internet|news|current|photos?|images?|fotos?/.test(t) ? 1 : 0;
  const chat = /think|explain|summarize|danke|unterschied|idea|reply/.test(t) ? 1 : 0;
  const until = /until done|jusqu|hasta que|fertig/.test(t) ? 1 : 0;
  const polish = /refine|enhance|polish|améliorer le design/.test(t) ? 1 : 0;
  // Kind is forwarded so tests can assert query vs document without a real model.
  const kindAxis = kind === "query" ? 0.01 : 0;
  return [web, chat, until, polish, kindAxis];
}

const embed: ContrastiveEmbedFn = async (texts, kind) => texts.map((text) => fakeEmbed(text, kind));
const failing: ContrastiveEmbedFn = async () => null;

const WEB = [{ label: "web" as const, text: "Find current information on the internet" }];
const ANTI = ["What do you think about this idea?", "Erklär mir kurz den Unterschied"];

describe("matchContrastiveIntent", () => {
  it("returns a label when the query beats anti-examples", async () => {
    const result = await matchContrastiveIntent({
      query: "hol mir mal ein paar schöne fotos von papageien bitte",
      labeled: WEB,
      antiExamples: ANTI,
      embed
    });
    expect(result.label).toBe("web");
    expect(result.score).toBeGreaterThan(result.antiScore);
  });

  it("returns null for plain conversation", async () => {
    const result = await matchContrastiveIntent({
      query: "erklär mir mal den unterschied zwischen den beiden",
      labeled: WEB,
      antiExamples: ANTI,
      embed
    });
    expect(result.label).toBeNull();
  });

  it("skips short acknowledgements without embedding", async () => {
    let called = false;
    const spy: ContrastiveEmbedFn = async (texts, kind) => {
      called = true;
      return texts.map((text) => fakeEmbed(text, kind));
    };
    const result = await matchContrastiveIntent({
      query: "danke!",
      labeled: WEB,
      antiExamples: ANTI,
      embed: spy,
      minQueryChars: CONTRASTIVE_MIN_QUERY_CHARS
    });
    expect(result.label).toBeNull();
    expect(called).toBe(false);
  });

  it("measures the floor in Latin-character equivalents, so a short CJK request reaches it", async () => {
    const queries: string[] = [];
    const spy: ContrastiveEmbedFn = async (texts, kind) => {
      if (kind === "query") queries.push(...texts);
      return texts.map((text) => fakeEmbed(text, kind));
    };
    for (const query of ["这个函数是做什么的？", "谢谢"]) {
      await matchContrastiveIntent({ query, labeled: WEB, antiExamples: ANTI, embed: spy });
    }
    expect(queries).toEqual(["这个函数是做什么的？"]);
  });

  it("returns null when embeddings are unavailable", async () => {
    const result = await matchContrastiveIntent({
      query: "hol mir mal ein paar schöne fotos von papageien bitte",
      labeled: WEB,
      antiExamples: ANTI,
      embed: failing
    });
    expect(result.label).toBeNull();
  });

  it("forwards query vs document kinds", async () => {
    const kinds: string[] = [];
    const spy: ContrastiveEmbedFn = async (texts, kind) => {
      kinds.push(kind ?? "missing");
      return texts.map((text) => fakeEmbed(text, kind));
    };
    await matchContrastiveIntent({
      query: "hol mir mal ein paar schöne fotos von papageien bitte",
      labeled: WEB,
      antiExamples: ANTI,
      embed: spy
    });
    expect(kinds).toContain("document");
    expect(kinds).toContain("query");
  });

  it("evicts a failed prototype cache entry and retries", async () => {
    let failFirst = true;
    const flaky: ContrastiveEmbedFn = async (texts, kind) => {
      if (kind === "document" && failFirst) {
        failFirst = false;
        return null;
      }
      return texts.map((text) => fakeEmbed(text, kind));
    };
    const query = "hol mir mal ein paar schöne fotos von papageien bitte";
    expect(
      (await matchContrastiveIntent({ query, labeled: WEB, antiExamples: ANTI, embed: flaky }))
        .label
    ).toBeNull();
    expect(
      (await matchContrastiveIntent({ query, labeled: WEB, antiExamples: ANTI, embed: flaky }))
        .label
    ).toBe("web");
  });

  it("does not promote polish-shaped text over until-done anti-examples", async () => {
    const result = await matchContrastiveIntent({
      query: "please refine and enhance the design of this page",
      labeled: [{ label: "until_done" as const, text: "just continue until done" }],
      antiExamples: ["refine and enhance the design", "polish the layout"],
      embed
    });
    expect(result.label).toBeNull();
  });

  it("returns multiple distinct labels only when each clears the contrastive thresholds", async () => {
    const multiEmbed: ContrastiveEmbedFn = async (texts) =>
      texts.map((text) => {
        const lower = text.toLowerCase();
        return [
          /internet|research|current/.test(lower) ? 1 : 0,
          /slides|presentation/.test(lower) ? 1 : 0,
          /think|explain/.test(lower) ? 1 : 0
        ];
      });
    const result = await matchContrastiveIntents(
      {
        query: "research current information on the internet and make a slide presentation",
        labeled: [
          { label: "web" as const, text: "research current information on the internet" },
          { label: "presentations" as const, text: "make a slide presentation" },
          { label: "files" as const, text: "open the project file" }
        ],
        antiExamples: ["explain what you think"],
        embed: multiEmbed
      },
      2
    );
    expect(result.matches.map(({ label }) => label)).toEqual(["web", "presentations"]);
  });
});

describe("query vector cache", () => {
  const request = "hol mir mal ein paar schöne fotos von papageien bitte";

  function countingEmbed(failFirstQuery = false) {
    const queries: string[] = [];
    const fn: ContrastiveEmbedFn = async (texts, kind) => {
      if (kind === "query") {
        queries.push(...texts);
        if (failFirstQuery && queries.length === 1) return null;
      }
      return texts.map((text) => fakeEmbed(text, kind));
    };
    return { fn, queries };
  }

  it("embeds one text once for every view and for concurrent callers", async () => {
    const { fn, queries } = countingEmbed();
    const view = (labeled: typeof WEB) =>
      matchContrastiveIntent({ query: request, labeled, antiExamples: ANTI, embed: fn });
    const [first, second] = await Promise.all([view(WEB), view(WEB)]);
    const third = await matchContrastiveIntent({
      query: `  ${request}\n`,
      labeled: [{ label: "web" as const, text: "Find news on the internet" }],
      antiExamples: ANTI,
      embed: fn
    });
    expect(queries).toHaveLength(1);
    expect(second).toEqual(first);
    expect(third.label).toBe("web");
  });

  it("does not remember a failed query embedding", async () => {
    const { fn, queries } = countingEmbed(true);
    const options = { query: request, labeled: WEB, antiExamples: ANTI, embed: fn };
    expect((await matchContrastiveIntent(options)).label).toBeNull();
    expect((await matchContrastiveIntent(options)).label).toBe("web");
    expect(queries).toHaveLength(2);
  });

  it("keeps vectors apart per embed function and bounds how many texts it holds", async () => {
    const one = countingEmbed();
    const two = countingEmbed();
    for (const fn of [one.fn, two.fn]) {
      await matchContrastiveIntent({ query: request, labeled: WEB, antiExamples: ANTI, embed: fn });
    }
    expect(one.queries).toHaveLength(1);
    expect(two.queries).toHaveLength(1);

    for (let i = 0; i < 40; i++) {
      await matchContrastiveIntent({
        query: `${request} ${i}`,
        labeled: WEB,
        antiExamples: ANTI,
        embed: one.fn
      });
    }
    await matchContrastiveIntent({
      query: request,
      labeled: WEB,
      antiExamples: ANTI,
      embed: one.fn
    });
    expect(one.queries).toHaveLength(42);
  });
});

describe("prototype vector cache", () => {
  const request = "hol mir mal ein paar schöne fotos von papageien bitte";

  function documentEmbed() {
    const calls: string[][] = [];
    const fn: ContrastiveEmbedFn = async (texts, kind) => {
      if (kind === "document") calls.push([...texts]);
      return texts.map((text) => fakeEmbed(text, kind));
    };
    return { fn, calls };
  }

  it("embeds a text shared by several views once, and only the texts no view asked for", async () => {
    const { fn, calls } = documentEmbed();
    const other = [{ label: "web" as const, text: "Search the news" }];
    await matchContrastiveIntent({ query: request, labeled: WEB, antiExamples: ANTI, embed: fn });
    await matchContrastiveIntent({ query: request, labeled: other, antiExamples: ANTI, embed: fn });
    expect(calls).toEqual([[WEB[0]!.text, ...ANTI], ["Search the news"]]);
  });

  it("shares the embeds of views that run at the same time", async () => {
    const { fn, calls } = documentEmbed();
    const other = [{ label: "web" as const, text: "Search the news" }];
    await Promise.all([
      matchContrastiveIntent({ query: request, labeled: WEB, antiExamples: ANTI, embed: fn }),
      matchContrastiveIntent({ query: request, labeled: other, antiExamples: ANTI, embed: fn })
    ]);
    expect(calls.flat().sort()).toEqual([WEB[0]!.text, ...ANTI, "Search the news"].sort());
  });

  it("scores like a call that embeds the whole array at once", async () => {
    const two = [
      { label: "web" as const, text: "Find current information on the internet" },
      { label: "chat" as const, text: "Explain the idea and reply" }
    ];
    const warm = documentEmbed();
    await matchContrastiveIntent({
      query: request,
      labeled: WEB,
      antiExamples: ANTI,
      embed: warm.fn
    });
    const viaCache = await matchContrastiveIntents(
      { query: request, labeled: two, antiExamples: ANTI, embed: warm.fn },
      2
    );
    const cold = await matchContrastiveIntents(
      { query: request, labeled: two, antiExamples: ANTI, embed: documentEmbed().fn },
      2
    );
    expect(viaCache).toEqual(cold);
  });

  it("keeps the vectors that arrived when a sibling text fails", async () => {
    let failNext = true;
    const flaky: ContrastiveEmbedFn = async (texts, kind) => {
      if (kind === "document" && failNext) {
        failNext = false;
        return null;
      }
      return texts.map((text) => fakeEmbed(text, kind));
    };
    const options = { query: request, labeled: WEB, antiExamples: ANTI, embed: flaky };
    expect((await matchContrastiveIntent(options)).label).toBeNull();
    expect((await matchContrastiveIntent(options)).label).toBe("web");
  });
});

describe("unitVector / unitDot", () => {
  const pairs: Array<[number[], number[]]> = [
    [
      [3, 4, 0],
      [4, 3, 0]
    ],
    [
      [0.2, -1.5, 0.7, 2.2, 0.01],
      [1.1, 0.4, -0.3, 0.9, 5]
    ],
    [
      [1, 1, 1, 1, 1, 1, 1],
      [2, 2, 2, 2, 2, 2, 2]
    ],
    [
      [1, 0],
      [0, 7]
    ]
  ];

  it("agrees with cosineSimilarity on unnormalized vectors", () => {
    for (const [a, b] of pairs) {
      expect(unitDot(unitVector(a)!, unitVector(b)!)).toBeCloseTo(cosineSimilarity(a, b), 6);
    }
    expect(unitDot(unitVector([3, 4, 0])!, unitVector([4, 3, 0])!)).toBeCloseTo(0.96, 6);
  });

  it("scores equal-length 768-d vectors exactly like the per-module copies it replaced", () => {
    const truncating = (a: number[], b: number[]): number => {
      const len = Math.min(a.length, b.length);
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < len; i++) {
        dot += a[i]! * b[i]!;
        normA += a[i]! * a[i]!;
        normB += b[i]! * b[i]!;
      }
      return normA === 0 || normB === 0 ? 0 : dot / (Math.sqrt(normA) * Math.sqrt(normB));
    };
    let state = 12345;
    const next = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const vector = () => Array.from({ length: 768 }, () => next() + next() + next() - 1.5);
    for (let i = 0; i < 20; i++) {
      const a = vector();
      const b = vector();
      expect(cosineSimilarity(a, b)).toBe(truncating(a, b));
    }
  });

  it("is 0 for empty, zero-norm and differently sized vectors", () => {
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
    expect(cosineSimilarity([1, 2, 3], [1, 2])).toBe(0);
  });

  it("returns unit length vectors", () => {
    const unit = unitVector([3, 4])!;
    expect(Math.hypot(...unit)).toBeCloseTo(1, 6);
  });

  it("has no direction for empty, zero or non-finite vectors", () => {
    expect(unitVector([])).toBeNull();
    expect(unitVector([0, 0, 0])).toBeNull();
    expect(unitVector([1, Number.NaN])).toBeNull();
    expect(unitVector([1, Number.POSITIVE_INFINITY])).toBeNull();
  });

  it("treats vectors of different lengths as unrelated", () => {
    expect(unitDot(unitVector([1, 0])!, unitVector([1, 0, 0])!)).toBe(0);
  });
});
