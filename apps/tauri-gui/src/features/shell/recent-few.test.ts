import { describe, expect, it } from "vitest";
import { recentFew } from "./recent-few.js";

const entry = (name: string, at: number) => ({ name, at });
const names = (items: Array<{ name: string }>): string[] => items.map((item) => item.name);

describe("recentFew", () => {
  const items = [
    entry("a", 10),
    entry("b", 60),
    entry("c", 30),
    entry("d", 50),
    entry("e", 20),
    entry("f", 40),
    entry("g", 70)
  ];

  it("lists the five most recent, newest first", () => {
    const shown = recentFew(
      items,
      (item) => item.at,
      () => false
    );
    expect(names(shown)).toEqual(["g", "b", "d", "f", "c"]);
  });

  it("keeps an older active entry by giving it the last place", () => {
    const shown = recentFew(
      items,
      (item) => item.at,
      (item) => item.name === "a"
    );
    expect(names(shown)).toEqual(["g", "b", "d", "f", "a"]);
  });

  it("leaves a short list whole and honours another limit", () => {
    expect(
      names(
        recentFew(
          items.slice(0, 2),
          (item) => item.at,
          () => false
        )
      )
    ).toEqual(["b", "a"]);
    expect(
      names(
        recentFew(
          items,
          (item) => item.at,
          () => false,
          2
        )
      )
    ).toEqual(["g", "b"]);
  });
});
