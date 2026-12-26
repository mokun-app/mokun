/**
 * The motion check of a film page: what a machine can catch without watching it. Reported as
 * evidence after a write (`agent/orchestrator/chat-html-render-check.ts`) and by `validate_artifact`
 * — it never refuses a write or holds Done. The page is sampled at low resolution (about every half
 * second on the export's capture path), the frames and DOM boxes are read by the pure analyzers in
 * `artifact-motion-frames.ts`, and the source by `artifact-motion-source.ts`. Fails open: any error
 * is noted and the check reports nothing.
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { resolveFilmViewport } from "./artifact-film-viewport.js";
import { captureArtifactStills } from "./artifact-stills.js";
import {
  blankFirstFrame,
  deadStretches,
  motionSampleTimes,
  revisitTimes,
  scrubbedBackFindings,
  type FrameSample,
  type PictureEntry,
  type ReplacedTransform,
  type TextBox
} from "./artifact-motion-frames.js";
import {
  analyzeTextBoxes,
  replacedTransformFindings,
  stageDistortion
} from "./artifact-motion-layout.js";
import { parseStageBox } from "./artifact-motion-geometry.js";
import { PICTURE_STATE_SCRIPT, TEXT_BOXES_SCRIPT } from "./artifact-motion-probe.js";
import {
  scanMotionSource,
  type MotionFinding,
  type MotionPageSources
} from "./artifact-motion-source.js";
import { isLocalReference, pageReferences, resolveContainedReference } from "../page-references.js";
import { thirdPartyKindOfPath, thirdPartyKindOfText } from "../../workspace/third-party-source.js";

/** Thumbnail scale of a sampled frame: 1280 px wide becomes 128. @provenance design */
const THUMBNAIL_SCALE = 0.1;
/** Bytes read of one script or stylesheet. @provenance cap */
const MAX_SOURCE_BYTES = 1024 * 1024;
/** Findings the one-line report names before it counts the rest. @provenance cap */
export const MAX_REPORTED_MOTION_FINDINGS = 6;
const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const INLINE_STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;

function readLocal(file: string): string | null {
  try {
    if (!existsSync(file) || !statSync(file).isFile()) return null;
    return readFileSync(file, "utf8").slice(0, MAX_SOURCE_BYTES);
  } catch (error) {
    noteSuppressedError("artifact-motion-check.read", error, "best-effort");
    return null;
  }
}

/** The page's own scripts and styles: inline ones and local files beside it, minus vendored libraries. */
export function collectMotionSources(html: string, baseDir: string | undefined): MotionPageSources {
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const match of html.matchAll(INLINE_SCRIPT)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(match[1] ?? "")?.[1]?.toLowerCase();
    if (match[2]?.trim() && (!type || /javascript|module/.test(type))) scripts.push(match[2]);
  }
  for (const match of html.matchAll(INLINE_STYLE)) if (match[1]) styles.push(match[1]);
  if (baseDir && existsSync(baseDir)) {
    const root = realpathSync(baseDir);
    for (const { ref, kind } of pageReferences(html)) {
      if (kind === "asset" || !isLocalReference(ref) || thirdPartyKindOfPath(ref)) continue;
      const file = resolveContainedReference(ref, baseDir, root);
      const text = file ? readLocal(file) : null;
      if (text !== null && !thirdPartyKindOfText(ref, text))
        (kind === "script" ? scripts : styles).push(text);
    }
  }
  return { html, scripts, styles };
}

/** A picture-state list from the page; entries that are not one read as unknown (null). */
export function stateOf(value: unknown): PictureEntry[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) =>
    isRecord(entry) &&
    typeof entry.name === "string" &&
    typeof entry.opacity === "number" &&
    (entry.shown === "visible" || entry.shown === "hidden" || entry.shown === "none")
      ? { name: entry.name, shown: entry.shown, opacity: entry.opacity }
      : null
  );
}

/** The probe's `{ boxes, stage, viewport, replaced, state }`; anything else reads as an empty page. */
function probeOf(
  value: unknown
): Pick<FrameSample, "boxes" | "stage" | "viewport" | "replaced" | "state"> {
  if (!isRecord(value)) return { boxes: [] };
  const boxes = Array.isArray(value.boxes) ? value.boxes : [];
  const viewport = isRecord(value.viewport) ? value.viewport : null;
  return {
    boxes: boxes.filter(
      (box): box is TextBox => isRecord(box) && typeof box.key === "string" && isRecord(box.clip)
    ),
    stage: parseStageBox(value.stage),
    ...(Array.isArray(value.state) ? { state: stateOf(value.state) } : {}),
    ...(viewport && typeof viewport.w === "number" && typeof viewport.h === "number"
      ? { viewport: { w: viewport.w, h: viewport.h } }
      : {}),
    ...(Array.isArray(value.replaced)
      ? {
          replaced: value.replaced.filter(
            (entry): entry is ReplacedTransform =>
              isRecord(entry) && typeof entry.name === "string" && Array.isArray(entry.props)
          )
        }
      : {})
  };
}

async function grayOf(png: Buffer): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  const { data } = await sharp(png)
    .removeAlpha()
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new Uint8Array(data);
}

/** All findings for the format line, in the order a reader fixes them. */
export function orderMotionFindings(findings: readonly MotionFinding[]): MotionFinding[] {
  const rank = (finding: MotionFinding): number => (finding.at === undefined ? 1 : 0);
  return [...findings].sort((a, b) => rank(a) - rank(b) || (a.at ?? 0) - (b.at ?? 0));
}

/** `code at 2.5 s: line; …` — the findings as the report names them. */
export function formatMotionFindings(findings: readonly MotionFinding[]): string {
  const shown = findings
    .slice(0, MAX_REPORTED_MOTION_FINDINGS)
    .map(
      ({ code, at, line }) =>
        `${code}${at === undefined ? "" : ` at ${Number(at.toFixed(2))} s`}: ${line}`
    );
  const more = findings.length - shown.length;
  return `${shown.join("; ")}${more > 0 ? ` (+${more} more)` : ""}`;
}

export interface MotionCheckInput {
  html: string;
  /** The page's folder: its scripts, styles and fonts load from here. */
  baseDir?: string;
  /** The frame the film is shot at; measured from the page's stage when absent. */
  viewport?: { width: number; height: number };
  signal?: AbortSignal;
}

export interface MotionCheckResult {
  findings: MotionFinding[];
  /** Seconds the film runs (0 when it could not be sampled). */
  seconds: number;
  /** The frames were sampled; false = only the source was read. */
  sampled: boolean;
}

/** Frames and DOM boxes at low resolution; null when Chromium is unavailable. */
async function sampledFindings(
  input: MotionCheckInput
): Promise<{ findings: MotionFinding[]; seconds: number; hasTimeline: boolean } | null> {
  const viewport =
    input.viewport ??
    (await resolveFilmViewport({
      html: input.html,
      ...(input.baseDir ? { baseDir: input.baseDir } : {}),
      ...(input.signal ? { signal: input.signal } : {})
    }));
  const film = await captureArtifactStills(input.html, {
    ...viewport,
    scale: THUMBNAIL_SCALE,
    times: motionSampleTimes,
    probeScript: TEXT_BOXES_SCRIPT,
    revisit: {
      times: revisitTimes,
      probeScript: PICTURE_STATE_SCRIPT
    },
    ...(input.baseDir ? { baseDir: input.baseDir } : {}),
    ...(input.signal ? { signal: input.signal } : {})
  });
  if (!film) return null;
  const samples: FrameSample[] = [];
  for (const still of film.stills) {
    samples.push({ at: still.at, gray: await grayOf(still.png), ...probeOf(still.probe) });
  }
  const findings: MotionFinding[] = [];
  const blank = blankFirstFrame(samples[0]);
  if (blank) findings.push(blank);
  findings.push(...deadStretches(samples));
  const distorted = stageDistortion(samples);
  if (distorted) findings.push(distorted);
  findings.push(...analyzeTextBoxes(samples), ...replacedTransformFindings(samples));
  findings.push(
    ...scrubbedBackFindings(
      samples,
      film.revisited.map(({ at, probe }) => ({ at, state: stateOf(probe) }))
    )
  );
  return { findings, seconds: film.seconds, hasTimeline: film.hasTimeline };
}

/**
 * Check a film page: its sampled frames (when Chromium is there) and its source. Fails open — a
 * failure of either half is noted and that half reports nothing.
 */
export async function checkMotionPage(input: MotionCheckInput): Promise<MotionCheckResult> {
  let sampled: Awaited<ReturnType<typeof sampledFindings>> = null;
  try {
    sampled = await sampledFindings(input);
  } catch (error) {
    noteSuppressedError("artifact-motion-check.frames", error, "best-effort");
  }
  let source: MotionFinding[] = [];
  try {
    source = scanMotionSource(
      collectMotionSources(input.html, input.baseDir),
      sampled?.hasTimeline ?? false
    );
  } catch (error) {
    noteSuppressedError("artifact-motion-check.source", error, "best-effort");
  }
  return {
    findings: orderMotionFindings([...(sampled?.findings ?? []), ...source]),
    seconds: sampled?.seconds ?? 0,
    sampled: sampled !== null
  };
}
