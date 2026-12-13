import { createRequire } from "node:module";

import type GptTokenizer from "gpt-tokenizer";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  countTokens,
  countTokensBulk,
  countTokensMemo,
  exceedsTokenLimit,
  splitTextByTokenLimit,
  splitTextByTokenLimitBounded,
  splitTextByTokenLimitSteps,
  tokenMemoStats,
  trimToNaturalBoundary,
  truncateToTokenLimit
} from "./tokenizer.js";
import { graphemeCutIndex } from "./text-segmentation.js";

/** The instance tokenizer.ts loads (CommonJS, on first use), so spies see its calls. */
const gptTokenizer = (
  createRequire(import.meta.url)("gpt-tokenizer") as { default: typeof GptTokenizer }
).default;

describe("tokenizer utilities", () => {
  it("counts with the real tokenizer instead of chars/4", () => {
    const text =
      'Alexandra Quillsworth writes JSON: {"owner":"Alexandra Quillsworth","ok":true,"note":"boundary"}';
    expect(countTokens(text)).toBeGreaterThan(0);
    expect(countTokens(text)).not.toBe(Math.ceil(text.length / 4));
  });

  it("truncates at a natural boundary", () => {
    const text = [
      "Alexandra Quillsworth is the project owner.",
      "This sentence contains extra context that should not force a split inside the name."
    ].join(" ");

    const truncated = truncateToTokenLimit(text, 8);
    expect(truncated).toContain("Alexandra");
    expect(truncated).not.toMatch(/Alexand\s+ra/i);
  });

  it("splits long text without cutting through words when possible", () => {
    const text = Array.from(
      { length: 40 },
      () => "Alexandra Quillsworth keeps multi-word names intact in project knowledge."
    ).join(" ");

    const chunks = splitTextByTokenLimit(text, 24, 2, 10);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => !/Alexand\s+ra/i.test(chunk))).toBe(true);
    expect(chunks.every((chunk) => !/\S$/.test(chunk) || /[A-Za-z0-9.)\]]$/.test(chunk))).toBe(
      true
    );
  });

  it("ends a long paragraph with one last chunk, not a run of shrinking tail copies", () => {
    const text = Array.from(
      { length: 400 },
      (_, i) => `Position ${i} der Serverwartung kostet ${i * 10} Euro netto.`
    ).join(" ");
    const tokens = countTokens(text);
    const chunks = splitTextByTokenLimit(text, 450, 45);

    // Each window advances at least ~0.65 × 450 − 45 tokens, so the count stays near tokens / 400.
    expect(chunks.length).toBeLessThanOrEqual(Math.ceil(tokens / (0.65 * 450 - 45)) + 1);
    expect(chunks.at(-1)!.endsWith("Position 399 der Serverwartung kostet 3990 Euro netto.")).toBe(
      true
    );
    expect(chunks.filter((chunk) => countTokens(chunk) < 100).length).toBeLessThanOrEqual(1);
  });

  it("memoizes counts by content and stays bounded", () => {
    const text = `memo ${Math.random()} ${"alpha beta ".repeat(20)}`;
    expect(countTokensMemo(text)).toBe(countTokens(text));
    const entries = tokenMemoStats().entries;
    expect(countTokensMemo(`${text}`)).toBe(countTokens(text));
    expect(tokenMemoStats().entries).toBe(entries);
    // One oversized key is counted but never retained.
    const huge = "x ".repeat(2_100_000);
    expect(countTokensMemo(huge)).toBe(countTokens(huge));
    expect(tokenMemoStats().chars).toBeLessThanOrEqual(4_000_000);
  });
});

/** Every chunk is a substring of the input, in order, and only whitespace is missing between them. */
function expectCoversInput(input: string, chunks: string[]): void {
  let covered = 0;
  for (const chunk of chunks) {
    expect(chunk).not.toContain("\uFFFD");
    const at = input.indexOf(chunk, Math.max(0, covered - chunk.length));
    expect(at).toBeGreaterThanOrEqual(0);
    if (at > covered) expect(input.slice(covered, at).trim()).toBe("");
    covered = Math.max(covered, at + chunk.length);
  }
  expect(input.slice(covered).trim()).toBe("");
}

describe("token windows on grapheme boundaries", () => {
  const samples: Record<string, string> = {
    japanese: Array.from(
      { length: 60 },
      (_, i) => `第${i}節の報告書では、東京と大阪の売上高を比較し、来期の計画を検討する。`
    ).join(""),
    emoji: Array.from({ length: 80 }, (_, i) => `Team ${i} 👨‍👩‍👧‍👦 👍🏽 🏳️‍🌈 🇩🇪 ready 🎉 `).join(""),
    combining: Array.from(
      { length: 80 },
      (_, i) => `Café ${i} cre\u0301me bru\u0302le\u0301e nai\u0308ve a\u0300\u0301\u0302 `
    ).join(""),
    thai: Array.from(
      { length: 60 },
      (_, i) => `รายงานฉบับที่ ${i} สรุปยอดขายของบริษัทในกรุงเทพมหานครและเชียงใหม่ `
    ).join("")
  };

  it.each(Object.entries(samples))(
    "splits %s text without U+FFFD or broken clusters",
    (_, text) => {
      for (const [target, overlap] of [
        [24, 0],
        [31, 5],
        [26, 3]
      ] as const) {
        const chunks = splitTextByTokenLimit(text, target, overlap);
        expect(chunks.length).toBeGreaterThan(1);
        expectCoversInput(text, chunks);
        for (const chunk of chunks) {
          expect(countTokens(chunk)).toBeLessThanOrEqual(target + 2);
          // A chunk never opens on a combining mark, a ZWJ or a skin-tone modifier.
          expect(chunk).not.toMatch(/^(?:\p{M}|\u200d|[\u{1F3FB}-\u{1F3FF}]|\uFE0F)/u);
        }
      }
    }
  );

  it.each(Object.entries(samples))("truncates %s text on a grapheme boundary", (_, text) => {
    for (const limit of [5, 9, 17, 40]) {
      const cut = truncateToTokenLimit(text, limit);
      expect(cut).not.toContain("\uFFFD");
      expect(text.startsWith(cut)).toBe(true);
      expect(countTokens(cut)).toBeLessThanOrEqual(limit);
      expect(graphemeCutIndex(text, cut.length)).toBe(cut.length);
    }
  });

  it("cuts a window smaller than a family emoji on character boundaries", () => {
    const text = `${"👨‍👩‍👧‍👦".repeat(20)} end`;
    // Below the cluster size a window must cut inside it: whole characters, never U+FFFD.
    const chunks = splitTextByTokenLimit(text, 3);
    expect(chunks.length).toBeGreaterThan(1);
    expectCoversInput(text, chunks);
    expect(truncateToTokenLimit(text, 2)).not.toContain("\uFFFD");
  });

  it("returns plain text unchanged where nothing needs cutting", () => {
    expect(splitTextByTokenLimit("日本語のテキスト", 100)).toEqual(["日本語のテキスト"]);
    expect(truncateToTokenLimit("短い", 100)).toBe("短い");
  });
});

describe("trimToNaturalBoundary", () => {
  it("cuts after the last sentence mark in any script", () => {
    expect(trimToNaturalBoundary("One sentence. Two sentences. Three is cut of", 0.5)).toBe(
      "One sentence. Two sentences."
    );
    expect(trimToNaturalBoundary("最初の文です。二番目の文です。三番目の文は途中で切", 0.5)).toBe(
      "最初の文です。二番目の文です。"
    );
  });
});

describe("bounded splitting", () => {
  const positions = (count: number) =>
    Array.from(
      { length: count },
      (_, i) =>
        `Position ${i} der Serverwartung kostet ${i * 10} Euro netto und wird jährlich geprüft.`
    ).join(" ");

  it("keeps the first chunks identical to the unbounded split and says where it stopped", () => {
    const text = positions(6_000);
    const all = splitTextByTokenLimit(text, 450, 45);
    expect(all.length).toBeGreaterThan(200);

    const bounded = splitTextByTokenLimitBounded(text, 450, 45, 25);
    expect(bounded.chunks).toEqual(all.slice(0, 25));
    expect(bounded.truncated).toBe(true);
    // 25 of ~N chunks cover about 25 / N of the text.
    const share = bounded.endChar / text.length;
    expect(share).toBeGreaterThan(0.5 * (25 / all.length));
    expect(share).toBeLessThan(2 * (25 / all.length));
  });

  it("returns the identical split, untruncated, when the cap is not reached", () => {
    const text = positions(1_500);
    const all = splitTextByTokenLimit(text, 450, 45);
    const bounded = splitTextByTokenLimitBounded(text, 450, 45, all.length + 5);
    expect(bounded.chunks).toEqual(all);
    expect(bounded.truncated).toBe(false);
    expect(bounded.endChar).toBe(text.trim().length);
  });

  it("is not truncated when the cap equals the chunk count", () => {
    const text = positions(1_500);
    const all = splitTextByTokenLimit(text, 450, 45);
    const bounded = splitTextByTokenLimitBounded(text, 450, 45, all.length);
    expect(bounded.chunks).toEqual(all);
    expect(bounded.truncated).toBe(false);
  });

  it("encodes a prefix, not the dropped text, of a single-line blob", () => {
    // 2.4 MB of base64-like text in one line: the whole text is ~1.6M tokens.
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let seed = 7;
    const blob = Array.from({ length: 2_400_000 }, () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return alphabet[seed % alphabet.length];
    }).join("");
    const bounded = splitTextByTokenLimitBounded(blob, 450, 45, 40);
    expect(bounded.chunks).toHaveLength(40);
    expect(bounded.truncated).toBe(true);
    expect(bounded.endChar / blob.length).toBeLessThan(0.1);
  });

  it("splits like before when no cap is given", () => {
    expect(splitTextByTokenLimitBounded("  ", 450).chunks).toEqual([]);
    expect(splitTextByTokenLimitBounded("short text", 450).chunks).toEqual(["short text"]);
    expect(splitTextByTokenLimitBounded("short text", 0).chunks).toEqual(["short text"]);
  });
});

describe("exceedsTokenLimit", () => {
  it("agrees with an exact count on both sides of the limit", () => {
    const text = "Wartungsvertrag Lizenzkosten Größenänderung ".repeat(40);
    const tokens = countTokens(text);
    expect(exceedsTokenLimit(text, tokens - 1)).toBe(true);
    expect(exceedsTokenLimit(text, tokens)).toBe(false);
    expect(exceedsTokenLimit("", 10)).toBe(false);
  });

  it("decides a long text from a prefix", () => {
    const text = "Rechnung 2025 Position Kosten netto ".repeat(200_000);
    expect(exceedsTokenLimit(text, 450)).toBe(true);
  });
});

describe("merge cache guard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("clears the encoder cache before the characters encoded could fill it", () => {
    const clear = vi.spyOn(gptTokenizer, "clearMergeCache");
    const page = "Lieferschein Nummer 4711 wurde geprüft. ".repeat(500);
    for (let i = 0; i < 12; i += 1) countTokensBulk(`${page}${i}`);
    // Twelve 20k-character pages: at least two clears, none per call.
    expect(clear.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(clear.mock.calls.length).toBeLessThan(12);
  });

  it("clears after a single text larger than the cache can take", () => {
    const clear = vi.spyOn(gptTokenizer, "clearMergeCache");
    clear.mockClear();
    countTokensBulk("Rechnung 2025 Position Kosten netto ".repeat(4_000));
    expect(clear).toHaveBeenCalled();
  });

  it("never changes what is split or counted", () => {
    const prose = Array.from(
      { length: 900 },
      (_, i) =>
        `Position ${i} der Serverwartung kostet ${i * 10} Euro netto und wird jährlich geprüft.`
    ).join(" ");
    const before = splitTextByTokenLimitBounded(prose, 450, 45, 12);
    const countBefore = countTokensBulk(prose);
    // A dense text larger than the cache guard clears the cache in between.
    countTokensBulk("aZ3+/kQ9xLmP7vTb2WcRd5Ye8Nf1Hg0Js4Ui6Ao".repeat(4_000));
    expect(splitTextByTokenLimitBounded(prose, 450, 45, 12)).toEqual(before);
    expect(countTokensBulk(prose)).toBe(countBefore);
    expect(countBefore).toBe(countTokens(prose));
  });
});

describe("splitTextByTokenLimitSteps", () => {
  const words = Array.from({ length: 24_000 }, (_, i) => `Posten${i % 97} Wartung${i % 13}`);
  const text = words.join(" ");

  /** The generator run to the end, and how many points it paused at. */
  function drive(maxChunks: number) {
    const steps = splitTextByTokenLimitSteps(text, 450, 45, maxChunks);
    let pauses = 0;
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return { split: step.value, pauses };
      pauses += 1;
    }
  }

  it("pauses inside the encode of a window as well as between windows", () => {
    const { split, pauses } = drive(Number.POSITIVE_INFINITY);
    expect(split).toEqual(splitTextByTokenLimitBounded(text, 450, 45));
    expect(split.chunks.length).toBeGreaterThan(100);
    // One pause per 512 regex pieces of the encode (48k words) plus one per window.
    expect(pauses).toBeGreaterThan(90 + split.chunks.length);
  });

  it("cuts its windows from the tokens of one encode call", () => {
    const { split } = drive(Number.POSITIVE_INFINITY);
    const tokens = gptTokenizer.encode(text);
    expect(split.chunks[0]).toBe(
      trimToNaturalBoundary(gptTokenizer.decode(tokens.slice(0, 450)), 0.65)
    );
    expect(split.chunks.length).toBeGreaterThanOrEqual(Math.floor(tokens.length / 450));
  });

  it("keeps the cap of a bounded split", () => {
    const { split } = drive(7);
    expect(split.chunks).toHaveLength(7);
    expect(split.truncated).toBe(true);
  });
});
