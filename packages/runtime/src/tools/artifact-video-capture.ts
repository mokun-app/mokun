/**
 * Deterministic frame capture of an HTML page for the video export
 * (`artifact-video.ts`), on the one Chromium render owner
 * (`browser-verify/render-export.ts` `withArtifactPage`).
 *
 * Time never flows on its own while a page is filmed, so frames are exact
 * whatever the machine's load:
 *  - script time (Date, performance.now, timers, requestAnimationFrame) is
 *    a virtual clock installed before the page's scripts and advanced frame
 *    by frame (Playwright's own clock jittered Date against performance.now
 *    by a millisecond between runs);
 *  - the document timeline (CSS animations / transitions, WAAPI) is frozen
 *    through CDP (`Animation.setPlaybackRate 0`), and every running
 *    animation is stepped by exactly one frame interval before each shot —
 *    an animation the page paused itself stays paused;
 *  - `Math.random` is a seeded PRNG, so particle fields repeat;
 *  - `<video>` elements that were playing are paused and seeked per frame;
 *  - a page that registered a timeline with the motion kit
 *    (`window.__mokunMotion`, `design-pack/parts/motion-kit.js`) is seeked to
 *    each frame's time, so a frame is exact however it is reached; its length
 *    is the film's length. The first frame waits for the fonts and images the
 *    page handed to `MokunMotion.ready`.
 * Frames land as PNG files in `outDir` (`frame-00000.png` …); the encoders
 * read them from there.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";

import type { CDPSession } from "playwright";

import { LONG_RENDER_DEADLINE_MS, type RenderPage } from "./browser-verify/render-page.js";
import { reportToolProgress } from "./tool-progress.js";
import { phrase } from "../agent/presentation/display-catalog/render-phrase.js";
import { withDeadline } from "../utils/deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Fixed wall-clock start (2026-01-01T00:00:00Z): `new Date()` prints the same in every run. */
const VIDEO_EPOCH_MS = Date.UTC(2026, 0, 1);

// @provenance contract the export wire documents "else 6" as the default duration
export const DEFAULT_VIDEO_DURATION_S = 6;
/**
 * Longest clip: a two-minute film, the length of a long launch film. The binding limit is the
 * frame count below, so the disk and time a film costs stay bounded at any frame rate.
 * @provenance cap
 */
export const MAX_VIDEO_DURATION_S = 120;
export const MIN_VIDEO_DURATION_S = 0.1;
/**
 * Frames one export may film: a minute at 60 fps, two at the 30 fps video default. Every frame is
 * a PNG file in the work folder until the encoder has read it, and the render owner's long-job
 * bound and the encoders' fixed time limits were sized for this many frames.
 * @provenance cap
 */
export const MAX_VIDEO_FRAMES = 3600;
/**
 * How long the capture waits for the fonts and images a page handed to `MokunMotion.ready` (local
 * files of one page). A promise that never settles is filmed past, with what has loaded.
 * @provenance design
 */
export const MOTION_READY_BOUND_MS = 15_000;

export function frameFileName(index: number): string {
  return `frame-${String(index).padStart(5, "0")}.png`;
}

/**
 * The page's clock, installed before its own scripts: virtual time that only
 * moves when the capture advances it. Date, performance.now, timers and
 * requestAnimationFrame read it; rAF fires on 60 Hz sub-steps of each video
 * frame (pages that count frames keep their speed at any fps). The shot
 * after an advance composites what the callbacks drew (canvas and WebGL
 * included — pinned by the frame-index test). Math.random is a seeded PRNG.
 */
const VIDEO_INIT_SCRIPT = `((epoch) => {
  let seed = 0x2f6b4e1d;
  Math.random = function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const state = { raf: false, media: new Set() };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  let frames = new Map();
  const RealDate = Date;
  function VirtualDate(...args) {
    if (!new.target) return new RealDate(epoch + Math.floor(now)).toString();
    return args.length ? new RealDate(...args) : new RealDate(epoch + Math.floor(now));
  }
  VirtualDate.prototype = RealDate.prototype;
  VirtualDate.now = () => epoch + Math.floor(now);
  VirtualDate.parse = RealDate.parse;
  VirtualDate.UTC = RealDate.UTC;
  window.Date = VirtualDate;
  performance.now = () => now;
  const schedule = (fn, ms, args, repeat) => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = nextId++;
    timers.set(id, { at: now + delay, fn, args, every: repeat ? Math.max(1, delay) : 0 });
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => schedule(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => schedule(fn, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (callback) => {
    state.raf = true;
    const id = nextId++;
    frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  const run = (fn, args) => {
    try {
      if (typeof fn === "function") fn(...args);
      else (0, eval)(String(fn));
    } catch (error) {
      reportError(error);
    }
  };
  const runTimersUntil = (target) => {
    for (let guard = 0; guard < 100000; guard += 1) {
      let pick = null;
      for (const [id, timer] of timers) {
        if (timer.at > target) continue;
        if (!pick || timer.at < pick.timer.at || (timer.at === pick.timer.at && id < pick.id)) pick = { id, timer };
      }
      if (!pick) break;
      now = Math.max(now, pick.timer.at);
      if (pick.timer.every) pick.timer.at += pick.timer.every;
      else timers.delete(pick.id);
      run(pick.timer.fn, pick.timer.args);
    }
    now = target;
  };
  const tick = (dt) => {
    runTimersUntil(now + dt);
    const due = frames;
    frames = new Map();
    for (const callback of due.values()) run(callback, [now]);
  };
  Object.defineProperty(window, "__mokunVideo", {
    value: Object.assign(state, {
      advance(dt) {
        const steps = Math.max(1, Math.ceil(dt / (1000 / 60) - 1e-9));
        for (let i = 0; i < steps; i += 1) tick(dt / steps);
      }
    })
  });
})`;

/** What the page says about its own length, read at time 0. */
const PROBE_SCRIPT = `(() => {
  const attr = (el) => (el && el.getAttribute("data-duration")) || null;
  const declared = attr(document.documentElement) || attr(document.body);
  let finiteMs = 0;
  let endless = false;
  for (const animation of document.getAnimations()) {
    const timing = animation.effect && animation.effect.getComputedTiming ? animation.effect.getComputedTiming() : null;
    const end = timing ? timing.endTime : null;
    const rate = Math.abs(animation.playbackRate) || 1;
    if (typeof end === "number" && Number.isFinite(end)) finiteMs = Math.max(finiteMs, end / rate);
    else endless = true;
  }
  const playing = [...document.querySelectorAll("video")].some((video) => !video.paused);
  const motion = window.__mokunMotion ? Number(window.__mokunMotion.duration) : NaN;
  return { declared, motion, finiteMs, endless: endless || playing || window.__mokunVideo.raf };
})()`;

/** One frame: the motion timeline (if any) jumps to the frame's time, then the virtual clock advances. */
export function frameAdvanceScript(timeMs: number, dtMs: number): string {
  return `(() => {
  const motion = window.__mokunMotion;
  if (motion && typeof motion.seek === "function") motion.seek(${timeMs / 1000});
  window.__mokunVideo.advance(${dtMs});
})()`;
}

/** Settle what a still would wait for: web fonts and image decoding (time-free promises). */
const SETTLE_SCRIPT = `(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
})()`;

/** The page's own readiness (`MokunMotion.ready` promises): time-free, true once all have settled. */
const MOTION_READY_SCRIPT = `(() => {
  const motion = window.__mokunMotion;
  return motion && typeof motion.whenReady === "function" ? motion.whenReady().then(() => true) : true;
})()`;

/**
 * Wait, bounded and from the host (the page's own timers are virtual), until the motion page's
 * fonts and images are ready. Fails open: false when the wait ran out or failed, never a throw.
 */
export async function settleMotionReady(
  page: { evaluate(script: string): Promise<unknown> },
  boundMs: number = MOTION_READY_BOUND_MS
): Promise<boolean> {
  try {
    return (await withDeadline(page.evaluate(MOTION_READY_SCRIPT), boundMs, false)) === true;
  } catch (error) {
    noteSuppressedError("artifact-video-capture:motion-ready", error, "best-effort");
    return false;
  }
}

/** Step every running animation and filmed video by `dt` ms of document time. */
export const STEP_SCRIPT = `(dt) => {
  for (const animation of document.getAnimations()) {
    if (animation.playState === "paused" || animation.currentTime === null) continue;
    animation.currentTime = animation.currentTime + dt * animation.playbackRate;
  }
  const state = window.__mokunVideo;
  for (const video of document.querySelectorAll("video")) {
    if (!state.media.has(video)) {
      if (video.paused) continue;
      video.pause();
      state.media.add(video);
    }
    let next = video.currentTime + dt / 1000;
    if (video.loop && video.duration > 0) next %= video.duration;
    video.currentTime = next;
  }
}`;

/** `data-duration` as seconds: "6", "6s", "1.5s", "6000ms"; null when absent or unreadable. */
export function parseDeclaredDuration(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(ms|s)?\s*$/i.exec(raw);
  if (!match) return null;
  const value = Number(match[1]) / (match[2]?.toLowerCase() === "ms" ? 1000 : 1);
  return value > 0 ? value : null;
}

export type VideoDurationSource = "request" | "declared" | "animations" | "default";

/**
 * The clip length: the request, else the registered motion timeline's
 * length, else the page's `data-duration`, else the longest finite animation
 * — unless something runs forever (an infinite animation, a
 * requestAnimationFrame loop, a playing video), which gets at least the
 * default. Capped to MAX_VIDEO_DURATION_S and, when the frame rate is known,
 * to MAX_VIDEO_FRAMES frames.
 */
export function resolveVideoDuration(input: {
  requested?: number;
  declared: number | null;
  /** Seconds of the page's motion timeline (`window.__mokunMotion`); wins over `declared`. */
  motion?: number | null;
  fps?: number;
  finiteMs: number;
  endless: boolean;
}): { seconds: number; source: VideoDurationSource } {
  const longest =
    input.fps !== undefined && input.fps > 0
      ? Math.min(MAX_VIDEO_DURATION_S, MAX_VIDEO_FRAMES / input.fps)
      : MAX_VIDEO_DURATION_S;
  const clamp = (seconds: number): number =>
    Math.min(longest, Math.max(MIN_VIDEO_DURATION_S, seconds));
  if (input.requested !== undefined && Number.isFinite(input.requested) && input.requested > 0) {
    return { seconds: clamp(input.requested), source: "request" };
  }
  const declared = input.motion ?? input.declared;
  if (declared !== null) return { seconds: clamp(declared), source: "declared" };
  const finite = input.finiteMs / 1000;
  if (finite > 0 && !input.endless) return { seconds: clamp(finite), source: "animations" };
  if (finite > DEFAULT_VIDEO_DURATION_S) return { seconds: clamp(finite), source: "animations" };
  return { seconds: DEFAULT_VIDEO_DURATION_S, source: "default" };
}

/** What the page says about its own length (`PROBE_SCRIPT`). */
export interface FilmProbe {
  declared: string | null;
  motion: number;
  finiteMs: number;
  endless: boolean;
}

/** The page on the frozen document timeline and virtual clock, loaded, settled and probed at time 0. */
export async function openFilmPage(
  page: RenderPage,
  load: () => Promise<void>
): Promise<{ cdp: CDPSession; probe: FilmProbe }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
  await page.addInitScript(`(${VIDEO_INIT_SCRIPT})(${VIDEO_EPOCH_MS})`);
  await load();
  await page.evaluate(SETTLE_SCRIPT);
  await settleMotionReady(page);
  return { cdp, probe: await page.evaluate<FilmProbe>(PROBE_SCRIPT) };
}

export function filmDuration(
  probe: FilmProbe,
  requested?: number,
  fps?: number
): { seconds: number; source: VideoDurationSource } {
  return resolveVideoDuration({
    ...(requested !== undefined ? { requested } : {}),
    ...(fps !== undefined ? { fps } : {}),
    declared: parseDeclaredDuration(probe.declared),
    motion: Number.isFinite(probe.motion) && probe.motion > 0 ? probe.motion : null,
    finiteMs: probe.finiteMs,
    endless: probe.endless
  });
}

/** Frame `index`'s time in whole ms — integer steps, so no float drift between runs. */
export function frameTimeMs(index: number, fps: number): number {
  return Math.round((index * 1000) / fps);
}

export interface VideoCaptureOptions {
  width: number;
  height: number;
  fps: number;
  /** Seconds; absent = from the page. */
  duration?: number;
  /** The page's folder (sibling CSS/JS/images). */
  baseDir?: string;
  outDir: string;
  signal?: AbortSignal;
}

export interface VideoCapture {
  frames: string[];
  width: number;
  height: number;
  fps: number;
  seconds: number;
  source: VideoDurationSource;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new Error("Video export cancelled");
}

/** Film `html` frame by frame into `outDir`. Null when Chromium is unavailable. */
export async function captureArtifactFrames(
  html: string,
  options: VideoCaptureOptions
): Promise<VideoCapture | null> {
  const { withArtifactPage } = await import("./browser-verify/render-export.js");
  return withArtifactPage(
    html,
    {
      width: options.width,
      height: options.height,
      scale: 1,
      deadlineMs: LONG_RENDER_DEADLINE_MS,
      // A navigation (not setContent), so the init script runs before the page's own.
      secureOrigin: true,
      ...(options.baseDir ? { baseDir: options.baseDir } : {})
    },
    async (page, load) => {
      const { cdp, probe } = await openFilmPage(page, load);
      const { seconds, source } = filmDuration(probe, options.duration, options.fps);
      const count = Math.max(1, Math.round(seconds * options.fps));
      const frames: string[] = [];
      for (let index = 0; index < count; index += 1) {
        throwIfAborted(options.signal);
        // Frame 0 runs what is due at time 0 (first rAF, zero timeouts), like a first paint.
        const dt =
          index === 0 ? 0 : frameTimeMs(index, options.fps) - frameTimeMs(index - 1, options.fps);
        if (dt > 0) await page.evaluate(`(${STEP_SCRIPT})(${dt})`);
        await page.evaluate(frameAdvanceScript(frameTimeMs(index, options.fps), dt));
        const file = path.join(options.outDir, frameFileName(index));
        // CDP directly: Playwright's screenshot adds caret/animation bookkeeping per call; the
        // speed-optimized PNG encoder is ~3× faster per frame and stays lossless.
        const shot = (await cdp.send("Page.captureScreenshot", {
          format: "png",
          optimizeForSpeed: true
        })) as { data: string };
        await writeFile(file, Buffer.from(shot.data, "base64"));
        frames.push(file);
        if (index % Math.max(1, Math.round(options.fps)) === 0) {
          reportToolProgress({
            activity: phrase("progress.filming_frame", { index: index + 1, count })
          });
        }
      }
      await cdp.detach();
      return {
        frames,
        width: options.width,
        height: options.height,
        fps: options.fps,
        seconds,
        source
      };
    }
  );
}
