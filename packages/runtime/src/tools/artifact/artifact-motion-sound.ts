/**
 * The soundtrack of a motion page: what the page declares (`MokunMotion.sfx`, `music`, the ABC score,
 * its scenes and length — `design-pack/parts/motion-kit.js`) is read once from the page itself
 * (`withArtifactPage`, the viewer's network policy) and synthesized by the motion sound plane
 * (`design/motion-sound`) into a stereo WAV. The preview (`?export=wav`, the page's own soundtrack
 * path) and the MP4 / WebM export (`artifact-video.ts`) share one result per page version.
 *
 * Which pages are asked at all is a scan of the page's code (`pageDeclaresSound`): a call of
 * `MokunMotion.sfx` / `music` or the `mokun-score` script. A page that reaches the kit by other
 * means is silent; the scan is also what the export list uses to offer the soundtrack (`wav`).
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import {
  renderMotionSoundtrack,
  type MotionSoundtrackInput
} from "../../design/motion-sound/index.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { renderDeadline } from "../browser-verify/render-page.js";
import { MOTION_READY_BOUND_MS } from "./artifact-video-capture.js";
import { isLocalReference, pageReferences, resolveContainedReference } from "../page-references.js";

/** What a motion page declares, as `window.__mokunMotion` reports it. */
export type MotionDeclarations = Pick<
  MotionSoundtrackInput,
  "duration" | "scenes" | "sounds" | "score"
>;

export interface MotionSoundtrackFile {
  /** 16-bit stereo PCM WAV, 48 kHz. */
  wav: Buffer;
  /** Film length in seconds, as the page declares it. */
  duration: number;
  warnings: string[];
}

const READ_SCRIPT = `(() => {
  const motion = window.__mokunMotion;
  if (!motion || typeof motion.sounds !== "function") return null;
  return { duration: motion.duration, scenes: motion.scenes(), sounds: motion.sounds(), score: motion.score() };
})()`;

/** Bytes of soundtracks kept for the next preview or export (a minute is about 11 MB). @provenance cap */
const CACHE_BYTES = 96 * 1024 * 1024;
/** Largest local script that is scanned or goes into a page's cache key. @provenance cap */
const KEY_FILE_BYTES = 8 * 1024 * 1024;

const SOUND_CALL = /\bMokunMotion\s*\.\s*(?:sfx|music)\s*\(/;
const SCORE_TAG = /\bid\s*=\s*["']mokun-score["']/;
const COMMENTS = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:"'\\])\/\/[^\n]*/g;

/** Whether code declares sound; comments do not count (the kit's own header shows a call). */
export function sourceDeclaresSound(source: string): boolean {
  const code = source.replace(COMMENTS, "");
  return SOUND_CALL.test(code) || SCORE_TAG.test(code);
}

/** The scripts the page loads from its own folder. */
function localScripts(html: string, baseDir: string): Array<{ ref: string; text: string }> {
  if (!existsSync(baseDir)) return [];
  const root = realpathSync(baseDir);
  const out: Array<{ ref: string; text: string }> = [];
  for (const { kind, ref } of pageReferences(html)) {
    if (kind !== "script" || !isLocalReference(ref)) continue;
    const file = resolveContainedReference(ref, root, root);
    if (!file) continue;
    if (statSync(file).size <= KEY_FILE_BYTES) {
      out.push({ ref, text: readFileSync(file, "utf8") });
    }
  }
  return out;
}

/** Whether the page, or a script it loads from its folder, declares sound. */
export function pageDeclaresSound(html: string, baseDir: string): boolean {
  return (
    sourceDeclaresSound(html) ||
    localScripts(html, baseDir).some(({ text }) => sourceDeclaresSound(text))
  );
}

const soundScanCache = new Map<string, boolean>();
/** Pages remembered by the scan. @provenance cap */
const MAX_SCAN_CACHE = 512;

/** `pageDeclaresSound` of the file at `abs`, cached per page version (the preview list asks often). */
export function pageHasSound(abs: string, stat: { mtimeMs: number; size: number }): boolean {
  const key = `${abs}:${stat.mtimeMs}:${stat.size}`;
  const cached = soundScanCache.get(key);
  if (cached !== undefined) return cached;
  let found = false;
  try {
    found =
      stat.size <= KEY_FILE_BYTES &&
      pageDeclaresSound(readFileSync(abs, "utf8"), path.dirname(abs));
  } catch (error) {
    noteSuppressedError("artifact-motion-sound.scan", error, "probe");
  }
  if (soundScanCache.size >= MAX_SCAN_CACHE) soundScanCache.clear();
  soundScanCache.set(key, found);
  return found;
}

/**
 * The soundtrack of a page is served next to it, at the page's own path plus this suffix: a preview
 * client forwards only the path of a page's requests (never a query), and `media-src 'self'` lets
 * the page's `<audio>` take it. The kit (`motion-kit.js`) builds the same name.
 */
export const SOUNDTRACK_SUFFIX = ".mokun-sound.wav";

/** Whether declarations carry anything to play. */
export function hasSound(declarations: MotionDeclarations): boolean {
  return declarations.sounds.length > 0 || declarations.score != null;
}

/**
 * Open the page and read its motion declarations. Null for a page without the kit, without a
 * film length or without any sound or score.
 */
export async function readMotionDeclarations(
  html: string,
  baseDir: string
): Promise<MotionDeclarations | null> {
  const { withArtifactPage } = await import("../browser-verify/render-export.js");
  const read = await withArtifactPage(
    html,
    {
      baseDir,
      secureOrigin: true,
      width: 1280,
      height: 800,
      learn: renderDeadline("motion-sound-read")
    },
    async (page, load) => {
      await load();
      // The kit registers at the end of the page's build; a build that waits for fonts gets the bound.
      await page
        .waitForFunction("Boolean(window.__mokunMotion)", undefined, {
          timeout: MOTION_READY_BOUND_MS
        })
        .catch((error: unknown) =>
          noteSuppressedError("artifact-motion-sound:wait-kit", error, "probe")
        );
      return await page.evaluate<MotionDeclarations | null>(READ_SCRIPT);
    }
  );
  if (!read || !(read.duration > 0) || !hasSound(read)) return null;
  return {
    duration: read.duration,
    scenes: Array.isArray(read.scenes) ? read.scenes : [],
    sounds: Array.isArray(read.sounds) ? read.sounds : [],
    score: read.score ?? null
  };
}

/** The page and the local scripts it loads, hashed: a new film or a new kit is a new key. */
export function pageContentKey(html: string, baseDir: string): string {
  const hash = createHash("sha256").update(html);
  for (const { ref, text } of localScripts(html, baseDir)) hash.update(`\0${ref}\0`).update(text);
  return hash.digest("hex");
}

interface CacheEntry {
  result: Promise<MotionSoundtrackFile | null>;
  bytes: number;
}

const cache = new Map<string, CacheEntry>();

function evictOver(keep: string): void {
  let total = 0;
  for (const entry of cache.values()) total += entry.bytes;
  for (const [key, entry] of cache) {
    if (total <= CACHE_BYTES) break;
    if (key === keep) continue;
    cache.delete(key);
    total -= entry.bytes;
  }
}

async function render(html: string, baseDir: string): Promise<MotionSoundtrackFile | null> {
  const declarations = await readMotionDeclarations(html, baseDir);
  if (!declarations) return null;
  // The synthesis is CPU work on this thread (about a second for a 40 s film): let queued I/O go first.
  await new Promise<void>((resolve) => setImmediate(resolve));
  const track = renderMotionSoundtrack(declarations);
  return { wav: track.wav, duration: declarations.duration, warnings: track.warnings };
}

/**
 * The soundtrack of the page `html` (its assets resolve from `baseDir`), or null when it declares
 * none. One render per page version: a preview and an export asking together share the work.
 * Rejects when the page cannot be opened or synthesized; a failure is never cached.
 */
export function motionSoundtrackFor(
  html: string,
  baseDir: string
): Promise<MotionSoundtrackFile | null> {
  if (!pageDeclaresSound(html, baseDir)) return Promise.resolve(null);
  const key = pageContentKey(html, baseDir);
  const cached = cache.get(key);
  if (cached) return cached.result;
  const entry: CacheEntry = { result: render(html, baseDir), bytes: 0 };
  cache.set(key, entry);
  entry.result.then(
    (file) => {
      entry.bytes = file?.wav.length ?? 0;
      evictOver(key);
    },
    () => {
      if (cache.get(key) === entry) cache.delete(key);
    }
  );
  return entry.result;
}

/** Tests: forget every soundtrack and scan. */
export function resetMotionSoundtracks(): void {
  cache.clear();
  soundScanCache.clear();
}
