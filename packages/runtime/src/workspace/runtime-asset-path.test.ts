import { describe, expect, it } from "vitest";
import { resolveRuntimeAssetPath } from "./runtime-asset-path.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("resolveRuntimeAssetPath", () => {
  it("finds the anchor dictionary beside its reader", () => {
    const found = resolveRuntimeAssetPath("workspace/hash-anchors.dict");
    expect(found).not.toBeNull();
    expect(
      readFileSync(found as string, "utf8")
        .split(/\r?\n/)
        .filter(Boolean).length
    ).toBeGreaterThan(100);
  });

  it("prefers MOKUN_BUNDLE_ROOT runtime-dist layout", () => {
    const root = makeTempDirSync("mokun-asset-");
    const toolsDir = join(root, "runtime-dist", "tools");
    mkdirSync(toolsDir, { recursive: true });
    const asset = join(toolsDir, "bundle-only-asset.txt");
    writeFileSync(asset, "ok");
    const prev = process.env.MOKUN_BUNDLE_ROOT;
    process.env.MOKUN_BUNDLE_ROOT = root;
    try {
      expect(resolveRuntimeAssetPath("bundle-only-asset.txt")).toBe(asset);
    } finally {
      if (prev === undefined) delete process.env.MOKUN_BUNDLE_ROOT;
      else process.env.MOKUN_BUNDLE_ROOT = prev;
    }
  });
});
