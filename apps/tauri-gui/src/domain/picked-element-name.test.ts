import { describe, expect, it } from "vitest";
import { pickedElementName } from "./picked-element-name.js";

describe("pickedElementName", () => {
  it("names an element by the text it shows, whitespace collapsed", () => {
    expect(pickedElementName({ tag: "span", text: "  Welcome \n back " })).toBe("Welcome back");
  });

  it("prefers the accessible name over text and attributes", () => {
    expect(
      pickedElementName({ tag: "a", name: "Pricing", text: "x", attributes: { title: "t" } })
    ).toBe("Pricing");
    expect(pickedElementName({ tag: "img", attributes: { alt: "Team photo" } })).toBe("Team photo");
    expect(pickedElementName({ tag: "input", attributes: { placeholder: "Email" } })).toBe("Email");
  });

  it("clips shown text to 40 graphemes with an ellipsis", () => {
    const name = pickedElementName({ tag: "p", text: "👩‍👩‍👧‍👦".repeat(60) });
    expect([
      ...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)
    ]).toHaveLength(40);
    expect(name.endsWith("…")).toBe(true);
  });

  it("names an element that shows nothing by its kind, never its tag", () => {
    expect(pickedElementName({ tag: "svg" })).toBe("Image");
    expect(pickedElementName({ tag: "video", text: "  " })).toBe("Video");
    expect(pickedElementName({ tag: "textarea" })).toBe("Field");
    expect(pickedElementName({ tag: "div", role: "button" })).toBe("Button");
    expect(pickedElementName({ tag: "A" })).toBe("Link");
    expect(pickedElementName({ tag: "span" })).toBe("Element");
    expect(pickedElementName(null)).toBe("Element");
  });
});
