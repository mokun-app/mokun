/**
 * The value readers every whiteboard normalizer shares: clamped numbers and
 * boxes, cut text, and ids.
 */

import { truncate } from "../utils/text-utils.js";
import { WHITEBOARD_LIMITS, type WhiteboardBox } from "./whiteboard-spec-types.js";

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function clampCoordinate(value: unknown, fallback = 0): number {
  return clampNumber(
    value,
    WHITEBOARD_LIMITS.coordinateMin,
    WHITEBOARD_LIMITS.coordinateMax,
    fallback
  );
}

export function truncateText(value: unknown, max: number): string {
  return typeof value === "string" ? truncate(value, max, "") : "";
}

let idCounter = 0;
export function assignId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function optionalTweakId(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : undefined;
}

export function coerceId(value: unknown, prefix: string): string {
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  return assignId(prefix);
}

/** Smallest width/height a box keeps: a size is never zero or negative. */
const MIN_BOX_SIZE = 1;

function clampSize(value: unknown, fallback: number): number {
  return clampNumber(
    value,
    MIN_BOX_SIZE,
    WHITEBOARD_LIMITS.coordinateMax,
    Math.max(MIN_BOX_SIZE, fallback)
  );
}

/** Clamp a box; missing fields keep `fallback` (so a partial box patches). */
export function normalizeBox(value: unknown, fallback: WhiteboardBox): WhiteboardBox {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    x: clampCoordinate(raw.x, fallback.x),
    y: clampCoordinate(raw.y, fallback.y),
    width: clampSize(raw.width, fallback.width),
    height: clampSize(raw.height, fallback.height)
  };
}
