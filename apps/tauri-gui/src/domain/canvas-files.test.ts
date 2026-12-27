import { describe, expect, it } from "vitest";
import type { ArtifactEntry } from "../application/artifact-catalog.js";
import { canvasFiles, canvasPinMissing, canvasPosition } from "./canvas-files.js";

function entry(
  path: string,
  category: ArtifactEntry["category"] = "created",
  origin: ArtifactEntry["origin"] = "generated"
): ArtifactEntry {
  return {
    path,
    displayName: path.split("/").pop() ?? path,
    size: 1,
    modifiedAt: 1,
    origin,
    category,
    source: ""
  };
}

const CATALOG = [
  entry("library/deck.html", "library"),
  entry("uploads/data.csv", "uploaded", "uploaded"),
  entry("skill_output/run.md", "skills"),
  entry("artifacts/a/page.html"),
  entry("artifacts/a/archive.zip")
];

describe("canvasFiles", () => {
  it("orders created, skill, upload, library and drops files without a renderer", () => {
    expect(canvasFiles(CATALOG).map((file) => file.path)).toEqual([
      "artifacts/a/page.html",
      "skill_output/run.md",
      "uploads/data.csv",
      "library/deck.html"
    ]);
  });
});

describe("canvasPinMissing", () => {
  it("flags a chat ref the settled catalog no longer lists", () => {
    expect(canvasPinMissing("artifacts/a/gone.html", CATALOG, true)).toBe(true);
    expect(canvasPinMissing("artifacts/a/page.html", CATALOG, true)).toBe(false);
  });

  it("never judges an unsettled catalog, an absolute path or an empty pin", () => {
    expect(canvasPinMissing("artifacts/a/gone.html", [], false)).toBe(false);
    expect(canvasPinMissing("/work/site/index.html", CATALOG, true)).toBe(false);
    expect(canvasPinMissing(null, CATALOG, true)).toBe(false);
  });
});

describe("canvasPosition", () => {
  it("counts from one among several files, none for a single one", () => {
    const files = canvasFiles(CATALOG);
    expect(canvasPosition(files, "skill_output/run.md")).toEqual({ index: 2, total: 4 });
    expect(canvasPosition(files.slice(0, 1), "artifacts/a/page.html")).toBeNull();
    expect(canvasPosition(files, "artifacts/x.html")).toBeNull();
  });
});
