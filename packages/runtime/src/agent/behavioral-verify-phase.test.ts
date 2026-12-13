import { describe, expect, it } from "vitest";

import { dedupeEvaluateByExpression } from "./behavioral-verify-phase.js";

describe("dedupeEvaluateByExpression", () => {
  it("keeps the first item per expression, whatever its label says", () => {
    expect(
      dedupeEvaluateByExpression([
        { label: "visible text", expression: "a()" },
        { label: "another label", expression: "a()" },
        { label: "page alive", expression: "b()" }
      ]).map((item) => item.label)
    ).toEqual(["visible text", "page alive"]);
  });
});
