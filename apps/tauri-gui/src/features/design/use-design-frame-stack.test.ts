import { describe, expect, it } from "vitest";

import { pairFor, swapped } from "./use-design-frame-stack.js";

describe("pairFor", () => {
  it("loads a new address under the shown one and keeps the one fading out", () => {
    expect(pairFor({ front: "a", incoming: null }, "b")).toEqual({
      front: "a",
      incoming: "b",
      leaving: null
    });
    expect(pairFor({ front: "b", incoming: null, leaving: "a" }, "c")).toEqual({
      front: "b",
      incoming: "c",
      leaving: "a"
    });
  });

  it("leaves the pair alone for the address it already wants, and waits while the old document still fades", () => {
    const pair = { front: "b", incoming: null, leaving: "a" };
    expect(pairFor(pair, "b")).toBe(pair);
    expect(pairFor(pair, "a")).toBe(pair);
  });

  it("drops everything when no address is wanted", () => {
    expect(pairFor({ front: "b", incoming: "c", leaving: "a" }, null)).toEqual({
      front: null,
      incoming: null,
      leaving: null
    });
  });
});

describe("swapped", () => {
  it("puts the loaded document in front and fades the old one out under it", () => {
    expect(swapped({ front: "a", incoming: "b" }, "b", true)).toEqual({
      front: "b",
      incoming: null,
      leaving: "a"
    });
  });

  it("drops the old document at once under reduced motion, and has nothing to fade on the first load", () => {
    expect(swapped({ front: "a", incoming: "b" }, "b", false).leaving).toBeNull();
    expect(swapped({ front: null, incoming: "a" }, "a", true)).toEqual({
      front: "a",
      incoming: null,
      leaving: null
    });
  });

  it("ignores a load of a document that is not the one waiting", () => {
    const pair = { front: "a", incoming: "c" };
    expect(swapped(pair, "b", true)).toBe(pair);
  });
});
