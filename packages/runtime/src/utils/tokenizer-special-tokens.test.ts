import * as library from "gpt-tokenizer";
import { describe, expect, it } from "vitest";

import {
  countTokens,
  countTokensBulk,
  countTokensMemo,
  exceedsTokenLimit,
  splitTextByTokenLimit,
  truncateToTokenLimit
} from "./tokenizer.js";

/** Every special-token literal the library declares (`<|…|>` string constants). */
const SPECIAL_LITERALS = Object.values(library as Record<string, unknown>).filter(
  (value): value is string =>
    typeof value === "string" && value.startsWith("<|") && value.endsWith("|>")
);

/** A fictional model card whose chat template spells the literals out. */
function modelCard(literal: string): string {
  return [
    "# Example Model Card",
    "",
    "Model: fixture-lm-7b. Prompt format used during fine-tuning:",
    `${literal}system\nYou are a helpful assistant.${literal}`,
    `${literal}user\nHello there${literal}`,
    "Repeat the card text below for padding. ".repeat(40)
  ].join("\n");
}

describe("special-token literals in untrusted text", () => {
  it("knows the literals this test is parametrised over", () => {
    expect(SPECIAL_LITERALS).toContain("<|endoftext|>");
    expect(SPECIAL_LITERALS).toContain("<|im_end|>");
    expect(SPECIAL_LITERALS.length).toBeGreaterThanOrEqual(8);
  });

  describe.each(SPECIAL_LITERALS)("%s", (literal) => {
    const card = modelCard(literal);

    it("counts as plain text", () => {
      const bare = countTokens(literal);
      expect(bare).toBeGreaterThan(1);
      expect(countTokens(`hi ${literal} x`)).toBeGreaterThan(bare);
      expect(countTokens(card)).toBeGreaterThan(countTokens(card.replaceAll(literal, "")));
    });

    it("counts through the memo and bulk variants", () => {
      const expected = countTokens(card);
      expect(countTokensMemo(card)).toBe(expected);
      expect(countTokensMemo(card)).toBe(expected);
      expect(countTokensBulk(card)).toBe(expected);
    });

    it("answers the limit probe", () => {
      expect(exceedsTokenLimit(card, 5)).toBe(true);
      expect(exceedsTokenLimit(card, countTokens(card) + 10)).toBe(false);
    });

    it("encodes for truncation and keeps the literal intact when it fits", () => {
      const head = `Prompt: ${literal} follows.`;
      expect(truncateToTokenLimit(head, 1000)).toBe(head);
      expect(truncateToTokenLimit(card, 30).length).toBeLessThan(card.length);
    });

    it("splits through the generator path into substrings of the input", () => {
      const chunks = splitTextByTokenLimit(card, 40, 4);
      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks) expect(card).toContain(chunk);
      expect(chunks.join(" ")).toContain(literal);
    });
  });

  it("handles several different literals in one text", () => {
    const text = SPECIAL_LITERALS.join(" and ");
    expect(countTokens(text)).toBeGreaterThan(SPECIAL_LITERALS.length);
    expect(splitTextByTokenLimit(text, 8).length).toBeGreaterThan(0);
  });
});
