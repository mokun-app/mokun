/**
 * The motion bridge and the agent half that talks to it, run against a fake
 * page (no browser): the bridge source is injected the way the agent injects
 * it into a real page, so serialising it with `toString()` is covered too.
 */

import { describe, expect, it } from "vitest";

import { MOTION_BRIDGE_NAMES, MotionSync } from "./motion-sync.js";
import type { DesignPreviewMotionState } from "./protocol.js";

const SCENES = [
  { id: "hook", at: 0 },
  { id: "reveal", at: 3.2 },
  { id: "outro", at: 9.5 }
];

class FakeElement {
  private readonly attributes = new Map<string, string>();
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

/** A registered film as the motion kit exposes it; `advance` is the page's clock running. */
function fakeFilm(durationSeconds = 12) {
  let milliseconds = 0;
  let paused = true;
  return {
    timeline: {
      get currentTime() {
        return milliseconds;
      },
      get paused() {
        return paused;
      },
      completed: false,
      play: () => {
        paused = false;
      },
      pause: () => {
        paused = true;
      }
    },
    duration: durationSeconds,
    scenes: () => SCENES.map((scene) => ({ ...scene })),
    seek(seconds: number) {
      paused = true;
      milliseconds = seconds * 1000;
    },
    advance(ms: number) {
      if (!paused) milliseconds += ms;
    }
  };
}

function fakePage(film?: ReturnType<typeof fakeFilm>) {
  const doc = Object.assign(new EventTarget(), {
    documentElement: new FakeElement(),
    head: {
      appendChild(script: { textContent: string }) {
        // The page's world: the injected source runs against the page's window.
        new Function("window", script.textContent)(win);
      }
    },
    createElement: () => ({ textContent: "", remove() {} })
  });
  const timers: Array<() => void> = [];
  const clock = { now: 0 };
  const win = {
    document: doc,
    Event,
    performance: { now: () => clock.now },
    setInterval: (handler: () => void) => timers.push(handler),
    __mokunMotion: film as unknown
  };
  const sent: DesignPreviewMotionState[] = [];
  const sync = new MotionSync(win as unknown as Window, (state) => sent.push(state));
  return {
    win,
    doc,
    sent,
    sync,
    clock,
    /** One look of the bridge at the film. */
    tick: () => timers.forEach((handler) => handler())
  };
}

describe("motion sync", () => {
  it("stays silent and injects nothing on a page that marks no film", () => {
    const { sync, sent, win } = fakePage();
    sync.watch();
    sync.go({ command: "play" });
    expect(sent).toEqual([]);
    expect(win.document.documentElement.hasAttribute(MOTION_BRIDGE_NAMES.commandAttribute)).toBe(
      false
    );
  });

  it("reports the film once it is registered, scenes sorted, time at 0 and not playing", () => {
    const page = fakePage(fakeFilm());
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    expect(page.sent).toEqual([{ duration: 12, scenes: SCENES, time: 0, playing: false }]);
    // Marked again by a later mutation: the bridge is not injected twice.
    page.sync.watch();
    page.tick();
    expect(page.sent).toHaveLength(1);
  });

  it("picks up a film registered after the page was marked", () => {
    const page = fakePage();
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    expect(page.sent).toEqual([]);
    page.win.__mokunMotion = fakeFilm();
    page.tick();
    expect(page.sent).toHaveLength(1);
  });

  it("throttles the time of a playing film to four reports a second and is exact on pause", () => {
    const film = fakeFilm();
    const page = fakePage(film);
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    page.sync.go({ command: "play" });
    expect(page.sent.at(-1)).toMatchObject({ time: 0, playing: true });
    const reports = page.sent.length;

    // Ten looks at 100 ms: the clock runs 1 s, three reports follow (every 250 ms or later).
    for (let step = 0; step < 10; step += 1) {
      film.advance(100);
      page.clock.now += 100;
      page.tick();
    }
    const timed = page.sent.slice(reports);
    expect(timed.length).toBe(3);
    expect(timed.every((state) => state.playing)).toBe(true);
    expect(timed.map((state) => state.time)).toEqual([0.3, 0.6, 0.9]);

    film.advance(40);
    page.clock.now += 40;
    page.sync.go({ command: "pause" });
    expect(page.sent.at(-1)).toEqual({ duration: 12, scenes: SCENES, time: 1.04, playing: false });
  });

  it("seeks exactly, which pauses a playing film", () => {
    const film = fakeFilm();
    const page = fakePage(film);
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    page.sync.go({ command: "play" });
    page.sync.go({ command: "seek", time: 3.25 });
    expect(page.sent.at(-1)).toMatchObject({ time: 3.25, playing: false });
    expect(film.timeline.paused).toBe(true);
    page.sync.go({ command: "seek", time: 99 });
    expect(page.sent.at(-1)).toMatchObject({ time: 12 });
  });

  it("plays a film that has ended from its start", () => {
    const film = fakeFilm();
    const page = fakePage(film);
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    page.sync.go({ command: "seek", time: 12 });
    page.sync.go({ command: "play" });
    expect(page.sent.at(-1)).toMatchObject({ time: 0, playing: true });
  });

  it("reads a timeline that counts seconds", () => {
    const film = fakeFilm();
    const page = fakePage(film);
    Object.assign(page.win, { anime: { engine: { timeUnit: "s" } } });
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    page.sync.go({ command: "seek", time: 2 });
    // The fake counts milliseconds; read as seconds, 2000 is far past the end and clamps to it.
    expect(page.sent.at(-1)).toMatchObject({ time: 12 });
  });

  it("drops a state the page forged", () => {
    const page = fakePage(fakeFilm());
    page.doc.documentElement.setAttribute("data-duration", "12");
    page.sync.watch();
    const reports = page.sent.length;
    const forge = (value: string) => {
      page.doc.documentElement.setAttribute(MOTION_BRIDGE_NAMES.stateAttribute, value);
      page.doc.dispatchEvent(new Event(MOTION_BRIDGE_NAMES.stateEvent));
    };
    forge("{not json");
    forge(JSON.stringify({ duration: -4, scenes: [], time: 1, playing: true }));
    forge(JSON.stringify({ duration: 5, scenes: [{ id: "x", at: 99 }], time: 1 }));
    expect(page.sent.slice(reports)).toEqual([
      { duration: 5, scenes: [], time: 1, playing: false }
    ]);
  });
});
