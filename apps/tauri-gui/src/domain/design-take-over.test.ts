import { describe, expect, it } from "vitest";
import { readTakeOverPreview, readTakeOverResult } from "./design-take-over.js";

describe("readTakeOverPreview", () => {
  it("reads the changes with their sides and the exact counts", () => {
    const view = readTakeOverPreview({
      success: true,
      changes: [
        { id: "body[0]/p[1]", side: "theirs", action: "changed", tag: "p", text: "Tomatoes" },
        { id: "body[0]/button[0]", side: "both", action: "changed", tag: "button", text: "Join" },
        { id: "body[0]/h1[0]@removed", side: "ours", action: "removed", tag: "h1" }
      ],
      counts: { theirs: 1, ours: 1, both: 1 },
      conflicts: true,
      twoWay: false,
      upToDate: false,
      modifiedAtMs: 1234
    });
    expect(view?.changes.map((change) => [change.side, change.tag])).toEqual([
      ["theirs", "p"],
      ["both", "button"],
      ["ours", "h1"]
    ]);
    expect(view?.changes[0]).toMatchObject({ id: "body[0]/p[1]", text: "Tomatoes" });
    expect(view?.changes[2]).not.toHaveProperty("text");
    expect(view).toMatchObject({
      counts: { theirs: 1, ours: 1, both: 1 },
      conflicts: true,
      truncated: false,
      modifiedAtMs: 1234
    });
  });

  it("shows a side or action it does not know as a conflict to look at", () => {
    const view = readTakeOverPreview({
      success: true,
      changes: [{ id: "x", side: "newer", action: "morphed", tag: "p" }]
    });
    expect(view?.changes[0]).toMatchObject({ side: "both", action: "changed" });
    expect(view?.counts).toEqual({ theirs: 0, ours: 0, both: 1 });
    expect(view?.conflicts).toBe(true);
  });

  it("skips changes without an id and tolerates missing fields", () => {
    const view = readTakeOverPreview({ success: true, changes: [{ side: "theirs" }, 7, null] });
    expect(view).toMatchObject({
      changes: [],
      counts: { theirs: 0, ours: 0, both: 0 },
      conflicts: false,
      twoWay: false,
      upToDate: false
    });
  });

  it("answers null for a refusal or anything else", () => {
    expect(readTakeOverPreview({ success: false, code: "not_a_copy" })).toBeNull();
    expect(readTakeOverPreview(null)).toBeNull();
    expect(readTakeOverPreview("nope")).toBeNull();
  });
});

describe("readTakeOverResult", () => {
  it("reads whether the page was written and the variant", () => {
    expect(
      readTakeOverResult({
        success: true,
        written: true,
        modifiedAtMs: 9,
        variantRef: "artifacts/home/index-update.html"
      })
    ).toEqual({
      written: true,
      modifiedAtMs: 9,
      variantRef: "artifacts/home/index-update.html"
    });
    expect(readTakeOverResult({ success: true, written: false })).toEqual({ written: false });
    expect(readTakeOverResult({ success: true })).toEqual({ written: true });
  });

  it("answers null for a refusal", () => {
    expect(readTakeOverResult({ success: false, code: "stale" })).toBeNull();
  });
});
