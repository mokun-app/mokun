/**
 * Stills of an HTML page at chosen times (seconds), taken on the video export's capture path
 * (`artifact-video-capture.ts`): the same frozen document timeline and virtual clock, and a page that
 * registered a timeline with the motion kit is seeked to the exact time. No film is encoded and no
 * frame between two stills is shot — the clock walks to each time in coarse steps.
 */

import path from "node:path";

import { LONG_RENDER_DEADLINE_MS } from "./browser-verify/render-page.js";
import {
  filmDuration,
  frameAdvanceScript,
  MAX_VIDEO_DURATION_S,
  openFilmPage,
  STEP_SCRIPT
} from "./artifact-video-capture.js";

/**
 * Stills one call may take: a sheet the model reads is a handful; the motion check samples more
 * at a tiny size.
 * @provenance cap
 */
export const MAX_FILM_STILLS = 40;
/**
 * The virtual clock walks to a time in steps of this size, so timers and animations run in order
 * (one jump of seconds would fire them all at once).
 * @provenance design
 */
const CLOCK_CHUNK_MS = 500;

export interface FilmStillsOptions {
  width: number;
  height: number;
  /** Seconds into the film (or a function of the film's length); clamped to it, sorted, de-duplicated. */
  times: readonly number[] | ((seconds: number) => readonly number[]);
  /** Device-pixel scale of the shot (below 1 = a thumbnail from the browser itself). Default 1. */
  scale?: number;
  /** Evaluated in the page at each time; its JSON result comes back with the still. */
  probeScript?: string;
  /** After the last time: seek to the film's end, then back to these (a function of the shot times); needs a motion timeline. */
  revisit?: {
    times: (shot: readonly number[]) => readonly number[];
    probeScript: string;
  };
  baseDir?: string;
  signal?: AbortSignal;
}

export interface FilmStill {
  /** Seconds, after clamping. */
  at: number;
  png: Buffer;
  probe?: unknown;
}

export interface FilmStills {
  stills: FilmStill[];
  /** `revisit` probes, in the order the film was seeked back through them. */
  revisited: { at: number; probe: unknown }[];
  /** The film's length: the motion timeline's, else `data-duration`, else its animations'. */
  seconds: number;
  /** The page registered a timeline with `MokunMotion` (`window.__mokunMotion`). */
  hasTimeline: boolean;
}

/** Times as whole ms inside the film, ascending, without repeats. */
export function normalizeStillTimes(times: readonly number[], seconds: number): number[] {
  const longest = Math.min(seconds, MAX_VIDEO_DURATION_S);
  const ms = times
    .filter((time) => Number.isFinite(time))
    .map((time) => Math.round(Math.min(longest, Math.max(0, time)) * 1000));
  return [...new Set(ms)].sort((a, b) => a - b).slice(0, MAX_FILM_STILLS);
}

/** Shoot `html` at each time. Null when Chromium is unavailable. */
export async function captureArtifactStills(
  html: string,
  options: FilmStillsOptions
): Promise<FilmStills | null> {
  const { withArtifactPage } = await import("./browser-verify/render-export.js");
  const scale = options.scale ?? 1;
  return withArtifactPage(
    html,
    {
      width: options.width,
      height: options.height,
      scale: 1,
      deadlineMs: LONG_RENDER_DEADLINE_MS,
      secureOrigin: true,
      ...(options.baseDir ? { baseDir: path.resolve(options.baseDir) } : {})
    },
    async (page, load) => {
      const { cdp, probe } = await openFilmPage(page, load);
      const { seconds } = filmDuration(probe);
      const hasTimeline = Number.isFinite(probe.motion) && probe.motion > 0;
      const stills: FilmStill[] = [];
      let clockMs = 0;
      await page.evaluate(frameAdvanceScript(0, 0));
      for (const targetMs of normalizeStillTimes(
        typeof options.times === "function" ? options.times(seconds) : options.times,
        seconds
      )) {
        while (clockMs < targetMs) {
          if (options.signal?.aborted) throw new Error("Still capture cancelled");
          const dt = Math.min(CLOCK_CHUNK_MS, targetMs - clockMs);
          clockMs += dt;
          await page.evaluate(`(${STEP_SCRIPT})(${dt})`);
          await page.evaluate(frameAdvanceScript(clockMs, dt));
        }
        const shot = (await cdp.send("Page.captureScreenshot", {
          format: "png",
          ...(scale < 1
            ? { clip: { x: 0, y: 0, width: options.width, height: options.height, scale } }
            : { optimizeForSpeed: true })
        })) as { data: string };
        const still: FilmStill = { at: targetMs / 1000, png: Buffer.from(shot.data, "base64") };
        if (options.probeScript) still.probe = await page.evaluate(options.probeScript);
        stills.push(still);
      }
      const revisited: FilmStills["revisited"] = [];
      if (options.revisit && hasTimeline) {
        const back = normalizeStillTimes(
          options.revisit.times(stills.map((still) => still.at)),
          seconds
        ).reverse();
        await page.evaluate(`window.__mokunMotion.seek(${seconds})`);
        for (const ms of back) {
          await page.evaluate(`window.__mokunMotion.seek(${ms / 1000})`);
          revisited.push({
            at: ms / 1000,
            probe: await page.evaluate(options.revisit.probeScript)
          });
        }
      }
      await cdp.detach();
      return { stills, revisited, seconds, hasTimeline };
    }
  );
}
