/**
 * The agent's visible intent on the page (runtime `BrowserPaneState.agentIntent`):
 * what it is about to do and where, in the viewport CSS px that input and frames
 * use. Decoding, the mapping onto the displayed frame and the decision which
 * intents are still worth playing live here; drawing is `BrowserAgentCursor`.
 */

import type { FittedImage } from "./browser-pane.js";
import { isRecord } from "./is-record.js";

export type BrowserIntentVerb = "click" | "type" | "hover" | "drag" | "scroll" | "select";

/** An area of the viewport in CSS px; a point target has no size. */
export interface BrowserIntentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserAgentIntentView {
  seq: number;
  verb: BrowserIntentVerb;
  rect: BrowserIntentRect;
  /** `drag`: where the pointer is carried to. */
  to?: BrowserIntentRect;
  /** Only where the runtime knows the total (batch, Ablauf replay). */
  step?: { index: number; total: number };
  /** How old the intent was when the runtime built the state. */
  ageMs: number;
  tabId?: string;
}

const VERBS: readonly BrowserIntentVerb[] = ["click", "type", "hover", "drag", "scroll", "select"];

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readRect(value: unknown): BrowserIntentRect | null {
  if (!isRecord(value)) return null;
  const x = num(value.x);
  const y = num(value.y);
  if (x === null || y === null) return null;
  return {
    x,
    y,
    width: Math.max(0, num(value.width) ?? 0),
    height: Math.max(0, num(value.height) ?? 0)
  };
}

function readStep(value: unknown): { index: number; total: number } | null {
  if (!isRecord(value)) return null;
  const index = num(value.index);
  const total = num(value.total);
  return index !== null && total !== null && index >= 1 && total >= index ? { index, total } : null;
}

export function readAgentIntent(value: unknown): BrowserAgentIntentView | null {
  if (!isRecord(value)) return null;
  const seq = num(value.seq);
  const rect = readRect(value.rect);
  const verb = VERBS.find((candidate) => candidate === value.verb);
  if (seq === null || !rect || !verb) return null;
  const to = readRect(value.to);
  const step = readStep(value.step);
  return {
    seq,
    verb,
    rect,
    ...(to ? { to } : {}),
    ...(step ? { step } : {}),
    ageMs: Math.max(0, num(value.ageMs) ?? 0),
    ...(typeof value.tabId === "string" && value.tabId ? { tabId: value.tabId } : {})
  };
}

/** A viewport rect on the displayed frame, in page-area box px (the inverse of `toViewportPoint`, unrounded). */
export function intentToBox(
  rect: BrowserIntentRect,
  image: FittedImage,
  viewport: { width: number; height: number }
): BrowserIntentRect | null {
  if (image.width <= 0 || image.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return null;
  }
  const sx = image.width / viewport.width;
  const sy = image.height / viewport.height;
  return {
    x: image.left + rect.x * sx,
    y: image.top + rect.y * sy,
    width: rect.width * sx,
    height: rect.height * sy
  };
}

export const rectCenter = (rect: BrowserIntentRect): { x: number; y: number } => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2
});

/**
 * An intent older than this when it reaches the client is not played: the
 * action it announces has long happened.
 * @provenance design
 */
export const INTENT_STALE_MS = 2500;

/**
 * Plays each seq once and never one that is stale. The age is the runtime's
 * own (`ageMs`) plus the time since this client received the state, so a
 * skewed clock cannot matter.
 */
export function shouldPlayIntent(
  intent: BrowserAgentIntentView | undefined,
  lastPlayedSeq: number,
  receivedAt: number,
  now: number
): boolean {
  if (!intent || intent.seq <= lastPlayedSeq) return false;
  return intent.ageMs + Math.max(0, now - receivedAt) <= INTENT_STALE_MS;
}

/**
 * Glide time by travelled distance in box px: short hops stay quick, a
 * crossing of the page takes its time.
 * @provenance design
 */
export function glideMs(distance: number): number {
  return Math.round(Math.min(320, Math.max(180, 180 + distance * 0.18)));
}
