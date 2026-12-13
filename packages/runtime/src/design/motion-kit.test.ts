import { readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

const KIT_SOURCE = readFileSync(
  new URL("../../design-pack/parts/motion-kit.js", import.meta.url),
  "utf8"
);

type Ease = (progress: number) => number;
type Style = Record<string, string>;

interface FakeElement {
  style: Style;
  parentElement: { style: Style };
  offsetWidth: number;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

interface ClockTween {
  t: [number, number];
  duration: number;
  ease: string;
  onUpdate?: (tween: { currentTime: number }) => void;
}

interface FakeTimeline {
  duration: number;
  iterationDuration: number;
  iterationCount: number;
  labels: Record<string, number>;
  calls: string[];
  adds: { target: { t: number }; params: ClockTween; position: number }[];
  onComplete?: (self: unknown) => void;
  pause(): void;
  play(): void;
  restart(): void;
  seek(ms: number): void;
  add(target: { t: number }, params: ClockTween, position: number): FakeTimeline;
}

interface Camera {
  set(pose: object): Camera;
  to(tl: FakeTimeline | null, at: number, pose: object): Camera;
  pose(t: number): Record<string, number>;
  apply(t: number): void;
  end(): number;
}

interface Kit {
  register(
    tl: FakeTimeline,
    options?: { loop?: boolean }
  ): { duration: number; whenReady(): Promise<void> };
  scenes(): { id: string; at: number }[];
  sfx(name: string, at: number, options?: { gain?: number; pan?: number }): number;
  sounds(): { name: string; at: number; gain: number; pan: number }[];
  music(spec: object): object;
  score(): object | null;
  beat(count: number, bpm?: number): number;
  spring(options?: { damping?: number; stiffness?: number }): Ease;
  random(seed: unknown): () => number;
  camera(world: unknown, options?: object): Camera;
  space(world: unknown, options?: object): Camera;
  clock(tl: FakeTimeline, draw: (seconds: number) => void, durationSeconds: number): void;
  ready<T>(promise: T): T;
}

interface Loaded {
  kit: Kit;
  win: Record<string, unknown> & { __mokunMotion?: Record<string, unknown> };
  dataset: Record<string, string>;
}

function fakeElement(
  rect = { left: 0, top: 0, width: 1000, height: 600 },
  children: Record<string, FakeElement> = {}
): FakeElement & { querySelector(selector: string): FakeElement | null } {
  return {
    style: {},
    parentElement: { style: {} },
    offsetWidth: rect.width,
    getBoundingClientRect: () => rect,
    querySelector: (selector) => children[selector] ?? null
  };
}

/** One fresh page: the kit script run against a minimal window and document. */
function loadKit(
  options: {
    score?: string;
    reducedMotion?: boolean;
    exporter?: boolean;
    elements?: Record<string, FakeElement>;
  } = {}
): Loaded {
  const dataset: Record<string, string> = {};
  const elements = options.elements ?? {};
  const doc = {
    documentElement: { dataset },
    getElementById: (id: string) =>
      id === "mokun-score" && options.score !== undefined ? { textContent: options.score } : null,
    querySelector: (selector: string) => elements[selector] ?? null
  };
  const win: Loaded["win"] = {
    document: doc,
    innerWidth: 1000,
    innerHeight: 600,
    matchMedia: () => ({ matches: options.reducedMotion === true }),
    ...(options.exporter ? { __mokunVideo: {} } : {})
  };
  vm.runInNewContext(KIT_SOURCE, { window: win });
  return { kit: win.MokunMotion as Kit, win, dataset };
}

function fakeTimeline(overrides: Partial<FakeTimeline> = {}): FakeTimeline {
  const tl: FakeTimeline = {
    duration: 12_000,
    iterationDuration: 12_000,
    iterationCount: 1,
    labels: { "scene:outro": 9000, "scene:intro": 0, "scene:middle": 4500, accent: 3000 },
    calls: [],
    adds: [],
    pause: () => void tl.calls.push("pause"),
    play: () => void tl.calls.push("play"),
    restart: () => void tl.calls.push("restart"),
    seek: (ms) => void tl.calls.push(`seek ${ms}`),
    add(target, params, position) {
      tl.adds.push({ target, params, position });
      return tl;
    },
    ...overrides
  };
  return tl;
}

const linear: Ease = (p) => p;

describe("MokunMotion.spring", () => {
  const { kit } = loadKit();

  it("starts at 0 and ends exactly at 1, whatever the constants", () => {
    for (const options of [
      { damping: 5, stiffness: 100 },
      { damping: 20, stiffness: 100 },
      { damping: 60, stiffness: 100 },
      { damping: 12, stiffness: 400 },
      {}
    ]) {
      const ease = kit.spring(options);
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
      expect(ease(-0.5)).toBe(0);
      expect(ease(1.5)).toBe(1);
      expect(Math.abs(ease(0.999) - 1)).toBeLessThan(0.01);
    }
  });

  it("overshoots as the damping ratio says, and not when over-damped", () => {
    const peak = (ease: Ease): number =>
      Math.max(...Array.from({ length: 2001 }, (_, i) => ease(i / 2000)));
    // zeta = damping / (2 sqrt(stiffness)) = 0.25: overshoot exp(-pi zeta / sqrt(1 - zeta^2)).
    const expected = 1 + Math.exp((-Math.PI * 0.25) / Math.sqrt(1 - 0.25 ** 2));
    expect(peak(kit.spring({ damping: 5, stiffness: 100 }))).toBeCloseTo(expected, 2);
    expect(peak(kit.spring({ damping: 20, stiffness: 100 }))).toBeLessThanOrEqual(1 + 1e-9);
    const over = kit.spring({ damping: 60, stiffness: 100 });
    const samples = Array.from({ length: 200 }, (_, i) => over(i / 199));
    expect(samples.every((v, i) => i === 0 || v >= samples[i - 1]! - 1e-12)).toBe(true);
  });

  it("is a pure function of progress", () => {
    const a = kit.spring({ damping: 8 });
    const b = kit.spring({ damping: 8 });
    expect([0.1, 0.37, 0.9].map(a)).toEqual([0.1, 0.37, 0.9].map(b));
    expect(a(0.37)).toBe(a(0.37));
  });

  it("refuses constants that have no motion", () => {
    expect(() => kit.spring({ damping: 0 })).toThrow(/damping and stiffness/);
    expect(() => kit.spring({ stiffness: -3 })).toThrow(/damping and stiffness/);
  });
});

describe("MokunMotion.random", () => {
  const { kit } = loadKit();

  it("repeats a seed and keeps seeds apart", () => {
    const take = (seed: unknown): number[] => {
      const rnd = kit.random(seed);
      return Array.from({ length: 6 }, () => rnd());
    };
    expect(take(7)).toEqual(take(7));
    expect(take("film")).toEqual(take("film"));
    expect(take(7)).not.toEqual(take(8));
    expect(take("film")).not.toEqual(take("films"));
    for (const value of take(12345)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("is mulberry32", () => {
    // Reference: the published mulberry32 recurrence, seed 1.
    let a = 1;
    const reference = (): number => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rnd = kit.random(1);
    expect([rnd(), rnd(), rnd()]).toEqual([reference(), reference(), reference()]);
  });
});

describe("MokunMotion.beat and music", () => {
  it("counts beats in seconds at 120 bpm unless told otherwise", () => {
    const { kit } = loadKit();
    expect(kit.beat(4)).toBe(2);
    expect(kit.beat(1, 60)).toBe(1);
    expect(() => kit.beat(1, 0)).toThrow(/bpm/);
  });

  it("takes the tempo of the declared music, else of the ABC score", () => {
    const declared = loadKit().kit;
    expect(declared.music({ style: "lofi", bpm: 90, drop: "scene:b" })).toEqual({
      style: "lofi",
      bpm: 90,
      drop: "scene:b"
    });
    expect(declared.beat(3)).toBe(2);
    expect(declared.score()).toEqual({ style: "lofi", bpm: 90, drop: "scene:b" });

    const abc = "X:1\nT:Theme\nQ:1/4=60\nK:C\n!mark:intro! CDEF|";
    const scored = loadKit({ score: abc }).kit;
    expect(scored.beat(2)).toBe(2);
    expect(scored.score()).toEqual({ abc });
    expect(loadKit().kit.score()).toBeNull();
  });

  it("refuses music without a style or a tempo", () => {
    const { kit } = loadKit();
    expect(() => kit.music({ bpm: 100 })).toThrow(/style/);
    expect(() => kit.music({ style: "lofi" })).toThrow(/bpm/);
  });
});

describe("MokunMotion sounds", () => {
  it("lists hits in time order and hands out copies", () => {
    const { kit } = loadKit();
    expect(kit.sfx("whoosh", 2.5, { gain: 0.5, pan: -0.25 })).toBe(2.5);
    kit.sfx("hit", 0.6);
    expect(kit.sounds()).toEqual([
      { name: "hit", at: 0.6, gain: 1, pan: 0 },
      { name: "whoosh", at: 2.5, gain: 0.5, pan: -0.25 }
    ]);
    kit.sounds()[0]!.gain = 9;
    expect(kit.sounds()[0]!.gain).toBe(1);
  });

  it("refuses a hit without a name or a time on the clock", () => {
    const { kit } = loadKit();
    expect(() => kit.sfx("", 1)).toThrow(/sound name/);
    expect(() => kit.sfx("hit", -1)).toThrow(/atSeconds/);
    expect(() => kit.sfx("hit", Number.NaN)).toThrow(/atSeconds/);
  });
});

describe("MokunMotion.register", () => {
  it("writes the length to the root, lists the scenes and seeks in seconds", () => {
    const { kit, win, dataset } = loadKit();
    const tl = fakeTimeline();
    kit.register(tl);

    expect(dataset.duration).toBe("12");
    const motion = win.__mokunMotion as {
      duration: number;
      timeline: unknown;
      seek(s: number): void;
      scenes(): unknown;
    };
    expect(motion.duration).toBe(12);
    expect(motion.timeline).toBe(tl);
    expect(motion.scenes()).toEqual([
      { id: "intro", at: 0 },
      { id: "middle", at: 4.5 },
      { id: "outro", at: 9 }
    ]);
    expect(kit.scenes()).toEqual(motion.scenes());

    tl.calls.length = 0;
    motion.seek(1.033);
    motion.seek(99);
    motion.seek(-4);
    expect(tl.calls).toEqual(["pause", "seek 1033", "pause", "seek 12000", "pause", "seek 0"]);
  });

  it("plays on its own, but not under the exporter and not with reduced motion", () => {
    const live = fakeTimeline();
    loadKit().kit.register(live);
    expect(live.calls).toEqual(["play"]);

    const filmed = fakeTimeline();
    loadKit({ exporter: true }).kit.register(filmed);
    expect(filmed.calls).toEqual([]);

    const calm = fakeTimeline();
    loadKit({ reducedMotion: true }).kit.register(calm);
    expect(calm.calls).toEqual(["pause", "seek 12000"]);
  });

  it("reports one cycle of a looping timeline", () => {
    const { kit, dataset } = loadKit();
    kit.register(
      fakeTimeline({ duration: 1e12, iterationDuration: 8000, iterationCount: Infinity })
    );
    expect(dataset.duration).toBe("8");
  });

  it("restarts at the end when asked to loop", () => {
    const { kit } = loadKit();
    const tl = fakeTimeline();
    let userDone = 0;
    tl.onComplete = () => void (userDone += 1);
    kit.register(tl, { loop: true });
    tl.onComplete?.(tl);
    expect(userDone).toBe(1);
    expect(tl.calls).toEqual(["play", "restart"]);
  });

  it("takes one timeline with something in it", () => {
    const { kit } = loadKit();
    expect(() => kit.register(fakeTimeline({ duration: 0 }))).toThrow(/at least one animation/);
    kit.register(fakeTimeline());
    expect(() => kit.register(fakeTimeline())).toThrow(/exactly one timeline/);
  });
});

describe("MokunMotion.clock", () => {
  it("adds one linear tween from 0 whose updates draw the timeline's seconds", () => {
    const { kit } = loadKit();
    const tl = fakeTimeline();
    const drawn: number[] = [];
    kit.clock(tl, (seconds) => void drawn.push(seconds), 2.5);

    expect(tl.adds).toHaveLength(1);
    const added = tl.adds[0];
    if (!added) throw new Error("no tween was added");
    const { position } = added;
    // A clock tween runs the plain object's `t` to the length in seconds.
    const params = added.params as unknown as ClockTween & { t: number };
    expect(position).toBe(0);
    expect(params).toMatchObject({ t: 2.5, duration: 2500, ease: "linear" });
    params.onUpdate?.({ currentTime: 700 });
    params.onUpdate?.({ currentTime: 2500 });
    expect(drawn).toEqual([0.7, 2.5]);
  });

  it("refuses a missing timeline, draw function or length", () => {
    const { kit } = loadKit();
    const draw = () => undefined;
    expect(() => kit.clock(null as never, draw, 1)).toThrow(/clock\(tl, draw, seconds\)/);
    expect(() => kit.clock(fakeTimeline(), "x" as never, 1)).toThrow(/clock\(tl, draw, seconds\)/);
    expect(() => kit.clock(fakeTimeline(), draw, 0)).toThrow(/length in seconds/);
  });

  it("paints frame 0 when the page is seeked back to the start", () => {
    const { kit, win } = loadKit({ exporter: true });
    const tl = fakeTimeline();
    const drawn: number[] = [];
    kit.clock(tl, (seconds) => void drawn.push(seconds), 12);
    kit.register(tl);
    const motion = win.__mokunMotion as { seek(s: number): void };

    motion.seek(3);
    expect(drawn).toEqual([]);
    motion.seek(0);
    expect(drawn).toEqual([0]);
    expect(tl.calls.at(-1)).toBe("seek 0");
  });
});

describe("MokunMotion.ready", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("holds play until every promise has settled, including ones added meanwhile", async () => {
    const { kit } = loadKit();
    let release = (): void => undefined;
    let releaseLate = (): void => undefined;
    kit.ready(new Promise<void>((resolve) => (release = resolve)));
    const tl = fakeTimeline();
    const motion = kit.register(tl);
    expect(tl.calls).toEqual([]);

    let late = false;
    const whenReady = motion.whenReady().then(() => (late = true));
    kit.ready(new Promise<void>((resolve) => (releaseLate = resolve)));
    release();
    await settle();
    expect(late).toBe(false);
    expect(tl.calls).toEqual([]);

    releaseLate();
    await whenReady;
    await settle();
    expect(late).toBe(true);
    expect(tl.calls).toEqual(["play"]);
  });

  it("treats a failed promise as settled and returns the promise it was given", async () => {
    const { kit } = loadKit();
    const failing = Promise.reject(new Error("font file missing"));
    expect(kit.ready(failing)).toBe(failing);
    const tl = fakeTimeline();
    await kit.register(tl).whenReady();
    await settle();
    expect(tl.calls).toEqual(["play"]);
  });

  it("answers at once when nothing is awaited", async () => {
    const { kit } = loadKit({ exporter: true });
    await expect(kit.register(fakeTimeline()).whenReady()).resolves.toBeUndefined();
  });
});

describe("MokunMotion.camera", () => {
  function stage() {
    const target = fakeElement({ left: 400, top: 200, width: 200, height: 100 });
    const world = fakeElement();
    const loaded = loadKit({ elements: { "#world": world } });
    return { ...loaded, world, target };
  }

  it("plans moves at build time and answers the pose of any time", () => {
    const { kit, world, target } = stage();
    const tl = fakeTimeline();
    const cam = kit.camera("#world", { width: 1000, height: 600 });
    expect(world.style.transform).toBe("translate(0px, 0px) scale(1)");

    cam.to(tl, 1, { fit: target, pad: 0, duration: 2, ease: linear });
    expect(tl.adds).toHaveLength(1);
    expect(tl.adds[0]!.params).toMatchObject({ t: [1, 3], duration: 2000, ease: "linear" });
    expect(tl.adds[0]!.position).toBe(1000);
    expect(cam.end()).toBe(3);

    // Frame 500 x 300 is the start; the target (a 200 x 100 box centred at 500, 250) is zoomed 5x.
    expect(cam.pose(0.5)).toMatchObject({ fx: 500, fy: 300, lz: 0 });
    const middle = cam.pose(2);
    expect(middle.fy).toBeCloseTo(275, 9);
    expect(Math.exp(middle.lz!)).toBeCloseTo(Math.sqrt(5), 9);
    const last = cam.pose(9);
    expect(last).toMatchObject({ fx: 500, fy: 250 });
    expect(Math.exp(last.lz!)).toBeCloseTo(5, 9);

    cam.apply(9);
    const painted = /^translate\((\S+)px, (\S+)px\) scale\((\S+)\)$/.exec(
      world.style.transform ?? ""
    );
    expect(painted?.slice(1).map(Number)).toEqual([
      expect.closeTo(-2000, 6),
      expect.closeTo(-950, 6),
      expect.closeTo(5, 9)
    ]);
  });

  it("paints the same picture however its clock is reached", () => {
    const { kit, world, target } = stage();
    const tl = fakeTimeline();
    const cam = kit.camera("#world", { width: 1000, height: 600 });
    cam.to(tl, 0, { focus: [300, 200], zoom: 2, duration: 1, ease: linear });
    cam.to(tl, 2, { fit: target, pad: 0, duration: 1, ease: linear });

    // A timeline render sets every move's clock to the time clamped into the move's range.
    const render = (time: number): string => {
      for (const { target: clock, params } of tl.adds) {
        clock.t = Math.min(params.t[1], Math.max(params.t[0], time));
      }
      return world.style.transform ?? "";
    };
    const direct = render(2.5);
    render(0.2);
    render(2.9);
    render(0);
    expect(render(2.5)).toBe(direct);
    cam.apply(2.5);
    expect(world.style.transform).toBe(direct);
    // Rendered forwards from anywhere, a jump back to the start still shows the start.
    expect(render(0)).toBe("translate(0px, 0px) scale(1)");
    expect(render(1.5)).not.toBe(render(0));
  });

  it("refuses a world that is not on the page", () => {
    expect(() => loadKit().kit.camera("#missing")).toThrow(/no element #missing/);
  });
});

describe("MokunMotion.space", () => {
  const options = { width: 1000, height: 600, perspective: 1200 };
  const identity = "matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)";

  it("rests flat at the page's perspective, and moves on arcs of distance", () => {
    const world = fakeElement();
    const { kit } = loadKit({ elements: { "#world": world } });
    const tl = fakeTimeline();
    const cam = kit.space("#world", options);
    expect(world.style.transform).toBe(identity);
    expect(world.parentElement.style.perspective).toBe("1200.000px");
    expect(cam.pose(0).dist).toBeCloseTo(1200, 9);

    cam.set({ target: [500, 300, 0], distance: 1200, yaw: -30, pitch: 20 });
    expect(world.style.transform).not.toBe(identity);
    cam.to(tl, 0, { distance: 4800, yaw: 30, duration: 2, ease: linear });
    // Distance interpolates in log space (geometric mean), angles linearly.
    expect(cam.pose(1)).toMatchObject({ yaw: 0, pitch: 20 });
    expect(cam.pose(1).dist).toBeCloseTo(2400, 9);

    cam.to(tl, 3, { flat: true, duration: 1, ease: linear });
    cam.apply(4);
    expect(world.style.transform).toBe(identity);
    expect(tl.adds.map((add) => add.params.t)).toEqual([
      [0, 2],
      [3, 4]
    ]);
  });

  it("answers the same pose for the same time, in any order", () => {
    const world = fakeElement();
    const { kit } = loadKit({ elements: { "#world": world } });
    const cam = kit.space("#world", options);
    cam.to(fakeTimeline(), 1, { target: [200, 100, 50], yaw: 40, duration: 1, ease: linear });
    const forward = [0, 0.5, 1, 1.4, 2, 5].map((t) => cam.pose(t));
    const backward = [5, 2, 1.4, 1, 0.5, 0].map((t) => cam.pose(t)).reverse();
    expect(backward).toEqual(forward);
  });
});
