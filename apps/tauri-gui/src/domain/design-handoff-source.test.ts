import { describe, expect, it } from "vitest";
import {
  handedOffField,
  handedOffLabel,
  handedOffPath,
  readHandedOffFrom
} from "./design-handoff-source.js";

describe("readHandedOffFrom", () => {
  it("reads the runtime's provenance and drops unknown fields", () => {
    expect(
      readHandedOffFrom({
        designProjectId: "d1",
        designName: "Pitch Deck",
        folderName: "Brand X",
        handedOffAt: 1_700_000_000_000,
        extra: true
      })
    ).toEqual({
      designProjectId: "d1",
      designName: "Pitch Deck",
      folderName: "Brand X",
      handedOffAt: 1_700_000_000_000
    });
  });

  it("needs a design to name", () => {
    expect(readHandedOffFrom({ designProjectId: "d1" })).toBeNull();
    expect(readHandedOffFrom({ designName: "Pitch Deck" })).toBeNull();
    expect(readHandedOffFrom(null)).toBeNull();
    expect(readHandedOffFrom("x")).toBeNull();
  });

  it("treats an empty folder name as a loose design", () => {
    expect(
      readHandedOffFrom({ designProjectId: "d1", designName: "Page", folderName: "" })
    ).toEqual({
      designProjectId: "d1",
      designName: "Page"
    });
  });
});

describe("handedOffLabel", () => {
  it("words 'From <folder> / <design>', and the design alone when it was loose", () => {
    const base = { designProjectId: "d1", designName: "Pitch Deck" };
    expect(handedOffPath({ ...base, folderName: "Brand X" })).toBe("Brand X / Pitch Deck");
    expect(handedOffLabel({ ...base, folderName: "Brand X" })).toBe("From Brand X / Pitch Deck");
    expect(handedOffLabel(base)).toBe("From Pitch Deck");
  });
});

describe("handedOffField", () => {
  it("spreads nothing for entries without provenance", () => {
    expect(handedOffField(undefined)).toEqual({});
    expect(handedOffField({ designProjectId: "d1", designName: "A" })).toEqual({
      handedOffFrom: { designProjectId: "d1", designName: "A" }
    });
  });
});
