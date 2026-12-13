// Motion time library MO: easings, springs, stepping, staggers. All pure functions of time (no clock is read), so they are deterministic.
// Convention: p is progress 0..1, t/lt are seconds.
//   Picking an ease: explainers (3b1b / whiteboard) use smooth/sineInOut so both ends settle; launch UI uses appleOut or a spring; kinetic type uses expoOut plus a spring;
//   collage (Vox) cameras use sineInOut or the long-tailed longTail, with paper stepping at 12 fps.
(() => {
const { clamp } = U;
const MO = window.MO = {};

// ---------- canvas size ----------
// Every library that uses the screen size (CAM / UI / CH / DG / CL) registers with U.onStage; clip.js calls U.setStage(w, h) once at boot, which also covers a vertical 1080×1920 film.
// The default stage is 1920×1080.
const stageHooks = [];
window.STAGE = { W: 1920, H: 1080 };
U.onStage = f => { stageHooks.push(f); };
U.setStage = (w, h) => { window.STAGE = { W: w, H: h }; stageHooks.forEach(f => f(w, h)); };

// ---------- time slices ----------
MO.seg = (t, a, b) => clamp((t - a) / (b - a));                          // [a,b] → 0..1
MO.at = (t, t0, dur) => clamp((t - t0) / dur);                           // [t0, t0+dur] → 0..1
// Stepped time: quantises continuous time to fps steps. Collage paper, typing and highlighter step "on twos" at 12 fps; the camera stays smooth at 60 fps.
MO.step = (t, fps = 12) => Math.floor(t * fps + 1e-6) / fps;

// ---------- manim easings (3b1b/manim rate_functions.py) ----------
// smooth = 6t⁵−15t⁴+10t³: velocity and acceleration are 0 at both ends. The default ease of explainer films.
MO.smooth = t => { t = clamp(t); return t * t * t * (10 - 15 * t + 6 * t * t); };
MO.thereAndBack = t => MO.smooth(t < 0.5 ? 2 * t : 2 * (1 - t));          // there and back (used by Indicate)
MO.doubleSmooth = t => t < 0.5 ? 0.5 * MO.smooth(2 * t) : 0.5 * (1 + MO.smooth(2 * t - 1));
// manim LaggedStart(lag_ratio=r): the local progress of child i of n at overall progress p. The total length is 1+(n-1)·r units and child i occupies [i·r, i·r+1].
MO.lagged = (i, n, p, r = 0.05) => clamp(p * (1 + (n - 1) * r) - i * r);

// ---------- common closed-form easings (After Effects / CSS names) ----------
MO.linear = p => p;
MO.sineInOut = p => -(Math.cos(Math.PI * p) - 1) / 2;
MO.cubicIn = p => p * p * p;
MO.cubicOut = p => 1 - Math.pow(1 - p, 3);
MO.cubicInOut = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
MO.quartOut = p => 1 - Math.pow(1 - p, 4);
MO.quintOut = p => 1 - Math.pow(1 - p, 5);
MO.expoOut = p => p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);                // the motion-design staple: fast out, slow stop
MO.expoInOut = p => p <= 0 ? 0 : p >= 1 ? 1 : p < .5 ? Math.pow(2, 20 * p - 10) / 2 : (2 - Math.pow(2, -20 * p + 10)) / 2;
// backOut overshoot: s=1.70158 is about 10 %; 2.2 about 13 %; 2.6 about 17 %; 3.5 about 23 %
MO.backOut = (p, s = 1.70158) => { const q = p - 1; return 1 + (s + 1) * q * q * q + s * q * q; };

// ---------- CSS cubic-bezier(x1,y1,x2,y2): Newton's method finds the parameter for x, then y is read ----------
MO.bezier = (x1, y1, x2, y2) => {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = s => ((ax * s + bx) * s + cx) * s, Y = s => ((ay * s + by) * s + cy) * s, dX = s => (3 * ax * s + 2 * bx) * s + cx;
  return p => {
    if (p <= 0) return 0; if (p >= 1) return 1;
    let s = p; for (let k = 0; k < 8; k++) { const e = X(s) - p, d = dX(s); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; s -= e / d; }
    s = clamp(s); return Y(s);
  };
};
MO.appleOut = MO.bezier(0.25, 0.1, 0.25, 1);        // CSS `ease`: product-launch transitions
MO.longTail = MO.bezier(0.33, 0, 0.2, 1);           // Vox "chase along the line" and "pull out to reveal": a fast start and a long settling tail

// ---------- springs ----------
// SwiftUI parameterisation (Animate with springs): stiffness=(2π/duration)², damping=4π(1-bounce)/duration → ζ=1-bounce, ω=2π/duration.
// Returns the displacement 0→1 (above 1 is overshoot); t in seconds. Launch UI uses bounce 0 (smooth), 0.15 (snappy) or 0.3 (bouncy).
MO.spring = (t, { duration = 0.5, bounce = 0, v0 = 0 } = {}) => {
  if (t <= 0) return 0;
  const w = 2 * Math.PI / duration, z = 1 - bounce;
  let x;                                                                 // x = remaining displacement (1→0)
  if (Math.abs(z - 1) < 1e-4) x = Math.exp(-w * t) * (1 + (w - v0) * t);
  else if (z < 1) { const wd = w * Math.sqrt(1 - z * z); x = Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w - v0) / wd) * Math.sin(wd * t)); }
  else { const r = Math.sqrt(z * z - 1), a = -w * (z - r), b = -w * (z + r); const A = (-v0 - b) / (a - b); x = A * Math.exp(a * t) + (1 - A) * Math.exp(b * t); }
  return 1 - x;
};
// Underdamped spring step response parameterised by frequency and decay (kinetic type): freq in Hz, decay in 1/s.
//   freq 3 / decay 6 first overshoots about 37 % (a big word slamming in); 2.5 / 9 about 16 % (a regular pop-in); 2.2 / 10 about 8 % (a key word settling)
MO.springHz = (t, freq = 2.5, decay = 9) => t <= 0 ? 0 : 1 - Math.exp(-decay * t) * Math.cos(2 * Math.PI * freq * t);
// Ringing after arrival (inertial rebound): amp·sin(2πft)/e^(decay·t); used for screen shake and settling squash.
MO.settle = (t, amp, freq = 3, decay = 5) => t <= 0 ? 0 : amp * Math.sin(2 * Math.PI * freq * t) / Math.exp(decay * t);

// ---------- continuous micro-motion ----------
// Float: two sines added. Keep the period away from about 5 s (a sustained sway near 0.2 Hz is uncomfortable).
MO.float = (t, amp = 6, period = 4, ph = 0) => amp * (0.75 * Math.sin(2 * Math.PI * t / period + ph) + 0.25 * Math.sin(2 * Math.PI * t / (period * 0.53) + ph * 1.7));

})();
