/**
 * Whether a page is motion: by the project's output type, or by the code tokens
 * of the page and the local scripts and stylesheets it loads (structure, never
 * prose).
 */

import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import type { DesignOutputType } from "../../contracts/design-output-type.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isLocalReference, pageReferences, resolveContainedReference } from "../page-references.js";

/** Output types whose pages are motion by design. */
const MOTION_OUTPUT_TYPES: ReadonlySet<DesignOutputType> = new Set(["animation", "object_3d"]);

export function isMotionOutputType(type: DesignOutputType | undefined): boolean {
  return type !== undefined && MOTION_OUTPUT_TYPES.has(type);
}

const MOTION_PATTERNS: readonly RegExp[] = [
  // The author's own clip length.
  /\bdata-duration\s*=/i,
  // CSS animations that never end.
  /\banimation(?:-iteration-count)?\s*:[^;{}]*\binfinite\b/i,
  // Script-driven loops: rAF, three.js render loops, endless WAAPI.
  /\brequestAnimationFrame\s*\(/,
  /\bsetAnimationLoop\s*\(/,
  /\biterations\s*:\s*Infinity\b/,
  // 3D canvases and autoplaying video.
  /\bgetContext\s*\(\s*["']webgl2?["']/,
  /<video\b[^>]*\bautoplay\b/i
];

/**
 * Bytes of a page (and each local script / stylesheet it loads) the motion scan reads.
 * @provenance cap
 */
const MOTION_SCAN_BYTES = 2 * 1024 * 1024;

export function sourceHasMotion(source: string): boolean {
  return MOTION_PATTERNS.some((pattern) => pattern.test(source));
}

function readCapped(file: string): string {
  const stat = statSync(file);
  if (!stat.isFile()) return "";
  const text = readFileSync(file, "utf8");
  return text.length > MOTION_SCAN_BYTES ? text.slice(0, MOTION_SCAN_BYTES) : text;
}

/** Local scripts and stylesheets a page loads from its own folder. */
function localAssetRefs(html: string): string[] {
  return pageReferences(html)
    .filter(({ kind, ref }) => kind !== "asset" && isLocalReference(ref))
    .map(({ ref }) => ref);
}

const motionCache = new Map<string, boolean>();
const MAX_MOTION_CACHE = 512; // @provenance cap

/** Whether the page at `abs` runs motion (its source and its local scripts/styles); cached per page version. */
export function pageHasMotion(abs: string, stat: { mtimeMs: number; size: number }): boolean {
  const key = `${abs}:${stat.mtimeMs}:${stat.size}`;
  const cached = motionCache.get(key);
  if (cached !== undefined) return cached;
  let motion = false;
  try {
    const html = readCapped(abs);
    motion = sourceHasMotion(html);
    const dir = path.dirname(abs);
    const realDir = realpathSync(dir);
    for (const ref of motion ? [] : localAssetRefs(html)) {
      const file = resolveContainedReference(ref, dir, realDir);
      if (!file) continue;
      if (sourceHasMotion(readCapped(file))) {
        motion = true;
        break;
      }
    }
  } catch (error) {
    noteSuppressedError("artifact-motion-detect.motion-scan", error, "probe");
  }
  if (motionCache.size >= MAX_MOTION_CACHE) motionCache.clear();
  motionCache.set(key, motion);
  return motion;
}
