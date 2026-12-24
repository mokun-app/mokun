import { readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { SOUNDTRACK_SUFFIX } from "../tools/artifact/artifact-motion-sound.js";

const KIT_SOURCE = readFileSync(
  new URL("../../design-pack/parts/motion-kit.js", import.meta.url),
  "utf8"
);

interface FakeAudio {
  src: string;
  preload: string;
  paused: boolean;
  seeking: boolean;
  readyState: number;
  currentTime: number;
  playbackRate: number;
  plays: number;
  pauses: number;
  rejectPlay: string | null;
  listeners: Record<string, Array<() => void>>;
  addEventListener(name: string, handler: () => void): void;
  play(): Promise<void> | undefined;
  pause(): void;
}

function fakeAudio(): FakeAudio {
  const audio: FakeAudio = {
    src: "",
    preload: "",
    paused: true,
    seeking: false,
    readyState: 4,
    currentTime: 0,
    playbackRate: 1,
    plays: 0,
    pauses: 0,
    rejectPlay: null,
    listeners: {},
    addEventListener(name, handler) {
      (audio.listeners[name] ??= []).push(handler);
    },
    play() {
      audio.plays += 1;
      if (audio.rejectPlay) {
        return Promise.reject(Object.assign(new Error("blocked"), { name: audio.rejectPlay }));
      }
      audio.paused = false;
      return Promise.resolve();
    },
    pause() {
      audio.pauses += 1;
      audio.paused = true;
    }
  };
  return audio;
}

interface FakeTimeline {
  duration: number;
  iterationDuration: number;
  iterationCount: number;
  labels: Record<string, number>;
  currentTime: number;
  paused: boolean;
  completed: boolean;
  reversed: boolean;
  speed: number;
  pause(): void;
  play(): void;
  seek(ms: number): void;
}

function fakeTimeline(): FakeTimeline {
  const tl: FakeTimeline = {
    duration: 10_000,
    iterationDuration: 10_000,
    iterationCount: 1,
    labels: {},
    currentTime: 0,
    paused: true,
    completed: false,
    reversed: false,
    speed: 1,
    pause: () => void (tl.paused = true),
    play: () => void (tl.paused = false),
    seek: (ms) => void (tl.currentTime = ms)
  };
  return tl;
}

interface Page {
  tl: FakeTimeline;
  audios: FakeAudio[];
  /** Runs the animation frames scheduled so far, once. */
  frame(): void;
  gesture(): void;
  hide(): void;
  declare: { sfx(name: string, at: number): number; music(spec: object): object };
}

function load(
  options: {
    exporter?: boolean;
    webdriver?: boolean;
    protocol?: string;
    declare?: "sfx" | "music" | "score" | "none";
  } = {}
): Page {
  const audios: FakeAudio[] = [];
  const queue: Array<() => void> = [];
  const listeners: Record<string, Array<() => void>> = {};
  const doc = {
    hidden: false,
    documentElement: { dataset: {} as Record<string, string> },
    getElementById: (id: string) =>
      id === "mokun-score" && options.declare === "score"
        ? { textContent: "X:1\nK:C\nCDEF|" }
        : null,
    createElement: () => {
      const audio = fakeAudio();
      audios.push(audio);
      return audio;
    },
    addEventListener: (name: string, handler: () => void) => {
      (listeners[name] ??= []).push(handler);
    }
  };
  const win: Record<string, unknown> = {
    document: doc,
    navigator: { webdriver: options.webdriver === true },
    location: {
      protocol: options.protocol ?? "https:",
      pathname: "/api/artifacts/chat-1/artifacts/film/index.html"
    },
    innerWidth: 1000,
    innerHeight: 600,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (callback: () => void) => queue.push(callback),
    ...(options.exporter ? { __mokunVideo: {} } : {})
  };
  vm.runInNewContext(KIT_SOURCE, { window: win });
  const kit = win.MokunMotion as Page["declare"] & {
    register(tl: FakeTimeline): void;
  };
  if (options.declare === "sfx" || options.declare === undefined) kit.sfx("pop", 1);
  if (options.declare === "music") kit.music({ style: "mallet", bpm: 100 });
  const tl = fakeTimeline();
  kit.register(tl);
  return {
    tl,
    audios,
    frame() {
      queue.splice(0).forEach((callback) => callback());
    },
    gesture() {
      listeners.pointerdown?.forEach((handler) => handler());
    },
    hide() {
      doc.hidden = true;
      listeners.visibilitychange?.forEach((handler) => handler());
    },
    declare: kit
  };
}

describe("the kit's soundtrack follower", () => {
  it("makes an audio element for the page's own soundtrack when sound is declared", () => {
    for (const declare of ["sfx", "music", "score"] as const) {
      const { audios } = load({ declare });
      expect(audios).toHaveLength(1);
      expect(audios[0]?.src).toBe(
        `/api/artifacts/chat-1/artifacts/film/index.html${SOUNDTRACK_SUFFIX}`
      );
      expect(audios[0]?.preload).toBe("auto");
    }
  });

  it("stays silent where nothing is played or nothing is declared", () => {
    expect(load({ declare: "none" }).audios).toHaveLength(0);
    expect(load({ exporter: true }).audios).toHaveLength(0);
    expect(load({ webdriver: true }).audios).toHaveLength(0);
    for (const protocol of ["file:", "about:", "data:", "blob:"]) {
      expect(load({ protocol }).audios).toHaveLength(0);
    }
  });

  it("starts with the timeline at the timeline's time and stops with it", () => {
    const page = load();
    const audio = page.audios[0]!;
    page.tl.currentTime = 2500;
    page.tl.paused = false;
    page.frame();
    expect(audio.plays).toBe(1);
    expect(audio.currentTime).toBeCloseTo(2.5, 6);
    // Playing along within the drift: left alone.
    page.tl.currentTime = 2550;
    audio.currentTime = 2.53;
    page.frame();
    expect(audio.currentTime).toBe(2.53);
    expect(audio.plays).toBe(1);
    page.tl.paused = true;
    page.frame();
    expect(audio.pauses).toBe(1);
    expect(audio.paused).toBe(true);
  });

  it("moves the audio when it strays more than 0.1 s, on a seek and on a restart", () => {
    const page = load();
    const audio = page.audios[0]!;
    page.tl.paused = false;
    page.frame();
    audio.currentTime = 0.05;
    page.tl.currentTime = 100;
    page.frame();
    expect(audio.currentTime).toBe(0.05);
    page.tl.currentTime = 6000;
    page.frame();
    expect(audio.currentTime).toBe(6);
    // The film restarts (a loop): the audio goes back with it.
    page.tl.currentTime = 0;
    page.frame();
    expect(audio.currentTime).toBe(0);
    // A scrub while paused moves it too, without playing.
    page.tl.paused = true;
    page.frame();
    const plays = audio.plays;
    page.tl.currentTime = 4000;
    page.frame();
    expect(audio.currentTime).toBe(4);
    expect(audio.plays).toBe(plays);
  });

  it("does not move a playing element that is still loading", () => {
    const page = load();
    const audio = page.audios[0]!;
    page.tl.paused = false;
    page.frame();
    audio.readyState = 1;
    page.tl.currentTime = 3000;
    page.frame();
    expect(audio.currentTime).toBe(0);
    audio.readyState = 4;
    page.frame();
    expect(audio.currentTime).toBe(3);
  });

  it("follows the timeline's speed, and is silent when it runs backwards or has finished", () => {
    const page = load();
    const audio = page.audios[0]!;
    page.tl.paused = false;
    page.tl.speed = 2;
    page.frame();
    expect(audio.playbackRate).toBe(2);
    page.tl.speed = 40;
    page.frame();
    expect(audio.playbackRate).toBe(4);
    page.tl.reversed = true;
    page.frame();
    expect(audio.paused).toBe(true);
    page.tl.reversed = false;
    page.frame();
    expect(audio.paused).toBe(false);
    page.tl.completed = true;
    page.frame();
    expect(audio.paused).toBe(true);
  });

  it("pauses while the page is hidden", () => {
    const page = load();
    const audio = page.audios[0]!;
    page.tl.paused = false;
    page.frame();
    page.hide();
    page.frame();
    expect(audio.paused).toBe(true);
  });

  it("waits for the viewer's first gesture when the browser refuses to autoplay", async () => {
    const page = load();
    const audio = page.audios[0]!;
    audio.rejectPlay = "NotAllowedError";
    page.tl.paused = false;
    page.frame();
    await Promise.resolve();
    page.frame();
    page.frame();
    expect(audio.plays).toBe(1);
    audio.rejectPlay = null;
    page.gesture();
    page.frame();
    expect(audio.plays).toBe(2);
    expect(audio.paused).toBe(false);
  });

  it("gives up for good when the runtime has no soundtrack for the page", () => {
    const page = load();
    const audio = page.audios[0]!;
    audio.listeners.error?.forEach((handler) => handler());
    page.tl.paused = false;
    page.frame();
    page.frame();
    expect(audio.plays).toBe(0);
  });
});
