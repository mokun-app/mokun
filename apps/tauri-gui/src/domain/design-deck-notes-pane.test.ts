import { describe, expect, it } from "vitest";
import {
  NOTES_DEFAULT_HEIGHT,
  NOTES_HEIGHT_KEY,
  NOTES_MIN_HEIGHT,
  NOTES_SHOWN_KEY,
  clampNotesHeight,
  dragNotesHeight,
  notesMaximumHeight,
  readNotesHeight,
  readNotesShown,
  writeNotesHeight,
  writeNotesShown
} from "./design-deck-notes-pane.js";

function memory(): Parameters<typeof readNotesShown>[0] & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

describe("notes pane height", () => {
  it("is half the column at most and never below the floor", () => {
    expect(notesMaximumHeight(800)).toBe(400);
    expect(notesMaximumHeight(60)).toBe(NOTES_MIN_HEIGHT);
  });

  it("clamps and grows with an upward drag", () => {
    expect(clampNotesHeight(10, 300)).toBe(NOTES_MIN_HEIGHT);
    expect(clampNotesHeight(900, 300)).toBe(300);
    expect(dragNotesHeight(128, -40, 300)).toBe(128 + 40);
    expect(dragNotesHeight(128, 400, 300)).toBe(NOTES_MIN_HEIGHT);
  });

  it("persists, falling back to the default for nothing or junk", () => {
    const storage = memory();
    expect(readNotesHeight(storage)).toBe(NOTES_DEFAULT_HEIGHT);
    writeNotesHeight(201.4, storage);
    expect(readNotesHeight(storage)).toBe(201);
    storage.data.set(NOTES_HEIGHT_KEY, "nope");
    expect(readNotesHeight(storage)).toBe(NOTES_DEFAULT_HEIGHT);
    expect(readNotesHeight(null)).toBe(NOTES_DEFAULT_HEIGHT);
  });
});

describe("notes pane visibility", () => {
  it("shows by default and remembers a hide", () => {
    const storage = memory();
    expect(readNotesShown(storage)).toBe(true);
    writeNotesShown(false, storage);
    expect(storage.data.get(NOTES_SHOWN_KEY)).toBe("false");
    expect(readNotesShown(storage)).toBe(false);
    writeNotesShown(true, storage);
    expect(readNotesShown(storage)).toBe(true);
    expect(readNotesShown(null)).toBe(true);
  });
});
