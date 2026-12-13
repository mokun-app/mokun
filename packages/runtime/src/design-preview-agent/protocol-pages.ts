/** The deck and motion pages' wire: their host commands and the motion report with its tolerant reader. */

import { finite, messageRecord, record } from "./protocol-values.js";

/** A host's request to move a deck page's stage; `index` is zero-based. */
export type DesignPreviewDeckCommand =
  | { command: "next" }
  | { command: "prev" }
  | { command: "goto"; index: number };

/** A motion page's seek, play or pause; `time` is seconds, clamped to the film. */
export type DesignPreviewMotionCommand =
  | { command: "seek"; time: number }
  | { command: "play" }
  | { command: "pause" };

/** A `scene:<id>` label of a motion page's timeline, `at` in seconds. */
export interface DesignPreviewMotionScene {
  id: string;
  at: number;
}

/** What a motion page (one that registered a timeline with the motion kit) is doing, in seconds. */
export interface DesignPreviewMotionState {
  duration: number;
  /** Sorted by `at`. */
  scenes: DesignPreviewMotionScene[];
  time: number;
  playing: boolean;
}

/**
 * Scenes a motion report keeps; a page's further labels are dropped.
 * @provenance cap
 */
const MOTION_SCENE_LIMIT = 200;
/**
 * Longest scene id a motion report keeps.
 * @provenance cap
 */
const MOTION_ID_CHARS = 80;

/**
 * A motion report (an object or a JSON string), decoded tolerantly (the page can forge one): a film of positive length, scenes with an id and a
 * time inside it sorted by time, the time clamped to the film; null when it is not one.
 */
export function parseDesignPreviewMotionState(raw: unknown): DesignPreviewMotionState | null {
  const msg = messageRecord(raw);
  const duration = finite(msg?.duration);
  const time = finite(msg?.time);
  if (!msg || duration === null || duration <= 0 || time === null) return null;
  const scenes = (Array.isArray(msg.scenes) ? msg.scenes : []).flatMap(
    (entry): DesignPreviewMotionScene[] => {
      const scene = record(entry);
      const at = finite(scene?.at);
      return typeof scene?.id === "string" &&
        scene.id &&
        scene.id.length <= MOTION_ID_CHARS &&
        at !== null &&
        at >= 0 &&
        at <= duration
        ? [{ id: scene.id, at }]
        : [];
    }
  );
  scenes.sort((a, b) => a.at - b.at);
  return {
    duration,
    scenes: scenes.slice(0, MOTION_SCENE_LIMIT),
    time: Math.min(duration, Math.max(0, time)),
    playing: msg.playing === true
  };
}

/** The scene a moment belongs to: the last one at or before `at` (scenes sorted by time); undefined before the first. */
export function designPreviewMotionSceneAt(
  scenes: readonly DesignPreviewMotionScene[],
  at: number
): string | undefined {
  let found: string | undefined;
  for (const scene of scenes) {
    if (scene.at > at) break;
    found = scene.id;
  }
  return found;
}
