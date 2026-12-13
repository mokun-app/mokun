// Soundtrack for the promo, synthesized from code: a warm pad, a soft plucked
// arpeggio, a sub bass and a breath of noise at every scene change. No samples,
// no randomness outside one seeded generator — the same input gives the same WAV.

const RATE = 48_000;
const BEAT = 60 / 80; // 80 BPM
const BAR = BEAT * 4;

// D major, four bars: Dmaj9 · Bm9 · Gmaj9 · A6/9 (MIDI notes).
const CHORDS = [
  { root: 38, pad: [57, 61, 64, 66], arp: [62, 66, 69, 73, 76, 73, 69, 66] },
  { root: 35, pad: [57, 59, 62, 66], arp: [59, 62, 66, 69, 73, 69, 66, 62] },
  { root: 31, pad: [55, 59, 62, 66], arp: [59, 62, 67, 71, 74, 71, 67, 62] },
  { root: 33, pad: [57, 59, 61, 66], arp: [57, 61, 64, 69, 71, 69, 64, 61] }
];

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (p) => p * p * (3 - 2 * p);

function seeded(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Adds one enveloped voice; `shape(phase)` returns the waveform in -1..1. */
function voice(out, { start, length, freq, gain, pan, attack, release, shape }) {
  const from = Math.max(0, Math.floor(start * RATE));
  const to = Math.min(out.left.length, Math.floor((start + length) * RATE));
  const left = gain * Math.cos((pan + 1) * (Math.PI / 4));
  const right = gain * Math.sin((pan + 1) * (Math.PI / 4));
  for (let i = from; i < to; i++) {
    const t = i / RATE - start;
    const env = smooth(clamp01(t / attack)) * smooth(clamp01((length - t) / release));
    const sample = shape(t * freq) * env;
    out.left[i] += sample * left;
    out.right[i] += sample * right;
  }
}

const padShape = (phase) => {
  const x = phase * 2 * Math.PI;
  return (Math.sin(x) + 0.32 * Math.sin(2 * x) + 0.12 * Math.sin(3 * x)) / 1.44;
};
const sineShape = (phase) => Math.sin(phase * 2 * Math.PI);
const pluckShape = (phase) => {
  const x = phase * 2 * Math.PI;
  return (Math.sin(x) + 0.25 * Math.sin(2 * x)) / 1.25;
};

function addPad(out, chord, start) {
  chord.pad.forEach((note, n) => {
    for (const detune of [-0.06, 0.06]) {
      voice(out, {
        start,
        length: BAR + 0.9,
        freq: hz(note + detune),
        gain: 0.05,
        pan: (n - 1.5) * 0.35 + detune * 4,
        attack: 0.9,
        release: 1.4,
        shape: padShape
      });
    }
  });
  voice(out, {
    start,
    length: BAR + 0.3,
    freq: hz(chord.root),
    gain: 0.16,
    pan: 0,
    attack: 0.08,
    release: 0.9,
    shape: sineShape
  });
}

function addArp(out, chord, start, notBefore) {
  chord.arp.forEach((note, step) => {
    const at = start + step * (BEAT / 2);
    if (at < notBefore) return;
    const length = 0.9;
    const from = Math.floor(at * RATE);
    const to = Math.min(out.left.length, Math.floor((at + length) * RATE));
    const pan = step % 2 === 0 ? -0.4 : 0.4;
    const gain = 0.075 * (step % 4 === 0 ? 1 : 0.72);
    for (let i = Math.max(0, from); i < to; i++) {
      const t = i / RATE - at;
      const env = clamp01(t / 0.004) * Math.exp(-t * 6.5);
      const sample = pluckShape(t * hz(note)) * env * gain;
      out.left[i] += sample * Math.cos((pan + 1) * (Math.PI / 4));
      out.right[i] += sample * Math.sin((pan + 1) * (Math.PI / 4));
    }
  });
}

/** A soft filtered-noise swell that peaks on the cut. */
function addWhoosh(out, at, rnd) {
  const length = 1.1;
  const from = Math.max(0, Math.floor((at - 0.6) * RATE));
  const to = Math.min(out.left.length, from + Math.floor(length * RATE));
  let low = 0;
  for (let i = from; i < to; i++) {
    const p = (i - from) / (to - from);
    const env = Math.sin(Math.PI * p) ** 2;
    low += (rnd() * 2 - 1 - low) * (0.01 + 0.04 * p);
    out.left[i] += low * env * 0.22;
    out.right[i] += low * env * 0.22;
  }
}

/** Two cross-fed delay lines: a little room without a reverb. */
function addSpace(out) {
  const taps = [Math.floor(0.375 * RATE), Math.floor(0.5625 * RATE)];
  for (let i = taps[1]; i < out.left.length; i++) {
    out.left[i] += out.right[i - taps[0]] * 0.26;
    out.right[i] += out.left[i - taps[1]] * 0.24;
  }
}

function toWav({ left, right }) {
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const scale = 0.7 / peak; // −3 dBFS
  const data = Buffer.alloc(left.length * 4);
  for (let i = 0; i < left.length; i++) {
    data.writeInt16LE(Math.round(left[i] * scale * 32767), i * 4);
    data.writeInt16LE(Math.round(right[i] * scale * 32767), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/**
 * @param {number} duration seconds
 * @param {number[]} cuts scene start times; each gets a swell
 * @param {number} arpFrom the arpeggio enters here (the logo reveal)
 */
export function synthesize(duration, cuts, arpFrom) {
  const samples = Math.ceil(duration * RATE);
  const out = { left: new Float32Array(samples), right: new Float32Array(samples) };
  const rnd = seeded(11);
  const outro = duration - 7;
  for (let bar = 0; bar * BAR < duration; bar++) {
    const start = bar * BAR;
    const chord = start >= outro ? CHORDS[0] : CHORDS[bar % CHORDS.length];
    addPad(out, chord, start);
    if (start < outro) addArp(out, chord, start, arpFrom);
  }
  cuts.filter((at) => at > 1).forEach((at) => addWhoosh(out, at, rnd));
  addSpace(out);
  const fadeIn = 1.2 * RATE;
  const fadeOut = 3 * RATE;
  for (let i = 0; i < samples; i++) {
    const gain = smooth(clamp01(i / fadeIn)) * smooth(clamp01((samples - i) / fadeOut));
    out.left[i] = Math.tanh(out.left[i] * 1.4) * gain;
    out.right[i] = Math.tanh(out.right[i] * 1.4) * gain;
  }
  return toWav(out);
}
