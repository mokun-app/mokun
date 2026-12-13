/** The face of talk mode. The runtime sends the phase; `idle` is the being before a conversation starts. */
export const TALK_BEING_PHASES = [
  "idle",
  "listening",
  "thinking",
  "speaking",
  "interrupted"
] as const;

export type TalkBeingPhase = (typeof TALK_BEING_PHASES)[number];

/**
 * A held pose in design units of the 210-unit orb (the CSS scales them with the orb's size):
 * the eye pill's height, its lift above the orb centre, and the body scale.
 */
export interface TalkBeingPose {
  readonly eyeHeight: number;
  readonly eyeLift: number;
  readonly scale: number;
}

const POSES: Readonly<Record<TalkBeingPhase, TalkBeingPose>> = {
  idle: { eyeHeight: 20, eyeLift: 7, scale: 1 },
  listening: { eyeHeight: 22, eyeLift: 9, scale: 1 },
  thinking: { eyeHeight: 16, eyeLift: 13, scale: 1 },
  speaking: { eyeHeight: 26, eyeLift: 7, scale: 1 },
  interrupted: { eyeHeight: 30, eyeLift: 6, scale: 0.86 }
};

export function talkBeingPose(phase: TalkBeingPhase): TalkBeingPose {
  return POSES[phase];
}

/** Clamps an audio level to 0…1; a missing or non-finite level is `undefined` (the being talks on its own rhythm). */
export function normalizeTalkLevel(level: number | undefined): number | undefined {
  if (level === undefined || !Number.isFinite(level)) return undefined;
  return Math.min(1, Math.max(0, level));
}
