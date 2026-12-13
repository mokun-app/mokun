import { describe, expect, it } from "vitest";

import { INDEXABLE_EXTENSIONS, isSourceCodePath } from "./project-knowledge-helpers.js";

describe("source code extensions", () => {
  it.each(["a.ts", "a.mts", "a.cts", "a.cxx", "a.hh", "a.hxx", "a.kts", "a.vue", "a.scss"])(
    "treats %s as source code the folder index reads",
    (file) => {
      expect(isSourceCodePath(file)).toBe(true);
      expect(INDEXABLE_EXTENSIONS.has(file.split(".").pop() ?? "")).toBe(true);
    }
  );

  it("keeps prose out", () => {
    expect(isSourceCodePath("notes.md")).toBe(false);
  });
});
