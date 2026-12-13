import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { BrowserPaneInputLane } from "./browser-pane-input-lane.js";
import { BrowserPanePicker } from "./browser-pane-picker.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";

function fakeSession(options: { blocked?: () => boolean } = {}) {
  const calls: string[] = [];
  const mouse = {
    move: async (x: number, y: number) => void calls.push(`move ${x},${y}`),
    down: async () => void calls.push("down"),
    up: async () => void calls.push("up"),
    click: async () => void calls.push("click"),
    wheel: async () => void calls.push("wheel")
  };
  const page = {
    isClosed: () => false,
    mouse,
    keyboard: { down: async () => undefined, up: async () => undefined }
  } as unknown as Page;
  const session = {
    page,
    prompts: { blocking: () => (options.blocked?.() ? {} : null) },
    noteUserInput: () => undefined,
    untilBlocked: async (work: Promise<unknown>) => ({ settled: true, value: await work })
  } as unknown as BrowserPanePageSession;
  return { session, calls };
}

describe("BrowserPaneInputLane pointer gestures", () => {
  it("drags between a press and its release", async () => {
    const { session, calls } = fakeSession();
    const lane = new BrowserPaneInputLane();
    const picker = new BrowserPanePicker();
    for (const event of [
      { kind: "down", x: 1, y: 2 },
      { kind: "move", x: 5, y: 2 },
      { kind: "up", x: 9, y: 2 }
    ] as const) {
      await lane.dispatch(session, picker, event, () => undefined);
    }
    expect(calls).toEqual(["move 1,2", "down", "move 5,2", "move 9,2", "up"]);
  });

  it("keeps a picking click off the page but still releases a press made before", async () => {
    const { session, calls } = fakeSession();
    const lane = new BrowserPaneInputLane();
    const picker = new BrowserPanePicker();
    await lane.dispatch(session, picker, { kind: "down", x: 1, y: 2 }, () => undefined);
    picker.active = true;
    await lane.dispatch(session, picker, { kind: "up", x: 1, y: 2 }, () => undefined);
    expect(calls.at(-1)).toBe("up");
    const before = calls.length;
    await lane.dispatch(session, picker, { kind: "down", x: 3, y: 3 }, () => undefined);
    await lane.dispatch(session, picker, { kind: "up", x: 3, y: 3 }, () => undefined);
    expect(calls).toHaveLength(before);
  });

  it("releases a press that a dialog outlived once the page takes input again", async () => {
    let blocked = false;
    const { session, calls } = fakeSession({ blocked: () => blocked });
    const lane = new BrowserPaneInputLane();
    const picker = new BrowserPanePicker();
    await lane.dispatch(session, picker, { kind: "down", x: 1, y: 2 }, () => undefined);
    blocked = true;
    await lane.dispatch(session, picker, { kind: "up", x: 1, y: 2 }, () => undefined);
    expect(calls).not.toContain("up");
    blocked = false;
    await lane.dispatch(session, picker, { kind: "move", x: 4, y: 4 }, () => undefined);
    expect(calls.indexOf("up")).toBeGreaterThan(0);
    expect(calls.at(-1)).toBe("move 4,4");
  });

  it("lets go of a press when an agent action takes the pointer", async () => {
    const { session, calls } = fakeSession();
    const lane = new BrowserPaneInputLane();
    await lane.dispatch(
      session,
      new BrowserPanePicker(),
      { kind: "down", x: 1, y: 2 },
      () => undefined
    );
    await lane.forgetPointer();
    expect(calls.at(-1)).toBe("up");
    const settled = calls.length;
    await lane.forgetPointer();
    expect(calls).toHaveLength(settled);
  });
});
