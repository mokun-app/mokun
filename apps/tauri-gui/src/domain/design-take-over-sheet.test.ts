import { describe, expect, it } from "vitest";
import { readTakeOverPreview } from "./design-take-over.js";
import {
  picksChanged,
  takeOverParams,
  takeOverSheetModel,
  withPick
} from "./design-take-over-sheet.js";

const FROM = "From the design “Pitch”";

function preview(extra: Record<string, unknown>) {
  const view = readTakeOverPreview({ success: true, ...extra });
  if (!view) throw new Error("preview refused");
  return view;
}

const conflict = {
  changes: [
    { id: "a", side: "theirs", action: "changed", tag: "p", text: "Tomatoes" },
    { id: "b", side: "both", action: "changed", tag: "h1", text: "Welcome" },
    { id: "c", side: "both", action: "removed", tag: "button" },
    { id: "d", side: "ours", action: "added", tag: "style", text: ".hero" }
  ],
  counts: { theirs: 1, ours: 1, both: 2 },
  conflicts: true,
  modifiedAtMs: 40
};

describe("takeOverSheetModel", () => {
  it("without conflicts offers Take over and Not now with the changes in plain words", () => {
    const model = takeOverSheetModel(
      preview({
        changes: [{ id: "a", side: "theirs", action: "changed", tag: "p" }],
        counts: { theirs: 3, ours: 0, both: 0 }
      }),
      FROM,
      {}
    );
    expect(model.title).toBe("Take over the newer version");
    expect(model.summary).toEqual(["3 changes in the newer version"]);
    expect(model.buttons.map((button) => button.label)).toEqual(["Take over", "Not now"]);
    expect(model.buttons[0]?.primary).toBe(true);
  });

  it("with conflicts asks which version to keep and offers the three answers", () => {
    const model = takeOverSheetModel(preview(conflict), FROM, {});
    expect(model.title).toBe("Which version do you want to keep?");
    expect(model.buttons.map((button) => [button.id, button.label])).toEqual([
      ["theirs", FROM],
      ["ours", "Yours"],
      ["both", "Keep both"],
      ["notNow", "Not now"]
    ]);
    expect(model.summary[0]).toBe("2 elements are different in both versions.");
    expect(model.note).toBe("What you choose becomes a new version. You can undo it.");
  });

  it("names each element in plain words with its action and side", () => {
    const rows = takeOverSheetModel(preview(conflict), FROM, {}).details;
    expect(rows.map((row) => [row.label, row.action, row.side, row.conflict])).toEqual([
      ["Text · Tomatoes", "Changed", "theirs", false],
      ["Heading · Welcome", "Changed", "both", true],
      ["Button", "Removed", "both", true],
      ["Style · .hero", "Added", "ours", false]
    ]);
  });

  it("says plainly that an old copy without a base leaves every difference to the user", () => {
    const model = takeOverSheetModel(
      preview({ ...conflict, counts: { theirs: 0, ours: 0, both: 2 }, twoWay: true }),
      FROM,
      {}
    );
    expect(model.summary).toContain(
      "This copy has no record of the original, so every difference is yours to decide."
    );
  });

  it("flipping a conflict turns the first button into the user's choices", () => {
    const view = preview(conflict);
    const picks = withPick({}, "b", "ours");
    expect(picksChanged(view, picks)).toBe(true);
    const model = takeOverSheetModel(view, FROM, picks);
    expect(model.buttons[0]?.label).toBe("Take over my choices");
    expect(model.details.find((row) => row.id === "b")?.pick).toBe("ours");
    const back = withPick(picks, "b", "theirs");
    expect(takeOverSheetModel(view, FROM, back).buttons[0]?.label).toBe(FROM);
  });

  it("an identical pair says so", () => {
    const model = takeOverSheetModel(preview({ upToDate: true }), FROM, {});
    expect(model.summary).toHaveLength(1);
    expect(model.details).toEqual([]);
  });
});

describe("takeOverParams", () => {
  it("sends the merge with each conflict's pick and the baseline time", () => {
    const view = preview(conflict);
    expect(takeOverParams("theirs", view, withPick({}, "c", "ours"), "p.html")).toEqual({
      ref: "p.html",
      choice: "theirs",
      resolutions: { b: "theirs", c: "ours" },
      expectedModifiedAtMs: 40
    });
  });

  it("Keep both and Yours send no resolutions; Not now sends nothing", () => {
    const view = preview(conflict);
    expect(takeOverParams("both", view, {}, "p.html")).toEqual({
      ref: "p.html",
      choice: "both",
      expectedModifiedAtMs: 40
    });
    expect(takeOverParams("ours", view, {}, "p.html")).toMatchObject({ choice: "ours" });
    expect(takeOverParams("notNow", view, {}, "p.html")).toBeNull();
  });

  it("Take over is the merge without resolutions", () => {
    const view = preview({ counts: { theirs: 1, ours: 0, both: 0 } });
    expect(takeOverParams("takeOver", view, {}, "p.html")).toEqual({
      ref: "p.html",
      choice: "theirs"
    });
  });
});
