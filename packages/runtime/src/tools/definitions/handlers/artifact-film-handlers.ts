/**
 * `validate_artifact` on a page that moves: the film check (`artifact-motion-check.ts`) for a motion
 * design project, and with `at_seconds` one contact sheet of the page at those times, attached for
 * vision the way a verify screenshot is. Evidence only — the result keeps the verdict the static
 * check gave.
 */

import path from "node:path";

import type { ImageAttachment } from "../../../image/types.js";
import type { DesignOutputType } from "../../../contracts/design-output-type.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { composeFilmSheet } from "../../artifact/artifact-film-sheet.js";
import { checkMotionPage, formatMotionFindings } from "../../artifact/artifact-motion-check.js";
import { parseStageBox, stageSize } from "../../artifact/artifact-motion-geometry.js";
import { STAGE_BOX_SCRIPT } from "../../artifact/artifact-motion-probe.js";
import { captureArtifactStills } from "../../artifact/artifact-stills.js";
import { resolveFilmViewport } from "../../artifact/artifact-film-viewport.js";
import { isMotionOutputType } from "../../artifact/artifact-motion-detect.js";
import { saveToolScreenshot } from "../../browser-verify/verify-screenshots.js";
import { appendBrowserVerifyVisionMarker } from "../../browser-verify/verify-vision.js";
import { coerceLooseJsonValue } from "../../../agent/dialect/tool-arg-json.js";

/**
 * Times one sheet shows: a handful of tiles a vision turn can read.
 * @provenance cap
 */
export const MAX_SHEET_TIMES = 8;

export interface FilmEvidenceDeps {
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** False when the live model cannot see images: the sheet stays a file path. */
  visionAvailable?: boolean;
}

/** `at_seconds` as a list of non-negative seconds (an array or its JSON text); at most `MAX_SHEET_TIMES`. */
export function parseAtSeconds(value: unknown): number[] {
  const list: unknown = typeof value === "string" ? coerceLooseJsonValue(value) : value;
  const items: unknown[] = Array.isArray(list) ? list : typeof list === "number" ? [list] : [];
  return items
    .map((item) => (typeof item === "string" ? Number(item) : item))
    .filter(
      (item): item is number => typeof item === "number" && Number.isFinite(item) && item >= 0
    )
    .slice(0, MAX_SHEET_TIMES);
}

async function stillsSheet(
  html: string,
  baseDir: string,
  workspaceRoot: string,
  times: readonly number[],
  viewport: { width: number; height: number },
  deps: FilmEvidenceDeps
): Promise<{
  fields: Record<string, unknown>;
  vision: boolean;
  file?: string;
  at?: number[];
  /** The stage the tiles show, as `1920×1080`. */
  stage?: string;
}> {
  let sheet: Buffer | null = null;
  let film: Awaited<ReturnType<typeof captureArtifactStills>> = null;
  let stage: ReturnType<typeof parseStageBox> = null;
  try {
    film = await captureArtifactStills(html, {
      ...viewport,
      times,
      baseDir,
      probeScript: STAGE_BOX_SCRIPT
    });
    stage = film?.stills.map((still) => parseStageBox(still.probe)).find(Boolean) ?? null;
    sheet = film ? await composeFilmSheet(film.stills, viewport, stage) : null;
  } catch (error) {
    noteSuppressedError("artifact-film-handlers.stills", error, "best-effort");
    return { fields: { stills: { error: unknownErrorMessage(error) } }, vision: false };
  }
  if (!film || !sheet) {
    return {
      fields: { stills: { error: "the browser renderer is not available" } },
      vision: false
    };
  }
  // Where a verify screenshot lives (bounded, pruned): a follow-up `workspace_read` resolves it.
  const file = await saveToolScreenshot(workspaceRoot, sheet);
  const size = stage ? stageSize(stage) : null;
  const stageText = size ? `${Math.round(size.w)}×${Math.round(size.h)}` : undefined;
  return {
    fields: {
      stills: {
        at_seconds: film.stills.map((still) => still.at),
        film_seconds: film.seconds,
        ...(stageText ? { stage: stageText, tiles: "the stage" } : {})
      }
    },
    vision: deps.visionAvailable !== false,
    file,
    at: film.stills.map((still) => still.at),
    ...(stageText ? { stage: stageText } : {})
  };
}

/**
 * `result` (the static verdict) with the film evidence added: the motion check for a motion design
 * project, the contact sheet when `at_seconds` names times. A page with neither is returned as is.
 */
export async function withFilmEvidence(
  result: Record<string, unknown>,
  page: {
    abs: string;
    html: string;
    outputType: DesignOutputType | undefined;
    /** The chat's workspace: the contact sheet is written inside it. */
    workspaceRoot: string;
  },
  atSeconds: unknown,
  deps: FilmEvidenceDeps = {}
): Promise<string> {
  const times = parseAtSeconds(atSeconds);
  const motion = isMotionOutputType(page.outputType);
  if (!motion && times.length === 0) return JSON.stringify(result);
  const baseDir = path.dirname(page.abs);
  const extra: Record<string, unknown> = {};
  // Measured once: the film check and the sheet shoot the frame the export films.
  const viewport = await resolveFilmViewport({ html: page.html, baseDir });
  if (motion) {
    const check = await checkMotionPage({ html: page.html, baseDir, viewport });
    extra.film_check = check.findings.map(({ code, at, line }) => ({
      code,
      ...(at === undefined ? {} : { at_seconds: at }),
      message: line
    }));
    extra.message =
      check.findings.length > 0
        ? `Film check: ${formatMotionFindings(check.findings)}. Evidence from the page's frames and source; fix what affects the film.`
        : "Film check: nothing a machine can catch (empty first frame, frozen stretch, text cut off or overlapping, a picture that differs after scrubbing back, a CSS transform the timeline replaces, layout properties animated, clock or random in the source). Look at the frames yourself with at_seconds.";
  }
  let sheet: Awaited<ReturnType<typeof stillsSheet>> | null = null;
  if (times.length > 0) {
    sheet = await stillsSheet(page.html, baseDir, page.workspaceRoot, times, viewport, deps);
    Object.assign(extra, sheet.fields);
  }
  const json = JSON.stringify({ ...result, ...extra });
  if (!sheet?.file) return json;
  const withMarker = sheet.vision
    ? await appendBrowserVerifyVisionMarker(json, sheet.file, deps, {
        label: "Film contact sheet attached for vision",
        hint: `the frames at ${(sheet.at ?? times).join(", ")} s tiled in time order, each labelled with its time${sheet.stage ? `; stage ${sheet.stage}, tiles show the stage (positions in findings are stage pixels)` : ""}. The image is already in your context: look at it on the next turn, do not read the file.`
      })
    : json;
  if (withMarker !== json) return withMarker;
  return JSON.stringify({
    ...result,
    ...extra,
    sheet_path: path.relative(page.workspaceRoot, sheet.file)
  });
}
