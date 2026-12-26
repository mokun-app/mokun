import { describe, expect, it } from "vitest";

import type { Lineage } from "./artifact-lineage.js";
import { lineageCovering } from "./artifact-lineage-entries.js";

const BASE = { hash: "b".repeat(64), modifiedAt: 42 };

describe("lineageCovering", () => {
  const unit = (ref: string): Lineage => ({
    source: { kind: "design", projectId: "fern-1", title: "Wild Fern", ref },
    base: BASE,
    target: { kind: "library", ref: `library/Fern/${ref}` },
    at: "2026-01-02T00:00:00.000Z"
  });

  it("picks the deepest covered root and falls back to the source alone", () => {
    const lineages = [
      { root: "pages/a", lineage: unit("a") },
      { root: "pages/b", lineage: unit("b") }
    ];
    expect(lineageCovering(lineages, "pages/b/index.html", "library/Fern")?.source.ref).toBe("b");
    expect(lineageCovering(lineages, "pages/ab/index.html", "library/Fern")?.base).toBeUndefined();
    const outside = lineageCovering(lineages, "DESIGN.md", "library/Fern");
    expect(outside).toMatchObject({
      source: { kind: "design", projectId: "fern-1" },
      target: { ref: "library/Fern" }
    });
    expect(outside?.base).toBeUndefined();
    expect(lineageCovering([], "DESIGN.md", "library/Fern")).toBeNull();
  });
});
