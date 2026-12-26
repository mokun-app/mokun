import { describe, expect, it } from "vitest";

import { countLspSeverities } from "./lsp-report-merge.js";

describe("countLspSeverities", () => {
  it("counts only error-severity LSP lines as errors", () => {
    expect(
      countLspSeverities(
        "error a.ts:1:1 (ts): bad\nwarning a.ts:2:1 (ts): unused\nhint a.ts:3:1: style"
      )
    ).toEqual({ errors: 1, other: 2 });
    expect(countLspSeverities(null)).toEqual({ errors: 0, other: 0 });
  });
});
