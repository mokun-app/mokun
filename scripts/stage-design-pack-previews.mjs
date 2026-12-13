/**
 * Draw the staged design pack's catalog pictures once, at staging time, and
 * ship them in the pack (`design-pack/previews/`): every template's example
 * page and every pack system's specimen card in each UI language
 * (`contracts/ui-locale.json`). The runtime answers from there first, by
 * content key (`design/design-pack-previews.ts`), so a fresh install shows the
 * Design tab's start page without rendering anything. Drawn with the runtime's
 * own raster owner from the built `packages/runtime/dist`; `.cache/design-pack-previews`
 * keeps drawn pictures between runs, so a repeat run draws only what changed.
 * Without a browser or a built runtime it warns and ships the pack without
 * pictures — the app draws them on first use.
 *
 * CLI: node scripts/stage-design-pack-previews.mjs <runtimeDest>
 */

import { existsSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CACHE_DIR = ".cache/design-pack-previews";
const STAGER = "packages/runtime/dist/design/design-pack-previews.js";

export async function stageDesignPackPreviews({ root, runtimeDest, log = console.error }) {
  const packDir = path.join(runtimeDest, "design-pack");
  if (!existsSync(path.join(packDir, "index.json"))) {
    log("[design-pack-previews] no staged pack — nothing to draw");
    return { staged: false };
  }
  const stager = path.join(root, STAGER);
  if (!existsSync(stager)) {
    log("[design-pack-previews] WARNING: runtime is not built — the pack ships without pictures");
    return { staged: false };
  }
  try {
    const { stageDesignPackPreviews: stage } = await import(pathToFileURL(stager).href);
    const { locales } = JSON.parse(
      readFileSync(path.join(root, "contracts/ui-locale.json"), "utf8")
    );
    const result = await stage({
      packDir,
      cacheDir: path.join(root, CACHE_DIR),
      locales,
      // Each picture is a browser page: half the cores leave the build its own.
      parallel: Math.max(1, Math.floor(availableParallelism() / 2))
    });
    if (result.shipped === 0) {
      log(
        "[design-pack-previews] WARNING: no browser could draw them — the pack ships without pictures"
      );
    } else {
      log(`[design-pack-previews] ${result.shipped} pictures shipped, ${result.missing} missing`);
    }
    return { staged: result.shipped > 0, ...result };
  } catch (error) {
    log(
      `[design-pack-previews] WARNING: ${error instanceof Error ? error.message : String(error)}`
    );
    return { staged: false };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const runtimeDest = process.argv[2];
  if (!runtimeDest) {
    console.error("usage: node scripts/stage-design-pack-previews.mjs <runtimeDest>");
    process.exit(2);
  }
  await stageDesignPackPreviews({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    runtimeDest: path.resolve(runtimeDest)
  });
}
