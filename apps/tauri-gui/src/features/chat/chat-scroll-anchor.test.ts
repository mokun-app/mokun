import { describe, expect, it } from "vitest";
import {
  bottomScrollTop,
  isNearBottom,
  jumpScrollBehavior,
  prependScrollAdjustment,
  rowsWerePrepended,
  SCROLL_PIN_THRESHOLD_PX
} from "./chat-scroll-anchor.js";

describe("chat-scroll-anchor", () => {
  it("pins at the bottom and within threshold", () => {
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1000, clientHeight: 100 })).toBe(true);
    expect(
      isNearBottom({
        scrollTop: 900 - SCROLL_PIN_THRESHOLD_PX,
        scrollHeight: 1000,
        clientHeight: 100
      })
    ).toBe(true);
  });

  it("unpins once scrolled past the threshold", () => {
    expect(isNearBottom({ scrollTop: 800, scrollHeight: 1000, clientHeight: 100 })).toBe(false);
  });

  it("computes the jump-to-latest offset without going negative", () => {
    expect(bottomScrollTop({ scrollTop: 0, scrollHeight: 1000, clientHeight: 100 })).toBe(900);
    expect(bottomScrollTop({ scrollTop: 0, scrollHeight: 50, clientHeight: 100 })).toBe(0);
  });

  it("moves the offset by the height a prepended page added", () => {
    expect(prependScrollAdjustment(1000, 1900, 120, false)).toBe(1020);
    expect(prependScrollAdjustment(1000, 1900, 0, false)).toBe(900);
  });

  it("leaves the offset alone when pinned or when nothing grew", () => {
    expect(prependScrollAdjustment(1000, 1900, 600, true)).toBeNull();
    expect(prependScrollAdjustment(1000, 1000, 120, false)).toBeNull();
    expect(prependScrollAdjustment(1000, 800, 120, false)).toBeNull();
  });

  it("recognises a prepend by the old first row sitting behind new ones", () => {
    const rows = (...ids: string[]) => ids.map((id) => ({ id }));
    expect(rowsWerePrepended("c", rows("a", "b", "c", "d"))).toBe(true);
    expect(rowsWerePrepended("c", rows("c", "d", "e"))).toBe(false);
    expect(rowsWerePrepended("c", rows("x", "y"))).toBe(false);
    expect(rowsWerePrepended(null, rows("a"))).toBe(false);
  });

  it("animates only jumps within one viewport and never under reduced motion", () => {
    expect(jumpScrollBehavior(300, 600, false)).toBe("smooth");
    expect(jumpScrollBehavior(-600, 600, false)).toBe("smooth");
    expect(jumpScrollBehavior(5000, 600, false)).toBe("auto");
    expect(jumpScrollBehavior(300, 600, true)).toBe("auto");
  });
});
