/**
 * The agent's view of a motion page (`design-pack/parts/motion-kit.js`): the
 * film's length, scenes and time, and how to seek, play and pause it. The kit's
 * `window.__mokunMotion` lives in the page's JavaScript world, which the Mac
 * agent does not share (its own content world) — so a small bridge script runs
 * in the page's world and talks to the agent through the DOM both worlds see:
 * the state as an attribute of `<html>` plus an event, a command the same way.
 * One path for every host; the agent never touches the page's globals.
 */

import {
  parseDesignPreviewMotionState,
  type DesignPreviewMotionCommand,
  type DesignPreviewMotionState
} from "./protocol.js";

/**
 * How often a playing film reports its time; seeks, pauses and plays report at
 * once.
 * @provenance design
 */
const PLAYING_REPORT_MS = 250;

/**
 * How often the bridge looks at the film (a late registration, a page that scrubs itself).
 * @provenance design
 */
const BRIDGE_POLL_MS = 100;

/** Attribute and event names both sides agree on; handed to the bridge when it is injected. */
export const MOTION_BRIDGE_NAMES = {
  /** `<html>` attribute carrying the film's state as JSON. */
  stateAttribute: "data-mokun-motion-state",
  stateEvent: "mokun-motion-state",
  /** `<html>` attribute carrying a command: `seek:<seconds>`, `play` or `pause`. */
  commandAttribute: "data-mokun-motion-command",
  commandEvent: "mokun-motion-command",
  playingReportMs: PLAYING_REPORT_MS,
  pollMs: BRIDGE_POLL_MS
} as const;

/** What the bridge touches of the page's world. */
interface BridgeTimeline {
  currentTime?: number;
  iterationCurrentTime?: number;
  paused?: boolean;
  completed?: boolean;
  play(): void;
  pause(): void;
}

interface BridgeWindow {
  document: Document;
  Event: typeof Event;
  performance: { now(): number };
  setInterval(handler: () => void, ms: number): number;
  anime?: { engine?: { timeUnit?: string } };
  __mokunMotion?: {
    duration: number;
    timeline: BridgeTimeline;
    scenes(): Array<{ id: string; at: number }>;
    seek(seconds: number): void;
  };
}

/**
 * Runs in the PAGE's world (the agent injects its source). Self-contained: no
 * import, nothing outside its own body — it is serialised with `toString()`.
 */
export function mokunMotionBridge(win: BridgeWindow, names: typeof MOTION_BRIDGE_NAMES): void {
  const doc = win.document;
  const root = doc.documentElement;
  let lastStructure = "";
  let lastTime = -1;
  let lastAt = -1e9;

  const read = () => {
    const kit = win.__mokunMotion;
    const timeline = kit && kit.timeline;
    if (!kit || !timeline || !(kit.duration > 0)) return null;
    const engine = win.anime && win.anime.engine;
    const unit = engine && engine.timeUnit === "s" ? 1 : 1000;
    const clock =
      typeof timeline.iterationCurrentTime === "number"
        ? timeline.iterationCurrentTime
        : timeline.currentTime;
    const seconds = Number(clock) / unit;
    const time = Math.min(kit.duration, Math.max(0, Number.isFinite(seconds) ? seconds : 0));
    return {
      duration: kit.duration,
      scenes: kit.scenes(),
      time: Math.round(time * 1000) / 1000,
      playing: timeline.paused === false && timeline.completed !== true
    };
  };

  const publish = (now: boolean) => {
    const state = read();
    if (!state) return;
    const structure = JSON.stringify([state.duration, state.scenes, state.playing]);
    const changed = structure !== lastStructure;
    const at = win.performance.now();
    if (!now && !changed) {
      if (state.time === lastTime) return;
      if (state.playing && at - lastAt < names.playingReportMs) return;
    }
    lastStructure = structure;
    lastTime = state.time;
    lastAt = at;
    root.setAttribute(names.stateAttribute, JSON.stringify(state));
    doc.dispatchEvent(new win.Event(names.stateEvent));
  };

  doc.addEventListener(names.commandEvent, () => {
    const kit = win.__mokunMotion;
    if (!kit) return;
    const [verb, argument] = String(root.getAttribute(names.commandAttribute)).split(":");
    if (verb === "seek" && Number.isFinite(Number(argument))) {
      kit.seek(Number(argument));
    } else if (verb === "play") {
      const state = read();
      if (state && state.time >= state.duration - 0.001) kit.seek(0);
      kit.timeline.play();
    } else if (verb === "pause") {
      kit.timeline.pause();
    }
    publish(true);
  });
  win.setInterval(() => publish(false), names.pollMs);
  publish(true);
}

/** The text of the DOM command a host command becomes. */
export function motionCommandText(command: DesignPreviewMotionCommand): string {
  return command.command === "seek" ? `seek:${command.time}` : command.command;
}

/** Reports a motion page's film to the host and moves it on the host's command. */
export class MotionSync {
  private bridged = false;
  private last = "";

  constructor(
    private readonly win: Window,
    private readonly send: (state: DesignPreviewMotionState) => void
  ) {}

  /** Start the bridge once the page marks a film (`data-duration` on `<html>`, written when the kit registers). */
  watch(): void {
    const { document: doc } = this.win;
    const root = doc.documentElement;
    if (this.bridged || !root || !root.hasAttribute("data-duration")) return;
    this.bridged = true;
    doc.addEventListener(MOTION_BRIDGE_NAMES.stateEvent, () => this.report());
    const script = doc.createElement("script");
    script.textContent = `(${mokunMotionBridge.toString()})(window, ${JSON.stringify(MOTION_BRIDGE_NAMES)});`;
    (doc.head ?? root).appendChild(script);
    script.remove();
  }

  go(command: DesignPreviewMotionCommand): void {
    const { document: doc } = this.win;
    if (!this.bridged) return;
    doc.documentElement.setAttribute(
      MOTION_BRIDGE_NAMES.commandAttribute,
      motionCommandText(command)
    );
    doc.dispatchEvent(new Event(MOTION_BRIDGE_NAMES.commandEvent));
  }

  private report(): void {
    const raw = this.win.document.documentElement.getAttribute(MOTION_BRIDGE_NAMES.stateAttribute);
    if (!raw || raw === this.last) return;
    this.last = raw;
    const state = parseDesignPreviewMotionState(raw);
    if (state) this.send(state);
  }
}
