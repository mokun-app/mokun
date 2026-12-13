import { describe, expect, it } from "vitest";
import { shouldInjectMemoryForQuery } from "./turn-policy.js";

describe("turn-policy", () => {
  it("retrieves memory for every non-empty request, in any language", () => {
    for (const text of [
      "thanks",
      "ok",
      "refactor the auth module",
      "weißt du noch?",
      "このバグを直して",
      "認証フローのエラーを修正してください",
      "Corrige le bug",
      "继续"
    ]) {
      expect(shouldInjectMemoryForQuery(text)).toBe(true);
    }
  });

  it("skips retrieval only for an empty request", () => {
    expect(shouldInjectMemoryForQuery("")).toBe(false);
    expect(shouldInjectMemoryForQuery("   \n")).toBe(false);
  });
});
