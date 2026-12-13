import { describe, expect, it } from "vitest";

import { buildFtsMatchQuery } from "./memory-store-schema.js";

describe("buildFtsMatchQuery", () => {
  it("matches separator-tokenized content from camel-case queries", () => {
    expect(buildFtsMatchQuery("SampleApp")).toBe('("SampleApp"* OR ("Sample"* AND "App"*))');
  });

  it("keeps ordinary multi-token queries as independent FTS terms", () => {
    expect(buildFtsMatchQuery("auth flow")).toBe('"auth"* OR "flow"*');
  });

  it("splits acronym-to-word boundaries", () => {
    expect(buildFtsMatchQuery("XMLParser")).toBe('("XMLParser"* OR ("XML"* AND "Parser"*))');
  });

  it("falls back when no searchable tokens remain", () => {
    expect(buildFtsMatchQuery("-_*:")).toBeUndefined();
  });
});

describe("generateMemoryId", () => {
  it("never repeats within one millisecond", async () => {
    const { generateMemoryId } = await import("./memory-store-schema.js");
    const ids = new Set(Array.from({ length: 2000 }, () => generateMemoryId()));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^mem_[a-z0-9]+_[0-9a-f]{12}$/);
  });
});
