/**
 * Whiteboard annotation normalization: tweaks, comments, votes and reactions.
 * Browser-safe: the editor core bundles this module.
 */

import { cutNotes, tweakCuts } from "./whiteboard-field-cuts.js";
import { clampNumber, coerceId, truncateText } from "./whiteboard-spec-values.js";
import { refId } from "./whiteboard-spec-connectors.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardComment,
  type WhiteboardTweak
} from "./whiteboard-spec-types.js";
import { normalizeWhiteboardColor, WHITEBOARD_DEFAULT_TEXT_COLOR } from "./whiteboard-colors.js";
import { isRecord } from "../utils/unknown-record.js";

import { truncate } from "../utils/text-utils.js";
function normalizeTweak(value: unknown, dropped: string[]): WhiteboardTweak | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.kind !== "color" && raw.kind !== "number") {
    dropped.push("tweak: unknown kind");
    return null;
  }
  const kind: "color" | "number" = raw.kind;
  dropped.push(...cutNotes("tweaks", tweakCuts(raw.label)));
  if (kind === "color") {
    return {
      id: coerceId(raw.id, "tweak"),
      label:
        typeof raw.label === "string" && raw.label.trim()
          ? truncate(raw.label.trim(), WHITEBOARD_LIMITS.tweakLabelChars, "")
          : "Color",
      kind,
      value: normalizeWhiteboardColor(raw.value, WHITEBOARD_DEFAULT_TEXT_COLOR)
    };
  }
  const min = typeof raw.min === "number" ? raw.min : 0;
  const max = typeof raw.max === "number" && raw.max > min ? raw.max : min + 100;
  return {
    id: coerceId(raw.id, "tweak"),
    label:
      typeof raw.label === "string" && raw.label.trim()
        ? truncate(raw.label.trim(), WHITEBOARD_LIMITS.tweakLabelChars, "")
        : "Value",
    kind,
    value: clampNumber(raw.value, min, max, min),
    min,
    max
  };
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function normalizeComments(value: unknown): WhiteboardComment[] {
  if (!Array.isArray(value)) return [];
  const out: WhiteboardComment[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const id = coerceId(entry.id, "cm");
    if (seen.has(id)) continue;
    seen.add(id);
    const rawAnchor = isRecord(entry.anchor) ? entry.anchor : entry;
    const anchor: WhiteboardComment["anchor"] = {};
    const elementId = refId(rawAnchor.elementId);
    const frameId = refId(rawAnchor.frameId);
    if (elementId) anchor.elementId = elementId;
    if (frameId) anchor.frameId = frameId;
    for (const key of ["fx", "fy"] as const) {
      const n = numberOrUndefined(rawAnchor[key]);
      if (n !== undefined) anchor[key] = Math.max(0, Math.min(1, n));
    }
    for (const key of ["x", "y"] as const) {
      const n = numberOrUndefined(rawAnchor[key]);
      if (n !== undefined)
        anchor[key] = clampNumber(
          n,
          WHITEBOARD_LIMITS.coordinateMin,
          WHITEBOARD_LIMITS.coordinateMax,
          0
        );
    }
    const createdAt =
      typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt))
        ? entry.createdAt
        : new Date().toISOString();
    out.push({
      id,
      anchor,
      text: truncateText(entry.text, WHITEBOARD_LIMITS.commentChars),
      author: entry.author === "mokun" ? "mokun" : "user",
      createdAt,
      ...(entry.resolved === true ? { resolved: true } : {}),
      ...(entry.excluded === true ? { excluded: true } : {}),
      ...(typeof entry.sentAt === "string" && !Number.isNaN(Date.parse(entry.sentAt))
        ? { sentAt: entry.sentAt }
        : {})
    });
  }
  return out;
}

/** Emoji reactions per existing item: short pictograph keys, positive counts, a few kinds each. */
export function normalizeReactions(
  value: unknown,
  ids: ReadonlySet<string>
): Record<string, Record<string, number>> {
  if (!isRecord(value)) return {};
  const out: Record<string, Record<string, number>> = {};
  for (const [id, tallies] of Object.entries(value)) {
    if (!ids.has(id) || !isRecord(tallies)) continue;
    const kept: Record<string, number> = {};
    for (const [emoji, count] of Object.entries(tallies)) {
      const n = typeof count === "number" ? Math.round(count) : Number.NaN;
      if (!emoji.trim() || emoji.length > 16 || /[<>&"'`]/.test(emoji) || !(n > 0)) continue;
      kept[emoji] = Math.min(99, n);
      if (Object.keys(kept).length >= WHITEBOARD_LIMITS.reactionKinds) break;
    }
    if (Object.keys(kept).length > 0) out[id] = kept;
  }
  return out;
}

export function normalizeVotes(value: unknown, ids: ReadonlySet<string>): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [id, count] of Object.entries(value)) {
    const n = typeof count === "number" ? Math.round(count) : Number.NaN;
    if (ids.has(id) && n > 0) out[id] = Math.min(99, n);
  }
  return out;
}

/** Tweaks with unique ids; a repeat is dropped and reported. */
export function normalizeTweaks(value: unknown, dropped: string[]): WhiteboardTweak[] {
  const tweaks: WhiteboardTweak[] = [];
  const seenTweakIds = new Set<string>();
  for (const tweakValue of Array.isArray(value) ? value : []) {
    const tweak = normalizeTweak(tweakValue, dropped);
    if (!tweak) continue;
    if (seenTweakIds.has(tweak.id)) {
      dropped.push(`tweak: duplicate id ${tweak.id}`);
      continue;
    }
    seenTweakIds.add(tweak.id);
    tweaks.push(tweak);
  }
  return tweaks;
}
