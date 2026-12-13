/**
 * A motion page's film as the Design preview shows it: the state the page
 * agent reports (`motion`, seconds), the moment a comment pin carries (`at`,
 * `scene`) and how both read on screen. The decoders and the scene lookup are
 * the runtime's (`@mokun/runtime/design-preview-agent`); this is the
 * client's presentation of them. Pure.
 */

import {
  designPreviewMotionSceneAt,
  type DesignPreviewMotionCommand,
  type DesignPreviewMotionScene,
  type DesignPreviewMotionState
} from "@mokun/runtime/design-preview-agent";

export type DesignMotionState = DesignPreviewMotionState;

/** A motion page's film with the way to move it: what the transport bar is given. */
export interface DesignMotionTransport {
  state: DesignMotionState;
  onGo: (command: DesignPreviewMotionCommand) => void;
  /** Open comments of the page that carry a moment, drawn on the scrubber. */
  marks?: readonly DesignFilmMark[];
  /** A mark was clicked (the bar already sought): the page panel shows its Comments. */
  onMark?: (mark: DesignFilmMark) => void;
}

/** An open comment on the scrubber: `n` is the number its pin carries on the page and in the panel. */
export interface DesignFilmMark {
  id: string;
  n: number;
  at: number;
}

/** Where in the film a pin was placed: the time and the scene it falls in (none before the first). */
export interface DesignMotionMoment {
  at: number;
  scene?: string;
}

/** "0:03.2": minutes, seconds and tenths, cut (not rounded) so the display never runs ahead of the film. */
export function formatMotionTime(seconds: number): string {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6));
  const whole = Math.floor(tenths / 10);
  const rest = String(whole % 60).padStart(2, "0");
  return `${Math.floor(whole / 60)}:${rest}.${tenths % 10}`;
}

/** The moment a pin placed now carries; null when the page has no film. */
export function motionMomentAt(state: DesignMotionState | null): DesignMotionMoment | null {
  if (!state) return null;
  const scene = designPreviewMotionSceneAt(state.scenes, state.time);
  return { at: state.time, ...(scene ? { scene } : {}) };
}

/** "0:03.2 · hook" (the scene only when there is one); null for a pin without a moment. */
export function motionMomentText(pin: {
  at?: number | undefined;
  scene?: string | undefined;
}): string | null {
  if (pin.at === undefined) return null;
  const time = formatMotionTime(pin.at);
  return pin.scene ? `${time} · ${pin.scene}` : time;
}

/** The scene the film is in at `time`; undefined before the first. */
export function motionSceneAt(state: DesignMotionState, time: number): string | undefined {
  return designPreviewMotionSceneAt(state.scenes, time);
}

/** The 1-based number of the scene the film is in at `time` (the rule of `motionSceneAt`); null before the first. */
export function motionSceneNumber(state: DesignMotionState, time: number): number | null {
  const count = state.scenes.filter((scene) => scene.at <= time).length;
  return count > 0 ? count : null;
}

/** The same film in the same state: a report that changed nothing needs no new render. */
export function sameMotionState(a: DesignMotionState | null, b: DesignMotionState | null): boolean {
  if (a === null || b === null) return a === b;
  const same = (x: DesignPreviewMotionScene, y: DesignPreviewMotionScene): boolean =>
    x.id === y.id && x.at === y.at;
  return (
    a.duration === b.duration &&
    a.time === b.time &&
    a.playing === b.playing &&
    a.scenes.length === b.scenes.length &&
    a.scenes.every((scene, index) => {
      const other = b.scenes[index];
      return other !== undefined && same(scene, other);
    })
  );
}

/**
 * Where a scene's mark sits along a native range input, as a CSS `left`: the
 * thumb's centre travels between half a thumb from each end, not the full
 * width, so a plain percentage drifts at both ends.
 */
export function motionMarkLeft(at: number, duration: number, thumbPx: number): string {
  const fraction = duration > 0 ? Math.min(1, Math.max(0, at / duration)) : 0;
  return `calc(${fraction * 100}% + ${(0.5 - fraction) * thumbPx}px)`;
}
