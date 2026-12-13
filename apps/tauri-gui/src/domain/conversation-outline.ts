/**
 * Conversation outline projection — runtime owner
 * `packages/runtime/src/agent/presentation/conversation-outline.ts`: chapter
 * dividers (`presentation.chapter` on a `mark_chapter` row), side-task chips
 * (`presentation.sideTask` on a `suggest_side_task` row) and the
 * `conversationOutline` scalar the floating table of contents lists. The
 * runtime decides the entries; this module only decodes them and lays out
 * the collapsed dash stack.
 */

import { isRecord } from "./is-record.js";

export interface ChapterView {
  title: string;
  summary?: string;
}

export type SideTaskStatus = "offered" | "started" | "dismissed";

export interface SideTaskView {
  title: string;
  summary: string;
  prompt: string;
  status: SideTaskStatus;
  sessionId?: string;
}

export interface OutlineEntryView {
  anchorMessageId: string;
  title: string;
  summary?: string;
  kind: "chapter" | "request";
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function readChapter(value: unknown): ChapterView | undefined {
  if (!isRecord(value)) return undefined;
  const title = nonEmpty(value.title);
  if (!title) return undefined;
  const summary = nonEmpty(value.summary);
  return summary ? { title, summary } : { title };
}

export function readSideTask(value: unknown): SideTaskView | undefined {
  if (!isRecord(value)) return undefined;
  const title = nonEmpty(value.title);
  if (!title) return undefined;
  const status: SideTaskStatus =
    value.status === "started" || value.status === "dismissed" ? value.status : "offered";
  const sessionId = nonEmpty(value.sessionId);
  return {
    title,
    summary: typeof value.summary === "string" ? value.summary : "",
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    status,
    ...(sessionId ? { sessionId } : {})
  };
}

/** Outline entries, or null when the runtime sends none (fewer than its minimum). */
export function readConversationOutline(value: unknown): OutlineEntryView[] | null {
  if (!isRecord(value) || !Array.isArray(value.entries)) return null;
  const entries: OutlineEntryView[] = [];
  for (const raw of value.entries) {
    if (!isRecord(raw)) continue;
    const anchorMessageId = nonEmpty(raw.anchorMessageId);
    const title = nonEmpty(raw.title);
    if (!anchorMessageId || !title) continue;
    const summary = nonEmpty(raw.summary);
    entries.push({
      anchorMessageId,
      title,
      kind: raw.kind === "chapter" ? "chapter" : "request",
      ...(summary ? { summary } : {})
    });
  }
  return entries.length > 0 ? entries : null;
}

export const OUTLINE_DASH = {
  height: 2,
  gapMax: 9,
  gapMin: 4,
  /** A dash at rest; chapters a step longer (Swift `restDashWidth` / `chapterDashWidth`). */
  requestWidth: 8,
  chapterWidth: 12,
  /** The dash at the lens focus (Swift `peakDashWidth`). */
  peakWidth: 24,
  /** Lens reach on each side: Gaussian σ in slots (Swift `lensSpread`). */
  lensSpread: 1.6,
  /** The strip ends its lines at this inset. */
  trailingInset: 8,
  /** Collapsed stack cap as a share of the transcript height. */
  maxHeightRatio: 0.4,
  /** Narrower transcripts show no outline. */
  minTranscriptWidth: 520
} as const;

export interface OutlineDashLayout {
  gap: number;
  /** Entry indices that get a dash (every n-th when the stack would overflow). */
  indices: number[];
}

/**
 * Collapsed stack geometry: shrink the gap first, then show every n-th
 * entry so the stack never exceeds `maxHeight`.
 */
export function outlineDashLayout(count: number, maxHeight: number): OutlineDashLayout {
  const { height, gapMax, gapMin } = OUTLINE_DASH;
  const all = Array.from({ length: Math.max(0, count) }, (_, index) => index);
  if (count <= 1) return { gap: gapMax, indices: all };
  const fitGap = Math.floor((maxHeight - count * height) / (count - 1));
  if (fitGap >= gapMin) return { gap: Math.min(gapMax, fitGap), indices: all };
  const slots = Math.max(1, Math.floor((maxHeight + gapMin) / (height + gapMin)));
  const step = Math.ceil(count / slots);
  return { gap: gapMin, indices: all.filter((index) => index % step === 0) };
}

/** The dash that stands for `current` (the shown index at or before it), or -1. */
export function outlineDashFor(indices: readonly number[], current: number): number {
  if (current < 0) return -1;
  let slot = -1;
  for (const index of indices) {
    if (index > current) break;
    slot = index;
  }
  return slot;
}

/** Top of the dash at `slot` (its position in `indices`) from the first dash. */
export function outlineDashOffset(slot: number, gap: number): number {
  return Math.max(0, slot) * (OUTLINE_DASH.height + gap);
}

/**
 * The lens (Swift `ConversationOutlinePolicy.lensEmphasis`): 1 at the focus,
 * falling smoothly to 0 over a few slots on each side — like the Dock's
 * magnification. `focus` is a fractional slot; null = no lens.
 */
export function outlineLensEmphasis(slot: number, focus: number | null): number {
  if (focus === null) return 0;
  const distance = slot - focus;
  const spread = OUTLINE_DASH.lensSpread;
  return Math.exp(-(distance * distance) / (2 * spread * spread));
}

/** Length of the dash at `slot`: its rest length grown toward the peak by the lens. */
export function outlineDashWidth(slot: number, focus: number | null, chapter: boolean): number {
  const rest = chapter ? OUTLINE_DASH.chapterWidth : OUTLINE_DASH.requestWidth;
  return rest + (OUTLINE_DASH.peakWidth - rest) * outlineLensEmphasis(slot, focus);
}

/** How long the lens stays up after the last scroll (Swift `lensLinger`). */
export const OUTLINE_LENS_LINGER_MS = 700;

/**
 * Tone of the dash at `slot` (Swift `dashTone`): the lens while it is up,
 * else only the current entry stands out — at rest the strip is small, even
 * dashes with the reader's place a little darker.
 */
export function outlineDashTone(slot: number, focus: number | null, currentSlot: number): number {
  if (focus !== null) return outlineLensEmphasis(slot, focus);
  return slot === currentSlot ? 1 : 0;
}

/** The fractional slot under a pointer `y` from the first dash's top, clamped to the strip. */
export function outlineFocusAt(y: number, gap: number, count: number): number | null {
  if (count <= 0) return null;
  const slot = (y - OUTLINE_DASH.height / 2) / (OUTLINE_DASH.height + gap);
  return Math.min(count - 1, Math.max(0, slot));
}

/**
 * The scroll-spy probe line as a share of the viewport height: `reading`
 * while reading, sliding linearly to `end` over the last viewport-height of
 * scroll so the closing sections (too short to reach the reading line) still
 * become current. Mac twin: `ConversationOutlinePolicy.probeRatio`.
 */
export const OUTLINE_PROBE = { reading: 0.3, end: 0.9 } as const;

export function outlineProbeRatio(distanceFromBottom: number, viewHeight: number): number {
  if (!(viewHeight > 0)) return OUTLINE_PROBE.reading;
  const approach = 1 - Math.min(1, Math.max(0, distanceFromBottom) / viewHeight);
  return OUTLINE_PROBE.reading + (OUTLINE_PROBE.end - OUTLINE_PROBE.reading) * approach;
}

/**
 * The current entry: the last anchor at or above the probe line
 * (`outlineProbeRatio`), i.e. the section being read; -1 when the reader is
 * above every anchor. `tops` are anchor offsets relative to the viewport's
 * top edge, in document order; null (not loaded — older than the window)
 * counts as above.
 */
export function currentOutlineIndex(
  tops: ReadonlyArray<number | null>,
  viewHeight: number,
  distanceFromBottom: number = Number.POSITIVE_INFINITY
): number {
  const probe = viewHeight * outlineProbeRatio(distanceFromBottom, viewHeight);
  let current = -1;
  for (let index = 0; index < tops.length; index += 1) {
    const top = tops[index];
    if (top !== null && top !== undefined && top > probe) break;
    current = index;
  }
  return current;
}

/**
 * A clicked entry. It stays the focused line while the jump scrolls in and
 * afterwards, even when the scroll probe settles on a neighbor (a short
 * entry, the transcript's end) — until the reader scrolls away.
 */
export interface OutlineSelection {
  index: number;
  at: number;
}

/** Scroll changes this soon (ms) after a click belong to the jump itself. */
export const OUTLINE_SELECTION_SETTLE_MS = 800;

/**
 * The selection after the scroll-derived entry changed to `derived`:
 * released once the probe reaches it or on a later (reader) scroll.
 */
export function outlineSelectionAfterScroll(
  selection: OutlineSelection | null,
  derived: number,
  now: number
): OutlineSelection | null {
  if (!selection || derived === selection.index) return null;
  return now - selection.at < OUTLINE_SELECTION_SETTLE_MS ? selection : null;
}
