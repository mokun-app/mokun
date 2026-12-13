import { describe, expect, it } from "vitest";
import { resolveRuntimeAssetPath } from "./runtime-asset-path.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("resolveRuntimeAssetPath", () => {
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
