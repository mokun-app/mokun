import { describe, expect, it, vi } from "vitest";
import { steppedPage } from "../../app/use-design-present.js";
import { SELECT_CARD_WIDTH, selectCardPosition } from "./DesignSelectCard.js";
import { designViewedOrEditedAt, sortDesignProjects } from "./DesignProjectsView.js";
import { runBounded } from "./thumbnail-limit.js";

describe("present", () => {
  it("steps through every page and wraps around", () => {
    expect(steppedPage(["a", "b", "c"], "c", 1)).toBe("a");
    expect(steppedPage(["a", "b", "c"], "a", -1)).toBe("c");
    expect(steppedPage(["a"], "a", 1)).toBeNull();
  });
});

describe("select card position", () => {
  const fitted = { left: 10, top: 20, width: 500, height: 400 };
  const viewport = { width: 1000, height: 800 };
  it("sits below the element when it fits, above otherwise, inside the frame", () => {
    const below = selectCardPosition({
      rect: { x: 100, y: 100, width: 200, height: 40 },
      viewport,
      fitted,
      cardHeight: 100
    });
    expect(below).toEqual({ left: 60, top: 20 + 70 + 8 });
    const above = selectCardPosition({
      rect: { x: 1900, y: 700, width: 50, height: 50 },
      viewport,
      fitted,
      cardHeight: 100
    });
    expect(above.top).toBe(20 + 350 - 8 - 100);
    expect(above.left).toBe(10 + 500 - SELECT_CARD_WIDTH - 8);
  });
  it("keeps a card that fits neither side wholly inside the frame, save button included", () => {
    for (const y of [0, 300, 790]) {
      const place = selectCardPosition({
        rect: { x: 100, y, width: 200, height: 10 },
        viewport,
        fitted,
        cardHeight: 380
      });
      expect(place.top).toBeGreaterThanOrEqual(fitted.top + 8);
      expect(place.top + 380).toBeLessThanOrEqual(fitted.top + fitted.height - 8 + 1e-9);
    }
  });
});

describe("projects order", () => {
  const p = (id: string, updatedAt: number, pinned = false, lastViewedAt?: unknown) => ({
    id,
    name: id,
    updatedAt,
    pinned,
    ...(lastViewedAt !== undefined ? { lastViewedAt } : {})
  });
  it("puts starred designs first, then the runtime's last viewed, falling back to edited", () => {
    // `updatedAt` is epoch seconds, `lastViewedAt` epoch milliseconds (runtime record).
    const sorted = sortDesignProjects(
      [p("a", 3), p("b", 1, false, 9_000), p("c", 2, true), p("d", 4, false, "bogus")],
      "viewed"
    );
    expect(sorted.map((entry) => entry.id)).toEqual(["c", "b", "d", "a"]);
    // A design edited after another was last opened sorts above it, in one unit.
    expect(
      sortDesignProjects([p("viewed", 1, false, 5_000_000), p("edited", 6_000)], "viewed").map(
        (entry) => entry.id
      )
    ).toEqual(["edited", "viewed"]);
    expect(designViewedOrEditedAt(p("x", 6) as never)).toBe(6_000);
    expect(sortDesignProjects([p("b", 1), p("a", 2)], "name").map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("runBounded", () => {
  it("never runs more than the limit at once and keeps going past a failure", async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await runBounded(
      [1, 2, 3, 4, 5],
      2,
      async (n: number) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 1));
        running -= 1;
        if (n === 2) throw new Error("no picture");
        done.push(n);
      },
      () => false
    );
    expect(peak).toBe(2);
    expect(done.sort()).toEqual([1, 3, 4, 5]);
    const task = vi.fn(async () => undefined);
    await runBounded([1, 2], 2, task, () => true);
    expect(task).not.toHaveBeenCalled();
  });
});
