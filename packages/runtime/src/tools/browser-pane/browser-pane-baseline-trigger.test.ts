import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { RawPageCapture } from "../../design/design-website-page-script.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { BrowserPaneBaselines, baselineKey } from "./browser-pane-baselines.js";
import {
  captureBaselinesOnFirstWrite,
  type BaselinePane
} from "./browser-pane-baseline-trigger.js";
import type { PaneCapture } from "./browser-pane-capture.js";

const style = { title: "Orchard Ledger" } as RawPageCapture;

function paneOf(
  pages: Array<PaneCapture | null | "throw">,
  gate?: Promise<void>
): BaselinePane & { calls: number } {
  const pane = {
    calls: 0,
    isOpen: () => true,
    tools: {
      async capturePage() {
        const page = pages[Math.min(pane.calls, pages.length - 1)];
        pane.calls += 1;
        if (gate) await gate;
        if (page === "throw") throw new Error("renderer gone");
        return page ?? null;
      }
    }
  };
  return pane;
}

const orders = (): PaneCapture => ({
  url: "http://localhost:5173/orders",
  title: "Orders",
  device: "desktop",
  viewport: { width: 1280, height: 800 },
  style,
  png: Buffer.from("png")
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function setup(pane: BaselinePane) {
  const root = makeTempDirSync("baseline-trigger-");
  const checkpoints = new CheckpointManager(root, "chat-a");
  const store = new BrowserPaneBaselines(root, "chat-a");
  const stop = captureBaselinesOnFirstWrite(checkpoints, {
    pane,
    store: () => store,
    now: () => 7
  });
  return { root, checkpoints, store, stop };
}

describe("baseline capture on the first write of a turn", () => {
  it("captures once per turn, and again in the next one", async () => {
    const pane = paneOf([orders()]);
    const { root, checkpoints, store } = setup(pane);
    checkpoints.beginRun("first turn");
    checkpoints.recordBeforeWrite(`${root}/a.txt`);
    checkpoints.recordBeforeWrite(`${root}/b.txt`);
    await settle();
    expect(pane.calls).toBe(1);
    expect(store.peek(baselineKey("http://localhost:5173/orders", "desktop")!)).toMatchObject({
      at: 7
    });
    checkpoints.beginRun("second turn");
    checkpoints.recordBeforeWrite(`${root}/c.txt`);
    await settle();
    expect(pane.calls).toBe(2);
  });

  it("does not delay the write: the capture is still waiting when the write returns", async () => {
    let release!: () => void;
    const pane = paneOf([orders()], new Promise<void>((resolve) => (release = resolve)));
    const { root, checkpoints, store } = setup(pane);
    checkpoints.beginRun("turn");
    const coverage = checkpoints.recordBeforeWrite(`${root}/a.txt`);
    expect(coverage.status).toBeDefined();
    expect(store.list()).toEqual([]);
    release();
    await settle();
    expect(store.list()).toHaveLength(1);
  });

  it("ignores a failed capture, a closed pane and a page without an address", async () => {
    for (const page of ["throw", null, { ...orders(), url: "about:blank" }] as const) {
      const { root, checkpoints, store } = setup(paneOf([page]));
      checkpoints.beginRun("turn");
      checkpoints.recordBeforeWrite(`${root}/a.txt`);
      await settle();
      expect(store.list()).toEqual([]);
    }
    const closed = { ...paneOf([orders()]), isOpen: () => false };
    const { root, checkpoints, store } = setup(closed);
    checkpoints.beginRun("turn");
    checkpoints.recordBeforeWrite(`${root}/a.txt`);
    await settle();
    expect(store.list()).toEqual([]);
  });

  it("is silent for the user's own writes and once the listener is removed", async () => {
    const pane = paneOf([orders()]);
    const { root, checkpoints, stop } = setup(pane);
    checkpoints.beginRun("turn");
    checkpoints.recordUserWrite(`${root}/u.txt`, { label: "user edit", duringRun: false });
    await settle();
    expect(pane.calls).toBe(0);
    stop();
    checkpoints.recordBeforeWrite(`${root}/a.txt`);
    await settle();
    expect(pane.calls).toBe(0);
  });
});
