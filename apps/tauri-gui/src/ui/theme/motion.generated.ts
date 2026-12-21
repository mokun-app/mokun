// GENERATED from contracts/motion.json by scripts/design/generate-motion.mjs — do not edit; run `npm run motion:generate`.

/** Timed steps: length in ms and the CSS cubic-bezier control points. */
export const MOTION_STEPS = {
  quick: { durationMs: 120, curve: [0, 0, 0.58, 1] as const },
  standard: { durationMs: 180, curve: [0.42, 0, 0.58, 1] as const },
  fade: { durationMs: 350, curve: [0, 0, 0.58, 1] as const },
  zoom: { durationMs: 280, curve: [0.42, 0, 0.58, 1] as const }
} as const;

/** Springs: SwiftUI response / damping, the CSS `linear()` easing sampled from them and its settle time in ms. */
export const MOTION_SPRINGS = {
  press: {
    response: 0.22,
    damping: 0.7,
    scale: 0.97,
    settleMs: 248,
    easing:
      "linear(0, 0.014, 0.053, 0.109, 0.178, 0.254, 0.334, 0.416, 0.495, 0.571, 0.642, 0.708, 0.767, 0.819, 0.866, 0.905, 0.939, 0.967, 0.989, 1.007, 1.021, 1.032, 1.039, 1.043, 1.045, 1.046, 1.045, 1.043, 1.04, 1.037, 1.034, 1.03, 1.026, 1.023, 1.019, 1.016, 1.013, 1.01, 1.008, 1.006, 1)"
  },
  send: {
    response: 0.34,
    damping: 0.82,
    settleMs: 341,
    easing:
      "linear(0, 0.011, 0.042, 0.086, 0.14, 0.201, 0.265, 0.331, 0.396, 0.46, 0.521, 0.578, 0.632, 0.681, 0.727, 0.767, 0.804, 0.837, 0.865, 0.89, 0.912, 0.931, 0.947, 0.96, 0.972, 0.981, 0.989, 0.995, 1, 1.003, 1.006, 1.008, 1.01, 1.011, 1.011, 1.011, 1.011, 1.011, 1.01, 1.009, 1)"
  }
} as const;

/** The entrance of an element on a quiet surface: opacity 0 to 1 and a rise in px over `quick`. */
export const MOTION_APPEAR = { step: "quick", rise: 4 } as const;

/** Content replaced in place cross-fades over `quick`. */
export const MOTION_SWAP = { step: "quick" } as const;

/** Live indicator breathing and caret blink, in seconds; opacity floor of the breath. */
export const MOTION_ALIVE = { breathPeriodS: 2.8, minOpacity: 0.25, caretPeriodS: 1.6 } as const;

/** A line of text replaced in place: the changed part leaves (lift and blur in px) and the new part arrives after `delayMs` (drop and blur in px). */
export const MOTION_SLIDE = {
  out: { durationMs: 200, curve: [0.4, 0, 1, 1] as const, lift: 6, blur: 2 },
  in: { durationMs: 620, delayMs: 140, curve: [0.16, 1, 0.3, 1] as const, drop: 8, blur: 3 }
} as const;
