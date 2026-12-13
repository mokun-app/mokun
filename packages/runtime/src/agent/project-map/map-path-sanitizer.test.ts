import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  filterPlannableMapPaths,
  isLikelyRealProjectPath,
  isNoiseMapPath,
  pathLeafLooksLikeFile,
  sanitizeMapPath
} from "./map-path-sanitizer.js";

describe("map-path-sanitizer", () => {
  const root = "/Users/dev/project";

  it("rejects absolute paths outside workspace", () => {
    expect(sanitizeMapPath("/sw.js").path).toBeNull();
    expect(sanitizeMapPath("/Users/other/package-lock.json").path).toBeNull();
  });

  it("converts absolute paths inside workspace to relative", () => {
    expect(sanitizeMapPath(path.join(root, "src/app/page.tsx"), root).path).toBe(
      "src/app/page.tsx"
    );
  });

  it("filters noise paths", () => {
    expect(isNoiseMapPath("sw.js")).toBe(true);
    expect(isNoiseMapPath("node_modules/foo/index.js")).toBe(true);
    expect(isNoiseMapPath("src/app/page.tsx")).toBe(false);
  });

  it("lists a manifest.json, which a browser extension or a web app owns", () => {
    expect(isNoiseMapPath("manifest.json")).toBe(false);
    expect(filterPlannableMapPaths(["manifest.json", "background.js"])).toEqual([
      "manifest.json",
      "background.js"
    ]);
  });

  it("detects file-like path leaves", () => {
    expect(pathLeafLooksLikeFile("src/app/api/health/route.ts")).toBe(true);
    expect(pathLeafLooksLikeFile("src/app/api/health")).toBe(false);
  });

  it("deduplicates plannable paths", () => {
    expect(filterPlannableMapPaths(["./src/a.ts", "src/a.ts", "/sw.js", "src/a.ts"], root)).toEqual(
      ["src/a.ts"]
    );
  });

  it("accepts bare project files and rejects bare library names", () => {
    expect(isLikelyRealProjectPath("index.html")).toBe(true);
    expect(isLikelyRealProjectPath("vite.config.ts")).toBe(true);
    expect(isLikelyRealProjectPath("src/Node.js")).toBe(true);
    expect(isLikelyRealProjectPath("Node.js")).toBe(false);
    expect(isLikelyRealProjectPath("../escape.ts")).toBe(false);
  });
});
