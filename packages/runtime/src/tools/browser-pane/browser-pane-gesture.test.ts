import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  BrowserPaneGestures,
  clickWithModifiers,
  pointerModifiers
} from "./browser-pane-gesture.js";

function fakePage(options: { closed?: boolean; failOn?: string } = {}) {
  const calls: string[] = [];
  const act = (name: string) => async (arg?: unknown) => {
    calls.push(`${name}${arg === undefined ? "" : ` ${JSON.stringify(arg)}`}`);
    if (options.failOn === name) throw new Error(`${name} failed`);
  };
  const page = {
    isClosed: () => options.closed === true,
    keyboard: { down: act("key.down"), up: act("key.up") },
    mouse: {
      move: async (x: number, y: number) => void calls.push(`move ${x},${y}`),
      down: act("mouse.down"),
      up: act("mouse.up"),
      click: async (x: number, y: number, o: unknown) =>
        void calls.push(`click ${x},${y} ${JSON.stringify(o)}`)
    }
  } as unknown as Page;
  return { page, calls };
}

describe("pointerModifiers", () => {
  it("keeps the four modifier keys once, by name or short form", () => {
    expect(pointerModifiers(["shift", "Shift", "ctrl", "option", "cmd", "Hyper"])).toEqual([
      "Shift",
      "Control",
      "Alt",
      "Meta"
    ]);
    expect(pointerModifiers(undefined)).toEqual([]);
  });
});

describe("BrowserPaneGestures", () => {
  it("holds modifiers around a press and lets go of them after the release", async () => {
    const { page, calls } = fakePage();
    const gestures = new BrowserPaneGestures();
    await gestures.down(page, { x: 5, y: 6, modifiers: ["Shift"], clickCount: 2 });
    expect(gestures.heldOn).toBe(page);
    await gestures.up(page, { x: 9, y: 6 });
    expect(calls).toEqual([
      'key.down "Shift"',
      "move 5,6",
      'mouse.down {"button":"left","clickCount":2}',
      "move 9,6",
      'mouse.up {"button":"left","clickCount":1}',
      'key.up "Shift"'
    ]);
    expect(gestures.heldOn).toBeNull();
  });

  it("lets go of a held press once, at its place, whatever else fails", async () => {
    const { page, calls } = fakePage({ failOn: "mouse.up" });
    const gestures = new BrowserPaneGestures();
    await gestures.down(page, { x: 1, y: 1, button: "right", modifiers: ["Alt"] });
    await gestures.release();
    await gestures.release();
    expect(calls.filter((call) => call.startsWith("mouse.up"))).toEqual([
      'mouse.up {"button":"right"}'
    ]);
    expect(calls.at(-1)).toBe('key.up "Alt"');
    expect(gestures.heldOn).toBeNull();
  });

  it("releases a press that cannot finish and ignores a release of nothing", async () => {
    const { page, calls } = fakePage({ failOn: "mouse.down" });
    const gestures = new BrowserPaneGestures();
    await expect(gestures.down(page, { x: 1, y: 1, modifiers: ["Shift"] })).rejects.toThrow();
    expect(gestures.heldOn).toBeNull();
    expect(calls.at(-1)).toBe('key.up "Shift"');
    const settled = calls.length;
    await gestures.up(page, { x: 1, y: 1 });
    expect(calls).toHaveLength(settled);
  });

  it("drops the hold of a closed page without talking to it", async () => {
    const { page, calls } = fakePage({ closed: true });
    const gestures = new BrowserPaneGestures();
    await gestures.down(page, { x: 1, y: 1 });
    const before = calls.length;
    await gestures.release();
    expect(calls).toHaveLength(before);
    expect(gestures.heldOn).toBeNull();
  });

  it("releases the old page when a release arrives on another one", async () => {
    const first = fakePage();
    const second = fakePage();
    const gestures = new BrowserPaneGestures();
    await gestures.down(first.page, { x: 1, y: 1 });
    await gestures.up(second.page, { x: 1, y: 1 });
    expect(first.calls.at(-1)).toBe('mouse.up {"button":"left"}');
    expect(second.calls).toEqual([]);
  });

  it("marks a hold stale until it is released", async () => {
    const { page } = fakePage();
    const gestures = new BrowserPaneGestures();
    gestures.markStale();
    expect(gestures.isStale).toBe(false);
    await gestures.down(page, { x: 1, y: 1 });
    gestures.markStale();
    expect(gestures.isStale).toBe(true);
    await gestures.release();
    expect(gestures.isStale).toBe(false);
  });
});

describe("clickWithModifiers", () => {
  it("clicks between the modifier presses and always lets the keys go", async () => {
    const { page, calls } = fakePage();
    await clickWithModifiers(page, { x: 3, y: 4, button: "middle", modifiers: ["Shift", "Alt"] });
    expect(calls).toEqual([
      'key.down "Shift"',
      'key.down "Alt"',
      'click 3,4 {"button":"middle","clickCount":1}',
      'key.up "Alt"',
      'key.up "Shift"'
    ]);
  });
});
