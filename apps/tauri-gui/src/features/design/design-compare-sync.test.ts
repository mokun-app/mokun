import { describe, expect, it, vi } from "vitest";

import { createCompareSync } from "./design-compare-sync.js";

const top = { type: "scrollTo", share: 0 };

function pair() {
  const sync = createCompareSync();
  const a = vi.fn();
  const b = vi.fn();
  sync.attach("a", a);
  sync.attach("b", b);
  sync.ready("a");
  sync.ready("b");
  // Each page is told where it stands as it comes up.
  expect([a.mock.calls, b.mock.calls]).toEqual([[[top]], [[top]]]);
  a.mockClear();
  b.mockClear();
  return { sync, a, b };
}

const goto = (index: number) => ({ type: "deckGo", command: "goto", index });

describe("compare view: two pages in step", () => {
  it("sends the other page the same share of its height, never back to the one that moved", () => {
    const { sync, a, b } = pair();
    sync.scrolled("a", 0.4);
    expect(b.mock.calls).toEqual([[{ type: "scrollTo", share: 0.4 }]]);
    expect(a).not.toHaveBeenCalled();
  });

  it("leaves the other page alone when the moved one cannot scroll", () => {
    const { sync, a, b } = pair();
    sync.scrolled("a", undefined);
    expect([a.mock.calls, b.mock.calls]).toEqual([[], []]);
  });

  it("puts a page that loaded again (changed on disk) where the other one is", () => {
    const { sync, b } = pair();
    sync.scrolled("a", 0.7);
    b.mockClear();
    sync.ready("b");
    expect(b.mock.calls).toEqual([[{ type: "scrollTo", share: 0.7 }]]);
  });

  it("moves both decks to the same slide and ignores the answer", () => {
    const { sync, a, b } = pair();
    sync.deck("a", 0, 7);
    sync.deck("b", 0, 7);
    sync.deck("a", 1, 7);
    sync.deck("a", 2, 7);
    expect(b.mock.calls).toEqual([[goto(1)], [goto(2)]]);
    // The answers arrive late and in order: neither pulls the first deck back.
    sync.deck("b", 1, 7);
    sync.deck("b", 2, 7);
    expect(a).not.toHaveBeenCalled();
    sync.deck("b", 3, 7);
    expect(a.mock.calls).toEqual([[goto(3)]]);
  });

  it("holds a shorter deck at its last slide without dragging the longer one back", () => {
    const { sync, a, b } = pair();
    sync.deck("a", 0, 7);
    sync.deck("b", 0, 3);
    sync.deck("a", 6, 7);
    sync.deck("b", 2, 3);
    expect(b.mock.calls).toEqual([[goto(2)]]);
    expect(a).not.toHaveBeenCalled();
  });

  it("says nothing about slides to a page that is no deck", () => {
    const { sync, b } = pair();
    sync.deck("a", 0, 4);
    sync.deck("a", 2, 4);
    expect(b).not.toHaveBeenCalled();
  });

  it("takes a deck that loaded again to the current slide", () => {
    const { sync, a, b } = pair();
    sync.deck("a", 0, 5);
    sync.deck("b", 0, 5);
    sync.deck("a", 3, 5);
    sync.ready("b");
    b.mockClear();
    sync.deck("b", 0, 5);
    expect(b.mock.calls).toEqual([[goto(3)]]);
    expect(a).not.toHaveBeenCalled();
  });
});
