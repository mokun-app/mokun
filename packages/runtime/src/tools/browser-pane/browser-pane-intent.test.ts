import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Locator, Page } from "playwright";
import {
  announceIntent,
  BrowserPaneIntentTracker,
  currentIntentStep,
  withIntentSink,
  withIntentStep
} from "./browser-pane-intent.js";

const viewport = { width: 800, height: 600 };

function locatorAt(boxes: Array<{ x: number; y: number; width: number; height: number } | null>) {
  const queue = [...boxes];
  const locator = {
    boundingBox: vi.fn(async () => queue.shift() ?? null),
    scrollIntoViewIfNeeded: vi.fn(async () => undefined)
  };
  return { locator: locator as unknown as Locator, raw: locator };
}

describe("announceIntent", () => {
  it("measures nothing without a sink", async () => {
    const { locator, raw } = locatorAt([{ x: 1, y: 1, width: 2, height: 2 }]);
    await announceIntent("click", { kind: "locator", locator }, viewport);
    expect(raw.boundingBox).not.toHaveBeenCalled();
  });

  it("publishes the element's box in whole viewport px", async () => {
    const { locator } = locatorAt([{ x: 10.4, y: 20.6, width: 99.5, height: 30.2 }]);
    const seen: unknown[] = [];
    await withIntentSink(
      (intent) => seen.push(intent),
      () => announceIntent("click", { kind: "locator", locator }, viewport)
    );
    expect(seen).toEqual([{ verb: "click", rect: { x: 10, y: 21, width: 100, height: 30 } }]);
  });

  it("brings an element below the fold into view first, except for a scroll", async () => {
    const low = { x: 10, y: 900, width: 50, height: 20 };
    const placed = { x: 10, y: 300, width: 50, height: 20 };
    const click = locatorAt([low, placed]);
    const seen: unknown[] = [];
    await withIntentSink(
      (intent) => seen.push(intent),
      () => announceIntent("click", { kind: "locator", locator: click.locator }, viewport)
    );
    expect(click.raw.scrollIntoViewIfNeeded).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ verb: "click", rect: placed }]);

    const scroll = locatorAt([low]);
    await withIntentSink(
      (intent) => seen.push(intent),
      () => announceIntent("scroll", { kind: "locator", locator: scroll.locator }, viewport)
    );
    expect(scroll.raw.scrollIntoViewIfNeeded).not.toHaveBeenCalled();
    expect(seen.at(-1)).toEqual({ verb: "scroll", rect: low });
  });

  it("stays silent and does not throw when the target cannot be measured", async () => {
    const gone = locatorAt([null]);
    const broken = {
      boundingBox: vi.fn(async () => {
        throw new Error("detached");
      })
    } as unknown as Locator;
    const sink = vi.fn();
    await withIntentSink(sink, async () => {
      await announceIntent("hover", { kind: "locator", locator: gone.locator }, viewport);
      await announceIntent("hover", { kind: "locator", locator: broken }, viewport);
    });
    expect(sink).not.toHaveBeenCalled();
  });

  it("knows a position only inside a batch or replay step", async () => {
    expect(currentIntentStep()).toBeUndefined();
    await withIntentStep({ index: 1, total: 3 }, async () => {
      expect(currentIntentStep()).toEqual({ index: 1, total: 3 });
    });
  });
});

function fakePage() {
  const emitter = new EventEmitter();
  const main = {};
  const page = Object.assign(emitter, { mainFrame: () => main });
  return { page: page as unknown as Page, navigate: () => emitter.emit("framenavigated", main) };
}

describe("BrowserPaneIntentTracker", () => {
  const input = { verb: "click" as const, rect: { x: 1, y: 2, width: 3, height: 4 } };

  it("numbers intents, tells the clients and dates the one it shows", () => {
    const changed = vi.fn();
    const tracker = new BrowserPaneIntentTracker(changed);
    const { page } = fakePage();
    tracker.publish(input, page, "tab-1");
    tracker.publish({ ...input, verb: "type" }, page, "tab-1");
    expect(changed).toHaveBeenCalledTimes(2);
    const view = tracker.view(page, Date.now() + 250);
    expect(view).toMatchObject({ seq: 2, verb: "type", tabId: "tab-1" });
    expect(view?.ageMs).toBeGreaterThanOrEqual(249);
  });

  it("does not show an old intent, one of another tab, or a dropped one", () => {
    const tracker = new BrowserPaneIntentTracker(() => undefined);
    const first = fakePage().page;
    const second = fakePage().page;
    tracker.publish(input, first, undefined);
    expect(tracker.view(second)).toBeUndefined();
    expect(tracker.view(first, Date.now() + 60_000)).toBeUndefined();
    tracker.publish(input, first, undefined);
    void tracker.during({ page: first, logsOf: () => undefined }, async () => undefined);
    expect(tracker.view(first)).toBeUndefined();
  });

  it("ends with the tab's main-frame navigation and not with another tab's", () => {
    const changed = vi.fn();
    const tracker = new BrowserPaneIntentTracker(changed);
    const here = fakePage();
    const other = fakePage();
    tracker.watch(here.page);
    tracker.watch(other.page);
    tracker.publish(input, here.page, undefined);
    changed.mockClear();
    other.navigate();
    expect(tracker.view(here.page)).toBeDefined();
    here.navigate();
    expect(tracker.view(here.page)).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("publishes what an action announces under its tab and ends the last action's intent first", async () => {
    const tracker = new BrowserPaneIntentTracker(() => undefined);
    const { page } = fakePage();
    tracker.publish(input, page, undefined);
    const session = { page, logsOf: () => ({ tabId: "tab-3" }) };
    await tracker.during(session, async () => {
      expect(tracker.view(page)).toBeUndefined();
      await announceIntent("hover", { kind: "point", x: 4, y: 5 }, viewport);
    });
    expect(tracker.view(page)).toMatchObject({ seq: 2, verb: "hover", tabId: "tab-3" });
  });

  it("keeps counting after a clear", () => {
    const tracker = new BrowserPaneIntentTracker(() => undefined);
    const { page } = fakePage();
    tracker.publish(input, page, undefined);
    tracker.clear();
    tracker.publish(input, page, undefined);
    expect(tracker.view(page)?.seq).toBe(2);
  });
});
