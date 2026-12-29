import { describe, expect, it } from "vitest";
import {
  designElementKind,
  editGroups,
  isBold,
  toggledWeight,
  tokenLabel,
  tokenReference,
  tokenValueRef
} from "./design-edit-view.js";
import type { DesignEditTargetView } from "./design-edit.js";

const anchor = {
  selector: "h1",
  label: "Heading",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
};
const heading: DesignEditTargetView = {
  anchor,
  text: "Roadmap",
  style: { "font-size": "32px", color: "rgb(0, 0, 0)" }
};

describe("element kind and weight", () => {
  it("tells an element with text from a box", () => {
    expect(designElementKind(heading)).toBe("text");
    expect(designElementKind({})).toBe("box");
  });

  it("calls a pick with image facts an image, whatever else it carries", () => {
    const facts = { selector: "figure img", src: "images/cover.png", objectFit: "fill" };
    expect(designElementKind({ image: facts })).toBe("image");
    expect(designElementKind({ image: facts, text: "Caption" })).toBe("image");
  });

  it("reads bold from the keyword or a weight of 600 and up", () => {
    expect(isBold("bold")).toBe(true);
    expect(isBold("600")).toBe(true);
    expect(isBold("700")).toBe(true);
    expect(isBold("500")).toBe(false);
    expect(isBold("normal")).toBe(false);
    expect(isBold("")).toBe(false);
  });

  it("toggles to 700 when not bold and to 400 when bold", () => {
    expect(toggledWeight("400")).toBe("700");
    expect(toggledWeight("500")).toBe("700");
    expect(toggledWeight("600")).toBe("400");
    expect(toggledWeight("bold")).toBe("400");
  });
});

describe("tokens in style values", () => {
  it("reads a var() reference and writes one", () => {
    expect(tokenReference("var(--accent)")).toBe("--accent");
    expect(tokenReference(" var( --brand-2 ) ")).toBe("--brand-2");
    expect(tokenReference("#fff")).toBeNull();
    expect(tokenReference("var(--a, red)")).toBeNull();
    expect(tokenValueRef("--accent")).toBe("var(--accent)");
    expect(tokenLabel("--accent-strong")).toBe("accent strong");
  });
});

describe("the sections of an element kind", () => {
  it("gives text its text fields and a box none, both the same spacing and More", () => {
    expect(editGroups("text")).toEqual({
      image: [],
      text: ["size", "weight", "alignment"],
      color: ["color"],
      spacing: ["padding", "margin"],
      corners: ["radius"],
      more: ["gap", "layout"]
    });
    expect(editGroups("box")).toEqual({
      image: [],
      text: [],
      color: ["background"],
      spacing: ["padding", "margin"],
      corners: ["radius"],
      more: ["gap", "layout"]
    });
  });

  it("gives an image its three controls, no text and no color, then spacing and More as a box has", () => {
    expect(editGroups("image")).toEqual({
      image: ["replace", "fit", "alt"],
      text: [],
      color: [],
      spacing: ["padding", "margin"],
      corners: ["radius"],
      more: ["gap", "layout"]
    });
  });

  it("offers every control exactly once, whatever the kind", () => {
    for (const kind of ["text", "box", "image"] as const) {
      const groups = editGroups(kind);
      const all = [
        ...groups.image,
        ...groups.text,
        ...groups.color,
        ...groups.spacing,
        ...groups.corners,
        ...groups.more
      ];
      expect(new Set(all).size).toBe(all.length);
    }
  });
});
