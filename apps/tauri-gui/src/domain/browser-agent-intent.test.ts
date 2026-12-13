import { describe, expect, it } from "vitest";
import {
  glideMs,
  intentToBox,
  readAgentIntent,
  rectCenter,
  shouldPlayIntent,
  INTENT_STALE_MS
} from "./browser-agent-intent.js";
import { toViewportPoint } from "./browser-pane.js";

const intent = readAgentIntent({ seq: 3, verb: "click", rect: { x: 100, y: 50 }, ageMs: 100 });

describe("intentToBox", () => {
  it("maps viewport CSS px onto the displayed frame, inverse of the input mapping", () => {
    const image = { left: 20, top: 0, width: 640, height: 400 };
    const viewport = { width: 1280, height: 800 };
    const box = intentToBox({ x: 400, y: 200, width: 100, height: 40 }, image, viewport);
    expect(box).toEqual({ x: 220, y: 100, width: 50, height: 20 });
    const center = rectCenter(box!);
    expect(toViewportPoint(center.x, center.y, image, viewport)).toEqual({ x: 450, y: 220 });
  });

  it("answers null before any frame is laid out", () => {
    expect(
      intentToBox(
        { x: 1, y: 1, width: 0, height: 0 },
        { left: 0, top: 0, width: 0, height: 0 },
        { width: 10, height: 10 }
      )
    ).toBeNull();
  });
});

describe("shouldPlayIntent", () => {
  it("plays each seq once", () => {
    expect(shouldPlayIntent(intent ?? undefined, 2, 1000, 1000)).toBe(true);
    expect(shouldPlayIntent(intent ?? undefined, 3, 1000, 1000)).toBe(false);
    expect(shouldPlayIntent(undefined, 0, 0, 0)).toBe(false);
  });

  it("skips an intent that is stale by the runtime's age plus the time since receipt", () => {
    expect(shouldPlayIntent(intent ?? undefined, 0, 1000, 1000 + INTENT_STALE_MS - 200)).toBe(true);
    expect(shouldPlayIntent(intent ?? undefined, 0, 1000, 1000 + INTENT_STALE_MS)).toBe(false);
  });
});

describe("glideMs", () => {
  it("stays within 180 to 320 ms", () => {
    expect(glideMs(0)).toBe(180);
    expect(glideMs(100)).toBe(198);
    expect(glideMs(5000)).toBe(320);
  });
});
