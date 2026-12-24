import { describe, expect, it } from "vitest";

import { cssGradientAngle, ooxmlGradientAngle } from "../../design/design-system-office-palette.js";
import { DECK_TEXT_GRADIENT_SOURCE, type DeckTextGradient } from "./deck-text-gradient.js";

type Parse = (css: string, boxW?: number, boxH?: number) => DeckTextGradient | null;

/** The page script's parser, evaluated outside a page. */
const parse = new Function(`${DECK_TEXT_GRADIENT_SOURCE}; return parseLinearGradient;`)() as Parse;

describe("parseLinearGradient (computed text gradients)", () => {
  it("reads an angle with percent stops and rgb colors", () => {
    expect(parse("linear-gradient(135deg, rgb(255, 107, 107) 0%, rgb(255, 159, 28) 100%)")).toEqual(
      {
        angle: 135,
        stops: [
          { pos: 0, color: "FF6B6B", alpha: 1 },
          { pos: 100, color: "FF9F1C", alpha: 1 }
        ]
      }
    );
  });

  it("takes alpha from rgba stops and spreads stops that state no position", () => {
    expect(
      parse(
        "linear-gradient(rgba(10, 20, 30, 0.5), rgb(0, 0, 0), rgb(255, 255, 255) 90%, rgb(1, 2, 3))"
      )
    ).toEqual({
      angle: 180,
      stops: [
        { pos: 0, color: "0A141E", alpha: 0.5 },
        { pos: 45, color: "000000", alpha: 1 },
        { pos: 90, color: "FFFFFF", alpha: 1 },
        { pos: 100, color: "010203", alpha: 1 }
      ]
    });
  });

  it("reads side keywords as angles, corners from the box", () => {
    const stops = "rgb(0, 0, 0), rgb(255, 255, 255)";
    expect(parse(`linear-gradient(to right, ${stops})`)!.angle).toBe(90);
    expect(parse(`linear-gradient(to top, ${stops})`)!.angle).toBe(0);
    expect(parse(`linear-gradient(to left, ${stops})`)!.angle).toBe(270);
    expect(parse(`linear-gradient(to bottom, ${stops})`)!.angle).toBe(180);
    expect(parse(`linear-gradient(to right top, ${stops})`, 100, 100)!.angle).toBe(45);
    expect(parse(`linear-gradient(to bottom left, ${stops})`, 100, 100)!.angle).toBe(225);
    // a wide box: the line is perpendicular to the diagonal, so it leans towards the short side
    expect(parse(`linear-gradient(to top right, ${stops})`, 200, 100)!.angle).toBeCloseTo(
      26.565,
      2
    );
    expect(parse(`linear-gradient(0.25turn, ${stops})`)!.angle).toBe(90);
    expect(parse(`linear-gradient(-90deg, ${stops})`)!.angle).toBe(270);
  });

  it("makes a color with two positions two stops", () => {
    expect(
      parse(
        "linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255) 40% 60%, rgb(0, 128, 0))"
      )!.stops.map((stop) => [stop.color, stop.pos])
    ).toEqual([
      ["FF0000", 0],
      ["0000FF", 40],
      ["0000FF", 60],
      ["008000", 100]
    ]);
  });

  it("gives up on what a linear text fill cannot say", () => {
    for (const css of [
      "",
      "none",
      "radial-gradient(rgb(255, 0, 0), rgb(0, 0, 255))",
      "repeating-linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255) 20px)",
      "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255)), linear-gradient(rgb(0, 128, 0), rgb(255, 255, 0))",
      "linear-gradient(rgb(255, 0, 0))",
      "linear-gradient(in oklch, rgb(255, 0, 0), rgb(0, 0, 255))",
      "linear-gradient(90deg, oklch(0.7 0.2 30), color(srgb 0.5 0 0.5))",
      "linear-gradient(90deg, rgb(255, 0, 0) 10px, rgb(0, 0, 255) 200px)",
      "linear-gradient(90deg, rgb(255, 0, 0), 30%, rgb(0, 0, 255))",
      "linear-gradient(90deg, rgb(255, 0, 0) -10%, rgb(0, 0, 255))",
      "linear-gradient(to sideways, rgb(255, 0, 0), rgb(0, 0, 255))",
      "linear-gradient(to left right, rgb(255, 0, 0), rgb(0, 0, 255))"
    ]) {
      expect(parse(css), css).toBeNull();
    }
  });
});

describe("gradient angles", () => {
  it("converts both ways in one place", () => {
    for (const ooxml of [0, 45, 90, 180, 270, 315]) {
      expect(ooxmlGradientAngle(cssGradientAngle(ooxml))).toBe(ooxml);
    }
    expect(ooxmlGradientAngle(90)).toBe(0);
    expect(ooxmlGradientAngle(180)).toBe(90);
    expect(ooxmlGradientAngle(0)).toBe(270);
    expect(ooxmlGradientAngle(45)).toBe(315);
  });
});
