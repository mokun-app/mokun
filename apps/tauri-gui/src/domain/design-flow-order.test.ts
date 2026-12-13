import { describe, expect, it } from "vitest";

import { flowSequence, NO_FLOWS, type BoardFlows } from "./design-flow-order.js";

const flows: BoardFlows = {
  tiles: ["home", "about", "cart", "pay", "faq"],
  arrows: [
    { from: "home", to: "cart" },
    { from: "cart", to: "pay" },
    { from: "pay", to: "home" },
    { from: "about", to: "faq" }
  ]
};
const pages = ["faq", "about", "home", "cart", "pay", "hidden"];

describe("flowSequence", () => {
  it("starts at the given page and follows its arrows", () => {
    expect(flowSequence(flows, "home", pages).slice(0, 3)).toEqual(["home", "cart", "pay"]);
  });

  it("goes on at the next tile in reading order, and follows that tile's arrows", () => {
    expect(flowSequence(flows, "cart", pages)).toEqual([
      "cart",
      "pay",
      "home",
      "about",
      "faq",
      "hidden"
    ]);
  });

  it("without arrows it is the tile order, then pages the board lacks in listing order", () => {
    expect(flowSequence({ ...NO_FLOWS, tiles: ["pay", "home"] }, null, pages)).toEqual([
      "pay",
      "home",
      "faq",
      "about",
      "cart",
      "hidden"
    ]);
    expect(flowSequence(NO_FLOWS, "cart", pages)).toEqual([
      "cart",
      "faq",
      "about",
      "home",
      "pay",
      "hidden"
    ]);
  });

  it("only names pages the design has, each once", () => {
    const sequence = flowSequence(flows, "gone", ["home", "cart"]);
    expect(sequence).toEqual(["home", "cart"]);
  });
});
