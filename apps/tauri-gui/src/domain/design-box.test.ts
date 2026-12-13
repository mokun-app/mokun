import { describe, expect, it } from "vitest";
import {
  boxPixels,
  boxShorthand,
  boxSidesDiffer,
  boxValue,
  displayChoices,
  firstBoxPixels,
  parseBoxSides,
  withBoxSide
} from "./design-box.js";

describe("box values", () => {
  it("reads pixels and refuses units it cannot edit numerically", () => {
    expect(boxPixels("12px")).toBe(12);
    expect(boxPixels(" -4.5px ")).toBe(-4.5);
    expect(boxPixels("0")).toBe(0);
    expect(boxPixels("auto")).toBeNull();
    expect(boxPixels("2rem")).toBeNull();
    expect(boxPixels("calc(1px + 2px)")).toBeNull();
  });

  it("clamps and rounds what it writes", () => {
    expect(boxValue(12.3456)).toBe("12.35px");
    expect(boxValue(-5)).toBe("0px");
    expect(boxValue(-5, -999)).toBe("-5px");
    expect(boxValue(5000)).toBe("999px");
  });
});

describe("shorthand sides", () => {
  it("expands one to four values like CSS", () => {
    expect(parseBoxSides("8px")).toEqual({ top: "8px", right: "8px", bottom: "8px", left: "8px" });
    expect(parseBoxSides("12px 24px")).toEqual({
      top: "12px",
      right: "24px",
      bottom: "12px",
      left: "24px"
    });
    expect(parseBoxSides("1px 2px 3px")).toEqual({
      top: "1px",
      right: "2px",
      bottom: "3px",
      left: "2px"
    });
    expect(parseBoxSides("1px 2px 3px 4px")?.left).toBe("4px");
    expect(parseBoxSides("")).toBeNull();
    expect(parseBoxSides("1px 2px 3px 4px 5px")).toBeNull();
  });

  it("keeps a function's arguments together", () => {
    expect(parseBoxSides("calc(1px + 2px) 4px")?.top).toBe("calc(1px + 2px)");
  });

  it("writes the shortest equal shorthand", () => {
    expect(boxShorthand({ top: "1px", right: "1px", bottom: "1px", left: "1px" })).toBe("1px");
    expect(boxShorthand({ top: "1px", right: "2px", bottom: "1px", left: "2px" })).toBe("1px 2px");
    expect(boxShorthand({ top: "1px", right: "2px", bottom: "3px", left: "2px" })).toBe(
      "1px 2px 3px"
    );
    expect(boxShorthand({ top: "1px", right: "2px", bottom: "3px", left: "4px" })).toBe(
      "1px 2px 3px 4px"
    );
  });

  it("changes one side of a shorthand", () => {
    expect(withBoxSide("12px 24px", "top", "20px")).toBe("20px 24px 12px");
    expect(withBoxSide("", "left", "6px")).toBe("0px 0px 0px 6px");
    expect(boxSidesDiffer("12px 24px")).toBe(true);
    expect(boxSidesDiffer("8px")).toBe(false);
    expect(boxSidesDiffer("")).toBe(false);
  });

  it("reads the first value of a row / column gap", () => {
    expect(firstBoxPixels("16px 8px")).toBe(16);
    expect(firstBoxPixels("normal")).toBeNull();
    expect(firstBoxPixels("")).toBeNull();
  });
});

describe("displayChoices", () => {
  it("keeps a value the menu does not list, first", () => {
    expect(displayChoices("table")[0]).toBe("table");
    expect(displayChoices("flex")).not.toContain("none");
    expect(displayChoices("flex")).toEqual(displayChoices(""));
  });
});
