import { describe, expect, it } from "vitest";
import { layoutKey, resolveBar, widthForField } from "./ui-bars.js";

const keyAt = (width: number) => layoutKey(resolveBar("design.preview", width, []));

describe("widthForField", () => {
  it("resolves at the bar's own width while no layout is known", () => {
    expect(widthForField("design.preview", 964, [], new Map(), 160)).toBe(964);
  });

  it("keeps the widest layout that leaves the field its minimum", () => {
    const besides = new Map([[keyAt(1200), 700]]);
    expect(widthForField("design.preview", 1200, [], besides, 160)).toBe(1200);
  });

  it("folds to the next layout when the labeled one would squeeze the field", () => {
    // At 964 px the labeled modes leave the field 116 px (measured on WebKitGTK).
    const besides = new Map([[keyAt(964), 848]]);
    expect(widthForField("design.preview", 964, [], besides, 160)).toBe(959);
    besides.set(keyAt(959), 650);
    expect(widthForField("design.preview", 964, [], besides, 160)).toBe(959);
  });

  it("takes the narrowest layout when none leaves the minimum", () => {
    const besides = new Map<string, number>();
    for (const width of [700, 699, 639, 559]) besides.set(keyAt(width), 690);
    expect(widthForField("design.preview", 700, [], besides, 160)).toBe(559);
  });
});
