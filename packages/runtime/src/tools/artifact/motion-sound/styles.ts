// The music styles and the product directions as data. A style is a small arrangement: instruments plus
// 16-step patterns per layer, each layer entering above an energy gate. Fields that are lists of
// options (roots, loops) are picked by the film's seed.
//
// Patterns have 16 steps (one bar); an array alternates bar by bar. Drums: x full, o medium, g ghost,
// r 32nd roll, t triplet roll. Bass: x root, o octave up, 5 fifth, 3 third, g slide to the root (808).
// Arp: digits index the chord's tones stacked upward (0 root, 1 third, 2 fifth, 3 root 8va). Comp: x
// plays the chord. '-' extends the previous note, '.' rests.

export type ScaleName = "major" | "minor" | "dorian";
/** Colour of the effects kit that plays under the music. */
export type KitName = "clean" | "chip" | "lofi" | "cinematic" | "organic";
export type Pattern = string | readonly string[];

/** A key: the root as a MIDI note and its scale. */
export interface KeyRef {
  root: number;
  scale: ScaleName;
}

/** [instrument, pattern, energy gate, gain, octave] */
export type BassLayer = readonly [string, Pattern, number, number, number];
/** [instrument, pattern, energy gate, gain, octave, length in sixteenths] */
export type CompLayer = readonly [string, Pattern, number, number, number, number];
/** [drum, pattern, energy gate, gain, unused, pan] */
export type DrumLayer = readonly [string, Pattern, number, number, number?, number?];

export interface Style {
  about: string;
  /** Opening energy: groove styles start with a beat from the first scene. */
  floor?: number;
  scale: ScaleName;
  /** Pitch classes (semitones from the root) the melody is snapped to. */
  melodyScale?: readonly number[];
  roots: readonly number[];
  bpm: readonly [number, number];
  loops: readonly (readonly number[])[];
  ext?: number;
  chordBars?: number;
  kit: KitName;
  swing?: number;
  laidback?: number;
  walk?: boolean;
  human?: number;
  /** [instrument, gain, octave] */
  pad?: readonly [string, number, number];
  pump?: number;
  leads: readonly string[];
  rotate?: boolean;
  shine?: boolean;
  melody?: number;
  /** [wet, size] */
  reverb?: readonly [number, number];
  stab?: string;
  /** Beats of breath before a drop. */
  suck?: number;
  strum?: boolean;
  leadOct?: number;
  bass?: readonly BassLayer[];
  comp?: readonly CompLayer[];
  drums?: readonly DrumLayer[];
  arp?: readonly BassLayer[];
  fill?: Readonly<Record<string, string>>;
  master?: { lp?: number; drive?: number; crackle?: number };
  variants?: Readonly<Record<string, Partial<Style>>>;
}

export const SCALES: Record<ScaleName, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10]
};

/** Product categories, three directions each; the film's seed picks one, `name:variant` selects a variant. */
export const PRODUCTS: Readonly<Record<string, { about: string; styles: readonly string[] }>> = {
  devtool: { about: "developer tools, productivity SaaS", styles: ["pulse", "lofi", "synthwave"] },
  ai: { about: "AI models, big launches", styles: ["cinematic", "ambient", "pulse:dark"] },
  hardware: { about: "hardware, devices, tech objects", styles: ["cinematic", "pulse", "piano"] },
  consumer: { about: "consumer apps, lifestyle", styles: ["acoustic", "funk", "mallet"] },
  cute: {
    about: "cute, pets, casual, toys",
    styles: ["pizzicato", "acoustic:ukulele", "chiptune"]
  },
  creative: { about: "creator and design tools", styles: ["lofi", "funk", "acoustic"] },
  game: { about: "games and entertainment", styles: ["chiptune", "synthwave", "trap"] },
  data: { about: "finance, data, enterprise", styles: ["pulse", "piano", "ambient"] },
  explainer: { about: "education, explainers, science", styles: ["mallet", "piano", "lofi"] },
  calm: { about: "health, meditation, quiet focus", styles: ["ambient", "piano", "guofeng:dizi"] },
  guofeng: {
    about: "Chinese culture and brands",
    styles: ["guofeng", "guofeng:erhu", "guofeng:guochao"]
  },
  hype: { about: "fashion, sport, high energy", styles: ["trap", "funk", "synthwave"] }
};

/** The brand motif: scale degrees and rhythm in sixteenths. Every motif ends on the chord root (0 or 7), so each statement resolves. */
export interface Motif {
  d: readonly number[];
  r: readonly number[];
}
export const MOTIFS: readonly Motif[] = [
  { d: [2, 3, 0], r: [2, 2, 4] },
  { d: [4, 2, 0], r: [2, 2, 4] },
  { d: [0, 2, 4, 7], r: [1, 1, 2, 4] },
  { d: [4, 5, 4, 0], r: [2, 1, 1, 4] },
  { d: [2, 1, 4, 0], r: [3, 1, 2, 4] },
  { d: [4, 7, 5, 7], r: [2, 2, 2, 4] },
  { d: [0, 4, 3, 2, 0], r: [2, 2, 1, 1, 4] },
  { d: [5, 4, 2, 0], r: [1, 1, 2, 4] },
  { d: [2, 4, 0], r: [3, 3, 4] },
  { d: [7, 4, 5, 2, 0], r: [2, 1, 1, 2, 4] }
];

export const DEFAULT_STYLE = "mallet";
export const ENDINGS = ["ring", "button", "stop"] as const;
export type Ending = (typeof ENDINGS)[number];
