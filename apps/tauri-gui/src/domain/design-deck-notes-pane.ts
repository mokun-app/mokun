/**
 * The speaker-notes pane under a deck page: its height (dragged, clamped to
 * the canvas column) and whether it shows are this client's presentation
 * and persist in its local storage. Pure and tolerant.
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "../application/storage.js";

/**
 * The shortest the pane gets, and the height it starts at.
 * @provenance design
 */
export const NOTES_MIN_HEIGHT = 72;
/**
 * @provenance design
 */
export const NOTES_DEFAULT_HEIGHT = 128;
export const NOTES_HEIGHT_KEY = "mokun.designNotesHeight";
export const NOTES_SHOWN_KEY = "mokun.designNotesShown";

/**
 * The tallest the pane gets: half of the canvas column, so the slide stays the main thing.
 * @provenance design
 */
const NOTES_MAX_SHARE = 0.5;

export function notesMaximumHeight(columnHeight: number): number {
  return Math.max(NOTES_MIN_HEIGHT, Math.floor(columnHeight * NOTES_MAX_SHARE));
}

export function clampNotesHeight(height: number, maximum: number): number {
  return Math.min(maximum, Math.max(NOTES_MIN_HEIGHT, Math.round(height)));
}

/** A drag upward grows the pane; `start` is the height when the drag began. */
export function dragNotesHeight(start: number, deltaY: number, maximum: number): number {
  return clampNotesHeight(start - deltaY, maximum);
}

export function readNotesHeight(storage: StorageLike | null = defaultStorage()): number {
  const stored = readStored<number>(storage, NOTES_HEIGHT_KEY);
  return typeof stored === "number" && Number.isFinite(stored) && stored > 0
    ? stored
    : NOTES_DEFAULT_HEIGHT;
}

export function writeNotesHeight(
  height: number,
  storage: StorageLike | null = defaultStorage()
): void {
  writeStored(storage, NOTES_HEIGHT_KEY, Math.round(height));
}

/** The pane shows unless the user hid it. */
export function readNotesShown(storage: StorageLike | null = defaultStorage()): boolean {
  return readStored<boolean>(storage, NOTES_SHOWN_KEY) !== false;
}

export function writeNotesShown(
  shown: boolean,
  storage: StorageLike | null = defaultStorage()
): void {
  writeStored(storage, NOTES_SHOWN_KEY, shown);
}

function readStored<T>(storage: StorageLike | null, key: string): T | null {
  try {
    return readJson<T>(storage, key);
  } catch {
    return null;
  }
}

function writeStored(storage: StorageLike | null, key: string, value: unknown): void {
  try {
    writeJson(storage, key, value);
  } catch {
    // Storage unavailable (private mode / quota): the choice stays session-only.
  }
}
