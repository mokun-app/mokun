import { describe, expect, it } from "vitest";
import type { DesignPin } from "../../domain/design-catalog.js";
import { filmMarks, groupPins, pinStatus, workingPinIds } from "./design-comment-status.js";

const anchor = {
  selector: "h1",
  label: "Heading",
  rect: { x: 0, y: 0, width: 1, height: 1 },
  viewport: { width: 1, height: 1 }
};
const pin = (id: string, extra: Partial<DesignPin> = {}): DesignPin => ({
  id,
  anchor,
  text: id,
  author: "user",
  resolved: false,
  ...extra
});

describe("pinStatus", () => {
  it("derives the chip from sentAt, resolved and the run", () => {
    const pins = [
      pin("note"),
      pin("old", { sentAt: "2026-01-01T10:00:00Z" }),
      pin("new", { sentAt: "2026-01-01T11:00:00Z" }),
      pin("done", { resolved: true, sentAt: "2026-01-01T11:00:00Z" })
    ];
    const idle = workingPinIds(pins, false);
    expect(pins.map((entry) => pinStatus(entry, idle))).toEqual([
      "note",
      "sent",
      "sent",
      "resolved"
    ]);
    const running = workingPinIds(pins, true);
    expect(pins.map((entry) => pinStatus(entry, running))).toEqual([
      "note",
      "sent",
      "working",
      "resolved"
    ]);
  });
});

describe("groupPins", () => {
  it("numbers attached open pins only and counts the unsent", () => {
    const groups = groupPins(
      [pin("a"), pin("b", { sentAt: "t" }), pin("c"), pin("d", { resolved: true })],
      new Set(["a"])
    );
    expect(groups.open.map((entry) => entry.number)).toEqual([null, 1, 2]);
    expect(groups.done.map((entry) => entry.id)).toEqual(["d"]);
    expect(groups.unsent).toBe(2);
  });
});

describe("filmMarks", () => {
  it("lists open attached pins with a moment, numbered like the panel", () => {
    const marks = filmMarks(
      [
        pin("a", { at: 1 }),
        pin("b"),
        pin("c", { at: 4.5 }),
        pin("d", { at: 6, resolved: true }),
        pin("e", { at: 8 })
      ],
      new Set(["a"])
    );
    // "a" is detached (no number, no mark); "b" is the panel's 1, "c" its 2, "e" its 3.
    expect(marks).toEqual([
      { id: "c", n: 2, at: 4.5 },
      { id: "e", n: 3, at: 8 }
    ]);
  });
});
