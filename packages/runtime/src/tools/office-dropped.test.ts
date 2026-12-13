import { describe, expect, it } from "vitest";

import {
  capWithDropped,
  formatDroppedWarning,
  formatIgnoredWarning,
  officeFidelity
} from "./office-dropped.js";
import {
  applyIndexedPatch,
  appliedPatchReport,
  resolveOfficeMode,
  unappliedPatchNote
} from "./office-sidecar.js";

describe("office dropped reporting", () => {
  it("keeps items under the cap and names every omitted index", () => {
    const result = capWithDropped(["a", "b", "c", "d"], 2, "slide", "slide cap 2");
    expect(result.kept).toEqual(["a", "b"]);
    expect(result.dropped).toEqual([
      { index: 2, kind: "slide", reason: "slide cap 2" },
      { index: 3, kind: "slide", reason: "slide cap 2" }
    ]);
    expect(formatDroppedWarning(result.dropped)).toContain("OMITTED");
  });

  it("reports requested vs delivered without inventing a second shape", () => {
    expect(
      officeFidelity({ slides: 4 }, { slides: 2 }, [{ index: 2, kind: "slide", reason: "cap" }])
    ).toEqual({
      requested: { slides: 4 },
      delivered: { slides: 2 },
      dropped: [{ index: 2, kind: "slide", reason: "cap" }]
    });
  });
});

describe("office sidecar mutate", () => {
  it("resolves create as the default mode", () => {
    expect(resolveOfficeMode(undefined)).toBe("create");
    expect(resolveOfficeMode("append")).toBe("append");
    expect(resolveOfficeMode("patch")).toBe("patch");
    // No mode named, patch entries sent: the call can only mean a patch.
    expect(resolveOfficeMode(undefined, { patch: [{ index: 2, delete: true }] })).toBe("patch");
    expect(resolveOfficeMode(undefined, { patch: '[{"index":2,"delete":true}]' })).toBe("patch");
    expect(resolveOfficeMode(undefined, { patch: [] })).toBe("create");
    expect(resolveOfficeMode("create", { patch: [{ index: 0 }] })).toBe("create");
    const deck = { slides: [{ title: "Neue Öffnungszeiten" }], patch: [{ delete: true }] };
    expect(resolveOfficeMode(undefined, deck)).toBe("create");
    expect(unappliedPatchNote("create", deck)).toMatch(/^1 patch entry was not applied/);
    expect(unappliedPatchNote("patch", deck)).toBe("");
    expect(unappliedPatchNote("create", { slides: deck.slides })).toBe("");
  });

  it("names every applied patch by the item it hit, in index order", () => {
    const result = applyIndexedPatch(
      [{ title: "A" }, { title: "B" }, { title: "C" }],
      [
        { index: 2, delete: true },
        { index: 0, item: { title: "A2" } },
        { index: 1, insert: "after", item: { title: "New" } }
      ],
      "slide",
      (item) => item.title
    );
    expect(result.items.map((item) => item.title)).toEqual(["A2", "B", "New"]);
    expect(result.applied).toEqual([
      { index: 0, action: "replaced", preview: "A" },
      { index: 1, action: "inserted", preview: "New" },
      { index: 2, action: "deleted", preview: "C" }
    ]);
    expect(appliedPatchReport(result.applied, "slide").sentence).toBe(
      ' Changed (inventory index): replaced slide 0 "A"; inserted slide 1 "New"; deleted slide 2 "C".'
    );
    expect(appliedPatchReport([], "slide")).toEqual({ fields: {}, sentence: "" });
  });

  it("patches by index from the end so deletes do not shift later targets", () => {
    expect(
      applyIndexedPatch(
        ["a", "b", "c"],
        [
          { index: 1, item: "B" },
          { index: 0, delete: true }
        ],
        "block"
      ).items
    ).toEqual(["B", "c"]);
  });

  it("inserts before/after without replacing the target", () => {
    expect(
      applyIndexedPatch(["a", "c"], [{ index: 0, insert: "after", item: "b" }], "block").items
    ).toEqual(["a", "b", "c"]);
    expect(
      applyIndexedPatch(["b", "c"], [{ index: 0, insert: "before", item: "a" }], "block").items
    ).toEqual(["a", "b", "c"]);
  });

  it("merges a partial replacement into the item it replaces", () => {
    const slides = [{ title: "Markt", bullets: ["Wachstum 8 %"], notes: "n" }];
    expect(
      applyIndexedPatch(
        slides,
        [{ index: 0, item: { title: "Marktanalyse 2027" } as never }],
        "slide"
      ).items
    ).toEqual([{ title: "Marktanalyse 2027", bullets: ["Wachstum 8 %"], notes: "n" }]);
  });

  it("reports patches it cannot apply instead of skipping them", () => {
    const result = applyIndexedPatch(
      ["a", "b"],
      [{ index: 5, item: "x" }, { index: -1, delete: true }, { index: 1 }],
      "slide"
    );
    expect(result.items).toEqual(["a", "b"]);
    expect(result.dropped.map((item) => item.reason)).toEqual([
      'patch index 5 is past the last slide (inventory 0–1); use mode "append" to add at the end',
      "patch at index 1 carries no readable slide — nothing changed there",
      "patch 2 has no index — use inventory[].index (0–1)"
    ]);
  });
});

describe("office ignored extras", () => {
  it("names unused keys without telling the model to append", () => {
    const warning = formatIgnoredWarning([
      { index: 2, keys: ["figureList", "table"], reason: "block type is paragraph" }
    ]);
    expect(warning).toContain("ignored figureList/table");
    expect(warning).not.toMatch(/OMITTED/);
  });

  it("can name slides instead of blocks", () => {
    const warning = formatIgnoredWarning(
      [{ index: 0, keys: ["table"], reason: "slide layout is bullets" }],
      {
        unit: "slide",
        hint: "One layout per slide — put table/quote/columns/image on their own slides."
      }
    );
    expect(warning).toContain("slide[0] ignored table");
    expect(warning).toContain("One layout per slide");
  });
});
