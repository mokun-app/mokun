/**
 * Finished catalog pictures for a pack, drawn once when the pack is staged
 * instead of on every user's machine: every template's example and every pack
 * system's specimen in each UI language, written to the pack's `previews/`.
 * The runtime answers from there first (`designCatalogPreview`), by the same
 * content keys, so a stale file is never shown — it just misses and is redrawn.
 * A persistent `cacheDir` makes a repeat staging draw only what changed.
 */

import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  DESIGN_PACK_PREVIEWS_DIR,
  designCatalogPreview,
  designCatalogPreviewName,
  type DesignCatalogPreviewKind,
  type Raster
} from "./design-catalog-preview.js";
import { readDesignPackCatalog } from "./design-pack.js";

export interface StagedPackPreviews {
  /** Pictures the pack now ships. */
  shipped: number;
  /** Entries without a picture (no Chromium, a page that would not render). */
  missing: number;
}

const CACHE_SUBDIR = "design-catalog-previews";

/**
 * Draws the pack's pictures into `<packDir>/previews/`, replacing what was
 * there. `locales` are the languages a specimen's button is worded in. When
 * the first picture cannot be drawn (no Chromium here) nothing else is tried.
 */
export async function stageDesignPackPreviews(input: {
  packDir: string;
  cacheDir: string;
  locales: readonly string[];
  /** Pictures drawn at once. */
  parallel: number;
  raster?: Raster;
}): Promise<StagedPackPreviews> {
  const catalog = readDesignPackCatalog(input.packDir);
  const jobs: Array<{ kind: DesignCatalogPreviewKind; id: string; locale?: string }> = [
    ...catalog.templates
      .filter((t) => t.example)
      .map((t) => ({ kind: "template" as const, id: t.id })),
    ...catalog.designSystems.flatMap((system) =>
      input.locales.map((locale) => ({ kind: "system" as const, id: system.id, locale }))
    )
  ];
  const names = new Set(jobs.map((job) => designCatalogPreviewName(job)));
  const cached = path.join(input.cacheDir, CACHE_SUBDIR);
  const shippedDir = path.join(input.packDir, DESIGN_PACK_PREVIEWS_DIR);
  rmSync(shippedDir, { recursive: true, force: true });
  prune(cached, names);

  const options = {
    configDir: input.cacheDir,
    packDir: input.packDir,
    ...(input.raster ? { raster: input.raster } : {})
  };
  const [first, ...rest] = jobs;
  if (!first || (await designCatalogPreview(first, options)) === null) {
    return { shipped: 0, missing: jobs.length };
  }
  const queue = [...rest];
  const worker = async (): Promise<void> => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await designCatalogPreview(job, options);
      } catch (error) {
        noteSuppressedError("design-pack-previews.render", error, "best-effort");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, input.parallel) }, worker));

  mkdirSync(shippedDir, { recursive: true });
  let shipped = 0;
  for (const name of names) {
    try {
      for (const ext of ["jpg", "json"]) {
        copyFileSync(path.join(cached, `${name}.${ext}`), path.join(shippedDir, `${name}.${ext}`));
      }
      shipped += 1;
    } catch (error) {
      noteSuppressedError("design-pack-previews.copy", error, "probe");
      for (const ext of ["jpg", "json"])
        rmSync(path.join(shippedDir, `${name}.${ext}`), { force: true });
    }
  }
  return { shipped, missing: names.size - shipped };
}

/** Deletes cached pictures of entries the pack no longer lists. */
function prune(dir: string, keep: ReadonlySet<string>): void {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("design-pack-previews.prune", error, "probe");
    return;
  }
  for (const file of files) {
    if (!keep.has(file.replace(/\.(?:jpg|json)$/, "")))
      rmSync(path.join(dir, file), { force: true });
  }
}
