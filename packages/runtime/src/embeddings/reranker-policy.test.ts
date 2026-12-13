import { describe, expect, it } from "vitest";

import {
  RERANK_MAX_DOCUMENT_CHARS,
  RERANK_MAX_QUERY_CHARS,
  buildRerankPrompt,
  rerankerIntraOpThreads,
  rerankerSessionOptions,
  yesProbability
} from "./reranker-policy.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";

describe("reranker policy", () => {
  it("builds the Qwen3-Reranker chat prompt with a closed thinking block", () => {
    const prompt = buildRerankPrompt("  Kündigungsfrist?  ", "Drei\\n\\nMonate");
    expect(prompt).toContain("<Query>: Kündigungsfrist?\n");
    expect(prompt).toContain("<Document>: Drei\\n\\nMonate<|im_end|>");
    expect(prompt.endsWith("<|im_start|>assistant\n<think>\n\n</think>\n")).toBe(true);
  });

  it("caps the passage so one rerank stays within seconds", () => {
    const prompt = buildRerankPrompt("q", "x ".repeat(5_000));
    const doc = prompt.slice(
      prompt.indexOf("<Document>: ") + 12,
      prompt.indexOf("<|im_end|>\n<|im_start|>assistant")
    );
    expect(doc.length).toBe(RERANK_MAX_DOCUMENT_CHARS);
  });

  it("caps the query too and cuts neither text inside a grapheme", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const prompt = buildRerankPrompt(family.repeat(900), family.repeat(900));
    const query = prompt.slice(prompt.indexOf("<Query>: ") + 9, prompt.indexOf("\n\n<Document>"));
    const doc = prompt.slice(
      prompt.indexOf("<Document>: ") + 12,
      prompt.indexOf("<|im_end|>\n<|im_start|>assistant")
    );
    expect(latinEquivalentLength(query)).toBeLessThanOrEqual(RERANK_MAX_QUERY_CHARS);
    expect(query.length).toBeLessThan(family.length * 900);
    for (const part of [query, doc]) {
      expect(part.length % family.length).toBe(0);
      expect(part.length).toBeGreaterThan(0);
    }
  });

  it("turns the yes/no logits into a stable probability", () => {
    expect(yesProbability(0, 0)).toBeCloseTo(0.5);
    expect(yesProbability(4, -4)).toBeGreaterThan(0.99);
    expect(yesProbability(900, 0)).toBe(1);
    expect(Number.isFinite(yesProbability(-900, -905))).toBe(true);
  });

  it("runs ORT with non-spinning intra-op threads", () => {
    expect(rerankerSessionOptions()).toEqual({
      intraOpNumThreads: rerankerIntraOpThreads(),
      interOpNumThreads: 1,
      extra: { "session.intra_op.allow_spinning": "0" }
    });
  });
});
