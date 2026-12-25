// Finds where a piece of music can loop: the exact tempo, then the stretches as long as the Short whose
// end sounds most like their beginning. Prints candidates for the table in music.js.
//   node marketing/youtube/music-loops.mjs [id …]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MUSIC } from "./music.js";
import { pace } from "./kit/beats.js";

const RATE = 22050;
const HOP = 256;
const fileOf = (track) => fileURLToPath(new URL(`music/${track.file}.mp3`, import.meta.url));

function decode(file) {
  const run = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"],
    { maxBuffer: 1 << 30 }
  );
  if (run.status !== 0) throw new Error(`${file}: ${run.stderr}`);
  const bytes = Uint8Array.from(run.stdout);
  return new Float32Array(bytes.buffer, 0, bytes.length >> 2);
}

/** Magnitudes of one Hann-windowed frame (radix-2, `n` a power of two). */
function spectrum(x, from, n) {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let k = 0; k < bits; k++) r |= ((i >> k) & 1) << (bits - 1 - k);
    re[r] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos((-2 * Math.PI * k) / size);
      const wi = Math.sin((-2 * Math.PI * k) / size);
      for (let i = k; i < n; i += size) {
        const j = i + half;
        const tr = re[j] * wr - im[j] * wi;
        const ti = re[j] * wi + im[j] * wr;
        re[j] = re[i] - tr;
        im[j] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
    }
  }
  return Float64Array.from({ length: n / 2 }, (_, i) => Math.hypot(re[i], im[i]));
}

/** How much louder each frame is than the one before, summed over the spectrum. */
function onsets(x) {
  const flux = [];
  let last = null;
  for (let i = 0; i + 1024 < x.length; i += HOP) {
    const now = spectrum(x, i, 1024).map((v) => Math.log1p(v * 20));
    flux.push(last ? now.reduce((s, v, k) => s + Math.max(0, v - last[k]), 0) : 0);
    last = now;
  }
  const mean = flux.reduce((a, b) => a + b, 0) / flux.length;
  return flux.map((v) => v - mean);
}

/** The beat grid that collects the most onsets, near the tempo the composer gives. */
function grid(flux, bpm) {
  const at = (sec) => flux[Math.round((sec * RATE - 512) / HOP)] ?? 0;
  const end = (flux.length * HOP) / RATE;
  const score = (period, phase) => {
    let sum = 0;
    let n = 0;
    for (let t = phase; t < end; t += period, n++)
      sum += Math.max(at(t - 0.012), at(t), at(t + 0.012));
    return sum / n;
  };
  let best = { s: -Infinity };
  const sweep = (from, to, step, phaseStep) => {
    for (let b = from; b <= to; b += step)
      for (let p = 0; p < 60 / b; p += phaseStep) {
        const s = score(60 / b, p);
        if (s > best.s) best = { s, bpm: b, phase: p };
      }
  };
  sweep(bpm - 3, bpm + 3, 0.04, 0.02);
  sweep(best.bpm - 0.05, best.bpm + 0.05, 0.004, 0.005);
  return best;
}

/** What each half beat sounds like: twelve pitch classes, and how loud bass, middle and top are. */
function portrait(x, { bpm, phase }) {
  const half = 30 / bpm;
  const out = [];
  for (let t = phase; (t + half) * RATE < x.length; t += half) {
    const mag = spectrum(x, Math.floor(t * RATE), 4096);
    const v = new Float64Array(15);
    for (let k = 8; k < 800; k++) {
      const f = (k * RATE) / 4096;
      v[(((Math.round(12 * Math.log2(f / 440)) + 69) % 12) + 12) % 12] += mag[k];
      v[f < 160 ? 12 : f < 1500 ? 13 : 14] += mag[k] * 0.4;
    }
    out.push(v);
  }
  return out;
}

const cosine = (a, b) => {
  let ab = 0;
  let aa = 1e-9;
  let bb = 1e-9;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb);
};
const level = (v) => Math.hypot(...v);

// How strongly each step of a major and a minor scale is felt (Krumhansl and Kessler, 1982).
const MODES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
};

function keyOf(frames) {
  const sum = Array.from({ length: 12 }, (_, i) => frames.reduce((s, v) => s + v[i], 0));
  const centred = (v) => v.map((x) => x - v.reduce((a, b) => a + b, 0) / v.length);
  const all = Object.entries(MODES).flatMap(([mode, weights]) =>
    sum.map((_, tonic) => ({
      tonic,
      mode,
      fit: cosine(centred(sum.map((_, i) => sum[(i + tonic) % 12])), centred(weights))
    }))
  );
  all.sort((a, b) => b.fit - a.fit);
  return `${all[0].tonic} ${all[0].mode} ${all[0].fit.toFixed(2)}, then ${all[1].tonic} ${all[1].mode} ${all[1].fit.toFixed(2)}`;
}

const ids = process.argv.slice(2);
for (const [id, track] of Object.entries(MUSIC)) {
  if (ids.length > 0 && !ids.includes(id)) continue;
  if (!existsSync(fileOf(track))) {
    console.log(`${id}: ${track.file} is not here`);
    continue;
  }
  const x = decode(fileOf(track));
  const flux = onsets(x);
  const beat = grid(flux, track.bpm);
  const p = portrait(x, beat);
  const loud = p.map(level);
  const mean = loud.reduce((a, b) => a + b, 0) / loud.length;
  // The first beat of a bar carries the bass and the chord change.
  const accent = [0, 1, 2, 3].map((o) => {
    let sum = 0;
    for (let i = 8 + o * 2; i < p.length; i += 8)
      sum += (1 - cosine(p[i], p[i - 2])) * mean + p[i][12];
    return sum / (p.length / 8);
  });
  const down = accent.indexOf(Math.max(...accent));
  const found = [];
  const { default: short } = await import(`./shorts/${id}.js`);
  const span = pace(short.holds).beats * 2;
  for (let i = 16 + down * 2; i + span + 8 < p.length; i += 8) {
    // The bar before the seam and the bar after it, against the same bars one loop later.
    let same = 0;
    for (let k = -8; k < 8; k++) same += cosine(p[i + k], p[i + k + span]);
    const body = loud.slice(i, i + span);
    found.push({
      from: beat.phase + (i / 2) * (60 / beat.bpm),
      same: same / 16,
      quietest: Math.min(...body) / mean,
      loud: body.reduce((a, b) => a + b, 0) / span / mean
    });
  }
  found.sort((a, b) => b.same + b.loud * 0.03 - (a.same + a.loud * 0.03));
  console.log(
    `${id}  ${track.title}  ${beat.bpm.toFixed(3)} BPM (given ${track.bpm})  bar accents ${accent.map((a) => (a / mean).toFixed(2)).join(" ")}`
  );
  if (track.from !== undefined) {
    const i = Math.round(((track.from - beat.phase) * beat.bpm) / 30);
    console.log(`   key at ${track.from}: ${keyOf(p.slice(i, i + span))}`);
  }
  for (const f of found.slice(0, 5))
    console.log(
      `   from ${f.from.toFixed(3)}  same ${f.same.toFixed(3)}  loudness ${f.loud.toFixed(2)}  quietest ${f.quietest.toFixed(2)}`
    );
}
