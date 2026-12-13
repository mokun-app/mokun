import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { clickTarget } from "./browser-pane-actions.js";
import { withIntentSink, withIntentStep } from "./browser-pane-intent.js";
import { clickWithOptions, dragTarget, hoverTarget } from "./browser-pane-pointer.js";

const viewport = { width: 1280, height: 800 };

/** A page that records the pointer and keyboard calls and has nothing in flight. */
function fakePage(overrides: { click?: () => Promise<void>; move?: () => Promise<void> } = {}) {
  const calls: string[] = [];
  const mouse = {
    move: vi.fn(async (x: number, y: number, options?: { steps?: number }) => {
      calls.push(`move ${x},${y}${options?.steps ? ` steps=${options.steps}` : ""}`);
      await overrides.move?.();
    }),
    click: vi.fn(async (x: number, y: number, options: unknown) => {
      calls.push(`click ${x},${y}`);
      void options;
      await overrides.click?.();
    }),
    down: vi.fn(async () => void calls.push("down")),
    up: vi.fn(async () => void calls.push("up"))
  };
  const keyboard = {
    down: vi.fn(async (key: string) => void calls.push(`key down ${key}`)),
    up: vi.fn(async (key: string) => void calls.push(`key up ${key}`))
  };
  const page = {
    mouse,
    keyboard,
    on: vi.fn(),
    off: vi.fn(),
    waitForLoadState: vi.fn(async () => undefined),
    waitForTimeout: vi.fn(async () => undefined),
    evaluate: vi.fn(async () => ({})),
    locator: vi.fn(() => ({ count: async () => 0 }))
  } as unknown as Page;
  return { page, mouse, keyboard, calls };
}

describe("hoverTarget", () => {
  it("moves the pointer onto a viewport point and says what it hovered", async () => {
    const { page, mouse } = fakePage();
    const outcome = await hoverTarget(page, { x: 30, y: 40 }, viewport);
    expect(mouse.move).toHaveBeenCalledWith(30, 40);
    expect(outcome).toMatchObject({ ok: true, label: "Hovered (30, 40)" });
  });

  it("answers a target problem instead of throwing", async () => {
    const { page, mouse } = fakePage();
    expect(await hoverTarget(page, {}, viewport)).toEqual({
      ok: false,
      error: "No target given: pass ref, role+name, text, selector, or x+y."
    });
    const gone = await hoverTarget(page, { ref: "e7" }, viewport);
    expect(gone.error).toMatch(/Ref e7 is not on the page/);
    expect(mouse.move).not.toHaveBeenCalled();
  });

  it("reports why a hover failed", async () => {
    const { page } = fakePage({
      move: async () => {
        throw new Error("Protocol error: target closed");
      }
    });
    const outcome = await hoverTarget(page, { x: 1, y: 1 }, viewport);
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe("Hover failed: Protocol error: target closed");
  });
});

describe("clickWithOptions", () => {
  it("clicks a point with the button and count, holding the modifiers around it", async () => {
    const { page, mouse, calls } = fakePage();
    const outcome = await clickWithOptions(
      page,
      { x: 5, y: 6 },
      { button: "right", count: 2, modifiers: ["Control", "Shift"] },
      viewport
    );
    expect(mouse.click).toHaveBeenCalledWith(5, 6, { button: "right", clickCount: 2 });
    expect(calls).toEqual([
      "key down Control",
      "key down Shift",
      "click 5,6",
      "key up Shift",
      "key up Control"
    ]);
    expect(outcome.label).toBe("Right-clicked (5, 6) 2 times with Control+Shift held");
  });

  it("names a double click and a middle click", async () => {
    const { page } = fakePage();
    expect((await clickWithOptions(page, { x: 1, y: 1 }, { count: 2 }, viewport)).label).toBe(
      "Double-clicked (1, 1)"
    );
    expect((await clickWithOptions(page, { x: 1, y: 1 }, { count: 3 }, viewport)).label).toBe(
      "Triple-clicked (1, 1)"
    );
    expect(
      (await clickWithOptions(page, { x: 1, y: 1 }, { button: "middle" }, viewport)).label
    ).toBe("Middle-clicked (1, 1)");
  });

  it("keeps the count within 1..3 and ignores a key that is no modifier", async () => {
    const { page, mouse, keyboard } = fakePage();
    await clickWithOptions(page, { x: 1, y: 1 }, { count: 9, modifiers: ["Enter"] }, viewport);
    expect(mouse.click).toHaveBeenCalledWith(1, 1, { button: "left", clickCount: 3 });
    expect(keyboard.down).not.toHaveBeenCalled();
  });

  it("releases the held keys when the click throws", async () => {
    const { page, calls } = fakePage({
      click: async () => {
        throw new Error("Target page closed");
      }
    });
    const outcome = await clickWithOptions(page, { x: 1, y: 1 }, { modifiers: ["Meta"] }, viewport);
    expect(outcome).toEqual({ ok: false, error: "Click failed: Target page closed" });
    expect(calls).toEqual(["key down Meta", "click 1,1", "key up Meta"]);
  });

  it("is where clickTarget sends a click that has options", async () => {
    const { page, mouse } = fakePage();
    const outcome = await clickTarget(page, { x: 2, y: 3 }, viewport, { count: 2 });
    expect(outcome.ok).toBe(true);
    expect(mouse.click).toHaveBeenCalledWith(2, 3, { button: "left", clickCount: 2 });
    const plain = await clickTarget(page, { x: Number.NaN, y: 1 }, viewport);
    expect(plain.ok).toBe(false);
  });
});

describe("dragTarget", () => {
  it("presses on the start, walks to the drop in steps and releases", async () => {
    const { page, calls } = fakePage();
    const outcome = await dragTarget(page, { x: 100, y: 100 }, { x: 400, y: 100 }, viewport);
    expect(outcome).toMatchObject({ ok: true, label: "Dragged (100, 100) to (400, 100)" });
    expect(calls).toEqual(["move 100,100", "down", "move 400,100 steps=25", "up"]);
  });

  it("walks at least a few steps on a short drag and no more than a cap on a long one", async () => {
    const short = fakePage();
    await dragTarget(short.page, { x: 10, y: 10 }, { x: 14, y: 10 }, viewport);
    expect(short.calls).toContain("move 14,10 steps=6");
    const long = fakePage();
    await dragTarget(long.page, { x: 0, y: 0 }, { x: 1200, y: 0 }, viewport);
    expect(long.calls).toContain("move 1200,0 steps=60");
  });

  it("releases the button when the walk fails", async () => {
    let moves = 0;
    const { page, calls } = fakePage({
      move: async () => {
        moves += 1;
        if (moves === 2) throw new Error("Target page closed");
      }
    });
    const outcome = await dragTarget(page, { x: 1, y: 1 }, { x: 300, y: 1 }, viewport);
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe("Drag failed: Target page closed");
    expect(calls.at(-1)).toBe("up");
  });

  it("says which end is missing before touching the pointer", async () => {
    const { page, mouse } = fakePage();
    const start = await dragTarget(page, { ref: "e1" }, { x: 5, y: 5 }, viewport);
    expect(start.error).toMatch(/^Drag failed at the start: Ref e1 is not on the page/);
    const drop = await dragTarget(page, { x: 5, y: 5 }, { ref: "e2" }, viewport);
    expect(drop.error).toMatch(/^Drag failed at the drop point: Ref e2 is not on the page/);
    const outside = await dragTarget(page, { x: 5, y: 5 }, { x: 5000, y: 5 }, viewport);
    expect(outside.error).toMatch(/^Drag failed at the drop point: Point \(5000, 5\) is outside/);
    expect(mouse.down).not.toHaveBeenCalled();
  });
});

describe("agent intent", () => {
  it("is published before the pointer moves, and a hover without a sink publishes nothing", async () => {
    const { page, calls } = fakePage();
    const seen: string[] = [];
    await withIntentSink(
      (intent) => {
        seen.push(`${intent.verb} ${intent.rect.x},${intent.rect.y}`);
        calls.push("intent");
      },
      () => hoverTarget(page, { x: 30, y: 40 }, viewport)
    );
    expect(seen).toEqual(["hover 30,40"]);
    expect(calls).toEqual(["intent", "move 30,40"]);
    const bare = fakePage();
    await hoverTarget(bare.page, { x: 1, y: 2 }, viewport);
    expect(bare.calls).toEqual(["move 1,2"]);
  });

  it("names both ends of a drag before the button goes down", async () => {
    const { page, calls } = fakePage();
    const intents: unknown[] = [];
    await withIntentSink(
      (intent) => {
        intents.push(intent);
        calls.push("intent");
      },
      () => dragTarget(page, { x: 10, y: 20 }, { x: 300, y: 20 }, viewport)
    );
    expect(intents).toEqual([
      {
        verb: "drag",
        rect: { x: 10, y: 20, width: 0, height: 0 },
        to: { x: 300, y: 20, width: 0, height: 0 }
      }
    ]);
    expect(calls.indexOf("intent")).toBeLessThan(calls.indexOf("down"));
  });

  it("publishes nothing for a target that is not there", async () => {
    const { page } = fakePage();
    const sink = vi.fn();
    await withIntentSink(sink, () => hoverTarget(page, { ref: "e9" }, viewport));
    expect(sink).not.toHaveBeenCalled();
  });

  it("publishes a plain click's target and carries the batch position", async () => {
    const { page } = fakePage();
    const intents: unknown[] = [];
    await withIntentStep({ index: 2, total: 5 }, () =>
      withIntentSink(
        (intent) => intents.push(intent),
        () => clickTarget(page, { x: 7, y: 8 }, viewport)
      )
    );
    expect(intents).toEqual([
      { verb: "click", rect: { x: 7, y: 8, width: 0, height: 0 }, step: { index: 2, total: 5 } }
    ]);
  });
});
