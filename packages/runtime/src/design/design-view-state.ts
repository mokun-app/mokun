/**
 * What a design viewer shows when the user sends something from it — the
 * version of the page (a `listDesignPageVersions` run), the deck slide, the
 * film's time and scene, the device preset. It rides on the page reference of
 * a pick and of a preview request (the one attachment registry), so "this",
 * "slide 4" and "on mobile" resolve without the user explaining. Client facts
 * are untrusted: every field is validated and clipped here; a missing field
 * says nothing.
 */

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { isRecord } from "../utils/unknown-record.js";

export interface DesignViewState {
  /** Run id of the page version on screen; absent for the live page. */
  version?: string;
  /** The deck slide on screen: zero-based `index`, the deck's `total`, the slide's heading. */
  slide?: { index: number; total?: number; title?: string };
  /** A motion page's film: seconds into it and the scene that time falls in. */
  motion?: { time: number; scene?: string };
  /** The device preset the preview is framed as; `width` × `height` in CSS px. */
  device?: { name: string; width?: number; height?: number };
}

/**
 * Longest text a view field keeps (Latin-character equivalents).
 * @provenance cap
 */
const VIEW_TEXT_CHARS = 80;

function line(value: unknown): string {
  if (typeof value !== "string") return "";
  const flat = value.replace(/[\s`]+/g, " ").trim();
  return flat.slice(0, latinEquivalentCutIndex(flat, VIEW_TEXT_CHARS)).trim();
}

function count(value: unknown, floor: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= floor
    ? Math.trunc(value)
    : undefined;
}

/** The view a client sent, or null when no field survives validation. */
export function parseDesignViewState(raw: unknown): DesignViewState | null {
  if (!isRecord(raw)) return null;
  const version = line(raw.version);
  const view: DesignViewState = version ? { version } : {};
  if (isRecord(raw.slide)) {
    const index = count(raw.slide.index, 0);
    if (index !== undefined) {
      const total = count(raw.slide.total, 1);
      const title = line(raw.slide.title);
      view.slide = { index, ...(total ? { total } : {}), ...(title ? { title } : {}) };
    }
  }
  if (isRecord(raw.motion)) {
    const { time } = raw.motion;
    if (typeof time === "number" && Number.isFinite(time) && time >= 0) {
      const scene = line(raw.motion.scene);
      view.motion = { time: Math.round(time * 100) / 100, ...(scene ? { scene } : {}) };
    }
  }
  if (isRecord(raw.device)) {
    const name = line(raw.device.name);
    if (name) {
      const width = count(raw.device.width, 1);
      const height = count(raw.device.height, 1);
      view.device = { name, ...(width && height ? { width, height } : {}) };
    }
  }
  return Object.keys(view).length > 0 ? view : null;
}

/**
 * One compact phrase for the page line of a reference, e.g.
 * `slide 4 of 9 “Pricing” — iPhone 15 (393×852) — version of run r-17`; empty without a view.
 */
export function formatDesignViewState(view: DesignViewState | null | undefined): string {
  if (!view) return "";
  const parts: string[] = [];
  if (view.slide) {
    const { index, total, title } = view.slide;
    parts.push(`slide ${index + 1}${total ? ` of ${total}` : ""}${title ? ` “${title}”` : ""}`);
  }
  if (view.motion) {
    const { time, scene } = view.motion;
    parts.push(`film at ${time} s${scene ? `, scene ${scene}` : ""}`);
  }
  if (view.device) {
    const { name, width, height } = view.device;
    parts.push(`${name}${width && height ? ` (${width}×${height})` : ""}`);
  }
  if (view.version) parts.push(`version of run ${view.version}`);
  return parts.join(" — ");
}
