import { describe, expect, it } from "vitest";
import {
  formatMotionTime,
  motionMarkLeft,
  motionMomentAt,
  motionMomentText,
  sameMotionState,
  type DesignMotionState
} from "./design-motion.js";

const film: DesignMotionState = {
  duration: 12,
  scenes: [
    { id: "hook", at: 0 },
    { id: "reveal", at: 3.2 },
    { id: "outro", at: 9.5 }
  ],
  time: 3.25,
  playing: false
};

describe("design motion", () => {
  it("shows film time as minutes, seconds and tenths, cut rather than rounded", () => {
    expect(formatMotionTime(0)).toBe("0:00.0");
    expect(formatMotionTime(3.25)).toBe("0:03.2");
    expect(formatMotionTime(3.2)).toBe("0:03.2");
    expect(formatMotionTime(0.3)).toBe("0:00.3");
    expect(formatMotionTime(59.99)).toBe("0:59.9");
    expect(formatMotionTime(61.5)).toBe("1:01.5");
    expect(formatMotionTime(-2)).toBe("0:00.0");
  });

  it("takes the moment of a pin from the time and the scene the film is in", () => {
    expect(motionMomentAt(film)).toEqual({ at: 3.25, scene: "reveal" });
    expect(motionMomentAt({ ...film, time: 0 })).toEqual({ at: 0, scene: "hook" });
    expect(motionMomentAt({ ...film, scenes: [{ id: "late", at: 5 }] })).toEqual({ at: 3.25 });
    expect(motionMomentAt(null)).toBeNull();
  });

  it("words a pin's moment as time and scene, and nothing for a pin without one", () => {
    expect(motionMomentText({ at: 3.2, scene: "hook" })).toBe("0:03.2 · hook");
    expect(motionMomentText({ at: 3.2 })).toBe("0:03.2");
    expect(motionMomentText({})).toBeNull();
  });

  it("tells a report that changed nothing from one that did", () => {
    expect(
      sameMotionState(film, { ...film, scenes: film.scenes.map((scene) => ({ ...scene })) })
    ).toBe(true);
    expect(sameMotionState(film, { ...film, time: 3.5 })).toBe(false);
    expect(sameMotionState(film, { ...film, playing: true })).toBe(false);
    expect(sameMotionState(film, { ...film, scenes: [] })).toBe(false);
    expect(sameMotionState(null, null)).toBe(true);
    expect(sameMotionState(film, null)).toBe(false);
  });

  it("places a scene mark where the range thumb's centre is, not at the plain percentage", () => {
    expect(motionMarkLeft(0, 10, 16)).toBe("calc(0% + 8px)");
    expect(motionMarkLeft(5, 10, 16)).toBe("calc(50% + 0px)");
    expect(motionMarkLeft(10, 10, 16)).toBe("calc(100% + -8px)");
    expect(motionMarkLeft(99, 10, 16)).toBe("calc(100% + -8px)");
  });
});
