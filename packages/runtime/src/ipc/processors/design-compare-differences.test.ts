import { describe, expect, it } from "vitest";

import { describeAt, listDifferences } from "./design-compare-differences.js";

describe("describeAt", () => {
  it("names an element role and a property in plain terms", () => {
    expect(describeAt("button background-color")).toEqual({
      subject: "button",
      property: "backgroundColor"
    });
    expect(describeAt("h2 font-size")).toEqual({ subject: "heading", property: "textSize" });
    expect(describeAt("paragraph padding-inline")).toEqual({
      subject: "text",
      property: "horizontalSpacing"
    });
    expect(describeAt("card border-radius")).toEqual({
      subject: "card",
      property: "cornerRadius"
    });
  });

  it("names the page-wide entries the verify core reports", () => {
    expect(describeAt("page accents")).toEqual({ subject: "page", property: "accentColor" });
    expect(describeAt("page spacing grid")).toEqual({ subject: "page", property: "spacingGrid" });
    expect(describeAt("page radii")).toEqual({ subject: "page", property: "cornerRadius" });
  });

  it("does not name an entry it does not know", () => {
    expect(describeAt("sidebar color")).toBeNull();
    expect(describeAt("button letter-spacing")).toBeNull();
    expect(describeAt("")).toBeNull();
  });
});

describe("listDifferences", () => {
  it("flattens the kinds, keeps each side's values and counts what it cannot name", () => {
    const listed = listDifferences(
      {
        color: [
          { at: "button background-color", target: "#0e7490", compare_to: "#7c3aed" },
          { at: "page text colors", target: "#1f2933", compare_to: "-" }
        ],
        radius: [{ at: "sidebar border-radius", target: "4px", compare_to: "12px" }]
      },
      2
    );
    expect(listed.differences).toEqual([
      {
        kind: "color",
        subject: "button",
        property: "backgroundColor",
        mockup: "#0e7490",
        app: "#7c3aed"
      },
      { kind: "color", subject: "page", property: "textColor", mockup: "#1f2933", app: "-" }
    ]);
    expect(listed.omitted).toBe(3);
  });
});
