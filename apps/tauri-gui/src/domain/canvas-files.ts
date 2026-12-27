/**
 * Which files the chat Canvas can switch between and whether its pin still
 * exists (Swift `ArtifactCatalog.canvasFiles`, `ChatCanvasStore.resolvePin`).
 * The catalog is the runtime listing merged with the transcript, so a pinned
 * chat ref the settled catalog no longer names is gone from disk.
 */

import {
  isChatFileRef,
  type ArtifactCategory,
  type ArtifactEntry
} from "../application/artifact-catalog.js";
import { artifactCategory } from "../application/artifact-scopes.js";
import { canOpenInCanvas } from "./canvas-renderer.js";

const CATEGORY_ORDER: readonly ArtifactCategory[] = ["created", "skills", "uploaded", "library"];

export interface CanvasFile {
  path: string;
  name: string;
}

/** Every chat file the Canvas renders: created, skill output, uploads, then the project library. */
export function canvasFiles(artifacts: ReadonlyArray<ArtifactEntry>): CanvasFile[] {
  return CATEGORY_ORDER.flatMap((category) =>
    artifacts.filter((entry) => artifactCategory(entry) === category && canOpenInCanvas(entry.path))
  ).map((entry) => ({ path: entry.path, name: entry.displayName }));
}

/**
 * A pinned chat ref that a settled catalog does not list is gone. Absolute
 * paths (working-folder files) and an unsettled catalog are never judged.
 */
export function canvasPinMissing(
  path: string | null,
  artifacts: ReadonlyArray<ArtifactEntry>,
  settled: boolean
): boolean {
  if (path === null || !settled || !isChatFileRef(path)) return false;
  return !artifacts.some((entry) => entry.path === path);
}

/** The pin's place among several canvases (1-based); null for a single one or an unlisted pin. */
export function canvasPosition(
  files: ReadonlyArray<CanvasFile>,
  path: string | null
): { index: number; total: number } | null {
  if (files.length < 2 || path === null) return null;
  const index = files.findIndex((file) => file.path === path);
  return index < 0 ? null : { index: index + 1, total: files.length };
}
