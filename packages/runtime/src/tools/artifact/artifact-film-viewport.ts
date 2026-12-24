/**
 * The viewport a film is shot at. The export, the film check and the contact sheet all film the page,
 * so they all take their size from here: the stage the page declares (read once, in the page as the
 * film sees it at time 0), else the default frame. `resolveVideoViewport` (`artifact-video.ts`) holds
 * the rule that turns a stage size into a frame; this module only reads the stage.
 */

import { LONG_RENDER_DEADLINE_MS } from "../browser-verify/render-page.js";
import { openFilmPage } from "./artifact-video-capture.js";
import { STAGE_HELPERS } from "./artifact-motion-probe.js";
import { resolveVideoViewport, VIDEO_DEFAULT_VIEWPORT } from "./artifact-video.js";
import type { DesignDevice } from "../../contracts/design-devices.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

/**
 * A canvas film is taken for the stage only when its drawing buffer is at least this share of the
 * default frame, so a small chart canvas on an ordinary page does not resize the video.
 * @provenance design
 */
const MIN_CANVAS_SHARE = 0.5;

/**
 * Runs in the page: `{ w, h }` of the stage in its own CSS px, or null when the page declares none.
 * Most explicit first — the `[data-mokun-stage]` element (its `data-width` / `data-height`, its
 * stylesheet px, the `--stage-w` / `--stage-h` properties, its laid-out size), else a
 * `data-width` / `data-height` element, the root properties, a canvas film, and last the probe's own
 * guess (`stageOf`: the largest fixed-size element that fills the viewport).
 */
export const FILM_STAGE_SCRIPT = `(() => {
  ${STAGE_HELPERS}
  const positive = (value) => { const n = Number.parseFloat(value); return Number.isFinite(n) && n > 0 ? n : 0; };
  const pair = (w, h) => (w && h ? { w, h } : null);
  const attrs = (el) => (el ? pair(positive(el.getAttribute("data-width")), positive(el.getAttribute("data-height"))) : null);
  const vars = () => {
    const style = getComputedStyle(document.documentElement);
    const px = (key) => { const m = /^\\s*([\\d.]+)px\\s*$/.exec(style.getPropertyValue(key)); return m ? positive(m[1]) : 0; };
    return pair(px("--stage-w"), px("--stage-h"));
  };
  const canvas = () => {
    let best = null;
    for (const c of document.querySelectorAll("canvas")) {
      if (c.width * c.height > (best ? best.width * best.height : 0)) best = c;
    }
    return best && best.width * best.height >= ${MIN_CANVAS_SHARE * VIDEO_DEFAULT_VIEWPORT.width * VIDEO_DEFAULT_VIEWPORT.height} ? { w: best.width, h: best.height } : null;
  };
  const marked = document.querySelector("[data-mokun-stage]");
  if (marked) {
    const laid = marked.offsetWidth > 0 && marked.offsetHeight > 0 ? { w: marked.offsetWidth, h: marked.offsetHeight } : null;
    return attrs(marked) || declaredPx(marked) || vars() || laid;
  }
  const guess = () => { const found = stageOf(); return found ? found.box.layout || found.box.declared : null; };
  return attrs(document.querySelector("[data-width][data-height]")) || vars() || canvas() || guess();
})()`;

/** The probe's `{ w, h }`; anything else (no stage, a malformed answer) reads as no stage. */
export function parseFilmStage(value: unknown): { w: number; h: number } | null {
  if (!isRecord(value)) return null;
  const { w, h } = value;
  return typeof w === "number" && typeof h === "number" && w > 0 && h > 0 ? { w, h } : null;
}

export interface FilmViewportInput {
  html: string;
  /** The page's folder: its scripts, styles and fonts load from here. */
  baseDir?: string;
  /** An explicit device view wins over the page's stage. */
  device?: DesignDevice;
  signal?: AbortSignal;
}

/**
 * The stage a page declares, measured on a first load at the default frame. The film itself is
 * loaded again at the chosen size, because a page lays itself out when it loads; a measurement taken
 * after resizing the same page would not be the page the film shows. Fails open: null on any error.
 */
export async function measureFilmStage(
  input: Omit<FilmViewportInput, "device">
): Promise<{ w: number; h: number } | null> {
  try {
    const { withArtifactPage } = await import("../browser-verify/render-export.js");
    const stage = await withArtifactPage(
      input.html,
      {
        ...VIDEO_DEFAULT_VIEWPORT,
        scale: 1,
        deadlineMs: LONG_RENDER_DEADLINE_MS,
        secureOrigin: true,
        ...(input.baseDir ? { baseDir: input.baseDir } : {})
      },
      async (page, load) => {
        const { cdp } = await openFilmPage(page, load);
        try {
          return parseFilmStage(await page.evaluate(FILM_STAGE_SCRIPT));
        } finally {
          await cdp.detach();
        }
      }
    );
    return stage ?? null;
  } catch (error) {
    if (input.signal?.aborted) throw error;
    noteSuppressedError("artifact-film-viewport.measure", error, "best-effort");
    return null;
  }
}

/** The viewport to film at: the device view if asked, else the page's stage, else the default. */
export async function resolveFilmViewport(
  input: FilmViewportInput
): Promise<{ width: number; height: number }> {
  if (input.device !== undefined) return resolveVideoViewport(input.device);
  return resolveVideoViewport(undefined, await measureFilmStage(input));
}
