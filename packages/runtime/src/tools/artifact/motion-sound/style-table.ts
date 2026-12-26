// The rule-based music styles, one arrangement each; the shape of a style is in styles.ts.
import type { Style } from "./styles.js";

export const STYLES: Readonly<Record<string, Style>> = {
  mallet: {
    about: "mallets, kalimba and e-piano re-voiced every scene; friendly explainer",
    floor: 0.45,
    scale: "major",
    roots: [65, 67, 62],
    bpm: [96, 112],
    loops: [
      [0, 4, 5, 3],
      [0, 5, 3, 4]
    ],
    kit: "clean",
    pad: ["pad", 0.055, -1],
    leads: ["marimba", "vibes", "rhodes", "harp", "marimba", "vibes"],
    rotate: true,
    shine: true,
    bass: [["bass", "x.......x.......", 0.4, 0.12, -2]],
    drums: [
      ["kick", "x.......x.......", 0.6, 0.3],
      ["kick", "....x.......x...", 0.9, 0.3],
      ["hat", "..x...x...x...x.", 0.6, 0.11, 0, 0.3],
      ["clap", "....x.......x...", 0.75, 0.13, 0, -0.1]
    ],
    arp: [["lead", "0.1.2.1.3.4.5.4.", 0.5, 0.06, 0]]
  },
  pulse: {
    about: "clean synth-pop pulse: sidechained pad, offbeat synth bass, four on the floor",
    floor: 0.55,
    scale: "major",
    roots: [57, 60, 62, 64],
    bpm: [116, 124],
    loops: [
      [0, 5, 3, 4],
      [5, 3, 0, 4],
      [0, 4, 5, 3]
    ],
    ext: 9,
    kit: "clean",
    pad: ["warmpad", 0.07, -1],
    pump: 0.75,
    leads: ["synpluck"],
    reverb: [0.16, 1.2],
    stab: "synpluck",
    bass: [["synbass", ["..x...x...x...x.", "..x...x...x.x.x."], 0.3, 0.13, -2]],
    drums: [
      ["kick", "x...x...x...x...", 0.55, 0.3],
      ["clap", "....x.......x...", 0.7, 0.12],
      ["hat808", "..x...x...x...x.", 0.45, 0.07, 0, 0.3],
      ["shaker", "x.xxx.xxx.xxx.xx", 0.8, 0.03, 0, -0.3]
    ],
    arp: [["synpluck", "0213021302130213", 0.6, 0.03, -1]],
    fill: { snare: "........x.x.xxxx" },
    variants: {
      dark: {
        scale: "minor",
        loops: [
          [0, 5, 2, 6],
          [0, 3, 5, 4]
        ],
        leads: ["vibes"],
        about: "darker minor pulse"
      }
    }
  },
  lofi: {
    about: "dusty Rhodes ninths, swung boom-bap, vinyl crackle; cozy and human",
    scale: "major",
    roots: [60, 62, 63, 65],
    bpm: [78, 90],
    loops: [
      [1, 4, 0, 5],
      [3, 2, 1, 4],
      [0, 5, 1, 4]
    ],
    ext: 9,
    swing: 0.6,
    kit: "lofi",
    laidback: 0.02,
    walk: true,
    comp: [["rhodes", ["x...........x...", "x.........x....."], 0, 0.06, -1, 12]],
    leads: ["vibes"],
    melody: 0.55,
    bass: [["bass", ["x.....x...x.....", "x.........5....."], 0.35, 0.13, -2]],
    drums: [
      ["kicksoft", ["x.........x.....", "x......x..x....."], 0.45, 0.32],
      ["snarelofi", "....x.......x...", 0.5, 0.16],
      ["hat", "x.o.x.o.x.o.x.oo", 0.45, 0.06, 0, 0.25]
    ],
    reverb: [0.16, 1.1],
    master: { lp: 7000, drive: 1.5, crackle: 0.5 }
  },
  funk: {
    about: "dorian vamp, popping octave bass, clav on the sixteenths, brass stabs",
    floor: 0.55,
    scale: "dorian",
    roots: [57, 60, 62],
    bpm: [100, 112],
    loops: [
      [0, 0, 3, 3],
      [0, 3, 0, 4]
    ],
    ext: 7,
    swing: 0.54,
    kit: "clean",
    laidback: 0.01,
    walk: true,
    leads: ["brass"],
    stab: "brass",
    bass: [["bass", ["x..o..x.x..o.xo.", "x..o..x...x.o.x."], 0.3, 0.15, -2]],
    comp: [
      ["rhodes", "..x...x.x..x..x.", 0.45, 0.05, -1, 1],
      ["brass", ["x...............", "..........x....."], 0.8, 0.05, 0, 2]
    ],
    drums: [
      ["kick", ["x.....x...x.....", "x..x..x...x..x.."], 0.5, 0.3],
      ["snare", "....x..g.g..x...", 0.55, 0.14],
      ["hat", "xoxoxoxoxoxoxoxo", 0.5, 0.06, 0, 0.3],
      ["ohat", "..............x.", 0.8, 0.05, 0, 0.3]
    ],
    fill: { snare: "....x...x.x.xxxx" }
  },
  trap: {
    about: "half-time trap: sliding 808, rolling hats, snare on three, dark bells",
    floor: 0.55,
    scale: "minor",
    roots: [57, 58, 60, 61],
    bpm: [136, 150],
    loops: [
      [0, 5, 2, 6],
      [0, 3, 5, 4]
    ],
    kit: "clean",
    pad: ["strings", 0.03, -1],
    leads: ["flute"],
    melody: 0.6,
    bass: [["sub808", ["x......x..x.....", "x.....g.......x."], 0.4, 0.22, -2]],
    drums: [
      ["kick808", ["x......x..x.....", "x.....x.......x."], 0.5, 0.26],
      ["snare", "........x.......", 0.5, 0.15],
      ["clap", "........x.......", 0.6, 0.1],
      ["hat808", ["x.x.x.x.x.xrx.x.", "x.x.xtx.x.x.xrxx"], 0.45, 0.06, 0, 0.25]
    ],
    variants: {
      phonk: {
        leads: ["cowbell"],
        melody: 0,
        arp: [["cowbell", "0..0..0...0..0..", 0.45, 0.06, 1]],
        about: "phonk: pitched cowbell riff over the 808"
      }
    }
  },
  chiptune: {
    about: "8-bit: pulse-wave arps and lead, triangle bass, noise drums",
    floor: 0.55,
    scale: "major",
    roots: [60, 62, 64, 67],
    bpm: [128, 150],
    loops: [
      [0, 4, 5, 3],
      [0, 5, 3, 4],
      [5, 3, 0, 4]
    ],
    kit: "chip",
    human: 0,
    leads: ["sqlead"],
    melody: 0.55,
    reverb: [0.04, 1],
    bass: [["tri", "x.o.x.o.x.o.x.o.", 0.3, 0.16, -1]],
    arp: [["chip", "0123012301230123", 0.45, 0.03, 0]],
    drums: [
      ["kickchip", ["x.......x.......", "x...x...x...x..."], 0.55, 0.25],
      ["snarechip", "....x.......x...", 0.6, 0.1],
      ["hatchip", "..x...x...x...x.", 0.5, 0.06]
    ],
    fill: { snarechip: "........x.x.xxxx" }
  },
  ambient: {
    about: "no drums: slow pads, a low drone, glass twinkles in a big room",
    scale: "major",
    roots: [60, 62, 64],
    bpm: [64, 80],
    loops: [
      [0, 3],
      [0, 5],
      [3, 0]
    ],
    ext: 9,
    chordBars: 2,
    kit: "clean",
    pad: ["warmpad", 0.09, -1],
    leads: ["vibes"],
    reverb: [0.28, 1.5],
    master: { lp: 9000 },
    bass: [["sinebass", "x---------------", 0.35, 0.12, -2]],
    arp: [["vibes", ["0.......2.......", "....4.......3..."], 0.5, 0.045, 0]],
    comp: [["strings", "x---------------", 0.65, 0.03, 0, 32]]
  },
  piano: {
    about: "felt piano, broken chords and a simple tune, strings at the peak",
    scale: "major",
    roots: [60, 62, 64, 65],
    bpm: [72, 88],
    loops: [
      [0, 4, 5, 3],
      [0, 5, 3, 4],
      [3, 0, 4, 5]
    ],
    kit: "organic",
    leads: ["piano"],
    melody: 0.3,
    reverb: [0.2, 1.3],
    stab: "piano",
    arp: [["piano", ["0.2.4.2.0.2.4.2.", "0.2.4.5.4.2.0.2."], 0, 0.06, -1]],
    bass: [["piano", "x.......x.......", 0.4, 0.08, -2]],
    comp: [["strings", "x---------------", 0.7, 0.04, -1, 16]],
    drums: [["kicksoft", "x.......x.......", 0.85, 0.2]]
  },
  cinematic: {
    about: "hybrid trailer: string ostinato, taiko, horns, a braam on the drop",
    scale: "minor",
    roots: [57, 58, 60, 62],
    bpm: [84, 100],
    loops: [
      [0, 5, 2, 6],
      [0, 5, 3, 4],
      [0, 3, 5, 4]
    ],
    kit: "cinematic",
    pad: ["strings", 0.06, -1],
    leads: ["horn"],
    reverb: [0.3, 1.5],
    suck: 2,
    stab: "strings",
    arp: [["stacc", "0.00.00.0.00.00.", 0.35, 0.06, -1]],
    bass: [["lowstr", "x---------------", 0.3, 0.1, -2]],
    drums: [
      ["taiko", "x.....x.x.......", 0.6, 0.34],
      ["tom", "..........x..x.x", 0.8, 0.14],
      ["kick", "x.......x.......", 0.9, 0.3],
      ["snarebig", "....x.......x...", 0.9, 0.14]
    ],
    fill: { tom: "x.x.x.x.xxxxxxxx" }
  },
  pizzicato: {
    about: "pizzicato oom-pah, glockenspiel, finger snaps, a little swing",
    floor: 0.45,
    scale: "major",
    roots: [60, 62, 65, 67],
    bpm: [108, 124],
    loops: [
      [0, 3, 4, 0],
      [0, 5, 3, 4],
      [0, 4, 5, 3]
    ],
    swing: 0.55,
    kit: "organic",
    walk: true,
    leads: ["glock"],
    melody: 0.45,
    reverb: [0.14, 1],
    bass: [["pizz", "x.......5.......", 0, 0.12, -2]],
    comp: [["pizz", "....x.......x...", 0, 0.05, -1, 1]],
    arp: [["glock", "0.1.2.1.", 0.6, 0.022, 0]],
    drums: [
      ["snap", "....x.......x...", 0.5, 0.12],
      ["woodblock", "..x...x...x...x.", 0.7, 0.04, 0, 0.3]
    ]
  },
  acoustic: {
    about: "strummed guitar, claps, stomps and a shaker; indie and warm",
    floor: 0.45,
    scale: "major",
    roots: [60, 62, 64, 67],
    bpm: [96, 116],
    loops: [
      [0, 4, 5, 3],
      [0, 3, 0, 4],
      [5, 3, 0, 4]
    ],
    swing: 0.53,
    kit: "organic",
    walk: true,
    leads: ["glock"],
    melody: 0.6,
    reverb: [0.14, 1.1],
    strum: true,
    comp: [["guitar", ["x..x..x.x..x.x..", "x..x..x.x.x.x..."], 0, 0.05, -1, 2]],
    bass: [["bass", "x.......x.....5.", 0.4, 0.12, -2]],
    drums: [
      ["stomp", "x.......x.......", 0.45, 0.3],
      ["clap", "....x.......x...", 0.55, 0.13],
      ["shaker", "x.xxx.xxx.xxx.xx", 0.5, 0.035, 0, 0.3]
    ],
    variants: {
      ukulele: {
        comp: [["uke", "x.xx.xx.x.xx.xx.", 0, 0.045, 0, 1]],
        roots: [65, 67, 69],
        about: "ukulele strum, brighter and smaller"
      }
    }
  },
  guofeng: {
    about: "pentatonic tunes on guzheng and dizi over soft strings and frame drum",
    scale: "major",
    melodyScale: [0, 2, 4, 7, 9],
    roots: [60, 62, 64, 67],
    bpm: [76, 92],
    loops: [
      [3, 4, 2, 5],
      [0, 5, 3, 4],
      [5, 3, 4, 0]
    ],
    kit: "organic",
    pad: ["strings", 0.035, -1],
    leads: ["guzheng"],
    melody: 0.35,
    reverb: [0.22, 1.4],
    arp: [["guzheng", ["0.1.2.4.2.1.0.1.", "0.2.4.5.4.2.1.2."], 0, 0.055, -1]],
    bass: [["bass", "x.......x.......", 0.4, 0.1, -2]],
    drums: [
      ["frame", "x.....x...x.....", 0.55, 0.22],
      ["woodblock", "....x.......x...", 0.7, 0.04]
    ],
    variants: {
      dizi: {
        leads: ["dizi"],
        arp: [["harp", "0.1.2.4.2.1.0.1.", 0, 0.05, -1]],
        about: "flute leads, harp underneath; airy, calm"
      },
      erhu: {
        leads: ["erhu"],
        melody: 0.3,
        about: "erhu sings over guzheng and strings; nostalgic, warm"
      },
      guochao: {
        leads: ["guzheng", "dizi"],
        bpm: [88, 100],
        bass: [["sub808", "x......x..x.....", 0.4, 0.18, -2]],
        drums: [
          ["kick", "x...x...x...x...", 0.5, 0.28],
          ["clap", "....x.......x...", 0.6, 0.12],
          ["hat808", "..x...x...x...x.", 0.5, 0.06, 0, 0.25],
          ["frame", "......x.......x.", 0.55, 0.15]
        ],
        about: "guzheng and dizi over a modern beat"
      }
    }
  },
  synthwave: {
    about: "80s neon: driving saw bass eighths, supersaw pads, gated snare, arps",
    floor: 0.55,
    scale: "minor",
    roots: [57, 60, 62],
    bpm: [96, 110],
    loops: [
      [0, 5, 2, 6],
      [0, 3, 5, 4],
      [5, 2, 6, 0]
    ],
    kit: "clean",
    pad: ["supersaw", 0.045, -1],
    leads: ["saw"],
    melody: 0.6,
    reverb: [0.22, 1.3],
    stab: "supersaw",
    bass: [["synbass", "x.x.x.x.x.x.x.x.", 0.3, 0.13, -2]],
    arp: [["synpluck", "0123210301232103", 0.5, 0.03, -1]],
    drums: [
      ["kick", "x...x...x...x...", 0.5, 0.3],
      ["snaregated", "....x.......x...", 0.55, 0.15],
      ["hat", "..x...x...x...x.", 0.5, 0.07, 0, 0.3]
    ],
    fill: { tom: "........x.x.x.xx" }
  }
};
