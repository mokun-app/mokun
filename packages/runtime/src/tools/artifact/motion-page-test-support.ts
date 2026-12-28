/**
 * The two scripts a motion page loads, for Chromium tests that build one: the pinned Anime.js
 * bundle out of the design pack stager's cache and the motion kit from this checkout.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");

function pinnedAnimeRevision(): string {
  const pin = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "scripts/design-pack-pin.json"), "utf8")
  ) as { sources: { animejs: { revision: string } } };
  return pin.sources.animejs.revision;
}

/** Present once the design pack has been staged in this checkout; tests skip without it. */
export const ANIME_UMD = path.join(
  REPO_ROOT,
  ".cache/design-pack/animejs",
  pinnedAnimeRevision(),
  "dist/bundles/anime.umd.min.js"
);

const MOTION_KIT = path.join(REPO_ROOT, "packages/runtime/design-pack/parts/motion-kit.js");

/** Writes `vendor/anime.umd.min.js` and `vendor/motion-kit.js` into a page's folder. */
export function writeMotionVendor(dir: string): void {
  mkdirSync(path.join(dir, "vendor"), { recursive: true });
  writeFileSync(path.join(dir, "vendor/anime.umd.min.js"), readFileSync(ANIME_UMD));
  writeFileSync(path.join(dir, "vendor/motion-kit.js"), readFileSync(MOTION_KIT));
}
