// Collage materials CL (in the manner of Vox-style desk films): paper texture, torn edges, halftone photos, tape, pins, red string (a sagging clue line),
// rough-edged highlighter (multiply), soft shadows, tilted slide-in that settles flat, cut-out sticker borders.
// Rhythm rule: the camera is smooth at 60 fps; paper, highlighter, red pen and typing on the desk step at 12 fps ("on twos", MO.step), half of the stop-motion feel.
// The paper texture is fixed (static grain, no per-frame jitter). Assets are drawn once through PAINT.cached, so they are deterministic.
(() => {
const { clamp, lerp, rng } = U;
const CL = window.CL = {};

// ---------- paper ----------
// Tileable paper texture: fbm light and dark sampled on a torus (seamless) plus short fibres plus fine grain. Lay it with c.createPattern(tile, 'repeat')
CL.paperTile = (key, base, { size = 512, amt = 10, fibers = 260, grain = 10, fiberCol = PAINT.hex(PALETTE.now.mix('bg', 'fg', 0.4)), seed = 3 } = {}) => PAINT.cached('ytpaper_' + key, size, size, (g) => {
  const img = g.createImageData(size, size), d = img.data, b = PAINT.hex(base), r = rng(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const ax = x / size * Math.PI * 2, ay = y / size * Math.PI * 2;
    const n = PAINT.fbm(Math.cos(ax) * 1.6 + 10, Math.sin(ax) * 1.6 + Math.cos(ay) * 1.6, 4) * 0.6 + PAINT.noise(Math.sin(ay) * 3 + 5, Math.cos(ay) * 3) * 0.4;
    const gr = (r() - .5) * grain, i = (y * size + x) * 4;
    d[i] = b[0] + n * amt + gr; d[i + 1] = b[1] + n * amt + gr; d[i + 2] = b[2] + n * amt * 0.9 + gr; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let k = 0; k < fibers; k++) { const x = r() * size, y = r() * size, a = r() * Math.PI, l = 4 + r() * 14;
    g.strokeStyle = PAINT.rgb(fiberCol, 0.05 + r() * 0.08); g.lineWidth = 0.6 + r() * 0.8;
    for (const ox of [0, -size, size]) for (const oy of [0, -size, size]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + Math.cos(a + 1) * l * 0.5, y + oy + Math.sin(a + 1) * l * 0.5, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); } }
});
// Torn edge: a jagged, fibrous point list along a line (left → right), amp the swing, seed fixed
CL.tornEdge = (x0, y0, x1, y1, { step = 9, amp = 10, seed = 5 } = {}) => {
  const r = rng(seed), L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(L / step)), nx = -(y1 - y0) / L, ny = (x1 - x0) / L, o = [];
  for (let i = 0; i <= n; i++) { const q = i / n, k = PAINT.noise(i * 0.18, seed) * amp + (r() - .5) * amp * 0.9; o.push([lerp(x0, x1, q) + nx * k, lerp(y0, y1, q) + ny * k]); }
  return o;
};
// Torn-edge rectangle (0,0,w,h): builds the path only (beginPath…closePath); the caller fills or clips
CL.tornRect = (g, w, h, seed, amp = 5) => {
  const pts = [...CL.tornEdge(0, 0, w, 0, { amp, seed }), ...CL.tornEdge(w, 0, w, h, { amp, seed: seed + 1 }), ...CL.tornEdge(w, h, 0, h, { amp, seed: seed + 2 }), ...CL.tornEdge(0, h, 0, 0, { amp, seed: seed + 3 })];
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath();
};

// ---------- halftone photo ----------
// Greyscale halftone: the source canvas turned into 45° dots by brightness, one cell per `cell` pixels; kept only where the source is opaque. The result is cached (the key must be unique)
CL.halftone = (key, src, { cell = 7, ink = PALETTE.now.fg, paper = PALETTE.now.bg, angle = Math.PI / 4, gamma = 1, contrast = 1.15 } = {}) => PAINT.cached('ytht_' + key, src.width, src.height, (g) => {
  const w = src.width, h = src.height, sd = src.getContext('2d').getImageData(0, 0, w, h).data;
  g.fillStyle = paper; g.fillRect(0, 0, w, h); g.fillStyle = ink;
  const ca = Math.cos(angle), sa = Math.sin(angle), R = Math.hypot(w, h);
  g.beginPath();
  for (let v = -R; v < R; v += cell) for (let u = -R; u < R; u += cell) {
    const x = w / 2 + u * ca - v * sa, y = h / 2 + u * sa + v * ca; if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
    const ix = clamp(x | 0, 0, w - 1), iy = clamp(y | 0, 0, h - 1), i = (iy * w + ix) * 4;
    if (sd[i + 3] < 10) continue;
    let L = (sd[i] * .3 + sd[i + 1] * .59 + sd[i + 2] * .11) / 255; L = clamp((L - 0.5) * contrast + 0.5); L = Math.pow(L, gamma);
    const rr = cell * 0.62 * Math.sqrt(1 - L); if (rr < 0.4) continue;
    g.moveTo(x + rr, y); g.arc(x, y, rr, 0, Math.PI * 2);
  }
  g.fill();
  g.globalCompositeOperation = 'destination-in'; g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-over';
});

// ---------- placement ----------
// Soft shadow (a little is enough on the Vox desk; black cards barely cast one)
CL.shadowed = (g, fn, { col = PALETTE.black(0.28), blur = 10, x = 3, y = 6 } = {}) => { g.save(); g.shadowColor = col; g.shadowBlur = blur; g.shadowOffsetX = x; g.shadowOffsetY = y; fn(); g.restore(); };
// Slide in with a tilt and settle flat (5–15° tilt, about 0.6–0.8 s), stepped at 12 fps. Returns the progress q
CL.slideIn = (g, t, t0, x, y, r, fn, { from = [420, -60], tilt = 0.2, dur = 0.6, fps = 12 } = {}) => {
  const q = clamp((MO.step(t, fps) - t0) / dur); if (q <= 0) return 0;
  const e = MO.quartOut(q);
  g.save(); g.translate(x + from[0] * (1 - e), y + from[1] * (1 - e)); g.rotate(r + tilt * (1 - Math.min(1, e * 1.15))); fn(g); g.restore(); return q;
};
// Tape: a translucent strip of torn paper
CL.tape = (g, x, y, a, w = 120, col = PALETTE.now.a('bg', 0.85)) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.translate(-w / 2, -17); CL.tornRect(g, w, 34, (x * 7 + y) | 0, 3); g.fill(); g.restore(); };
// Pin
CL.pin = (g, x, y, col = PALETTE.now.accent) => { g.save(); g.translate(x, y); g.fillStyle = PALETTE.black(0.25); g.beginPath(); g.arc(3, 5, 12, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fill(); g.fillStyle = PALETTE.white(0.55); g.beginPath(); g.arc(-4, -4, 4, 0, 7); g.fill(); g.restore(); };
// Clue string of an investigation wall: a quadratic point list from a to b that sags by `sag` with the length (trace it piecewise with DG.cum / DG.drawPartial)
CL.stringPts = (a, b, sag = 0.08, n = 48) => { const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 + Math.hypot(b[0] - a[0], b[1] - a[1]) * sag; const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * mx + t * t * b[0], u * u * a[1] + 2 * u * t * my + t * t * b[1]]); } return o; };
// Red line: draws the first d of its length with a shadow (d is arc length; pass 1e9 for the whole line)
CL.string = (g, pts, cum, d, { col = PALETTE.now.accent, lw = 5, shadow = PALETTE.black(0.16) } = {}) => {
  if (shadow) { g.save(); g.strokeStyle = shadow; g.lineWidth = lw; g.translate(3, 6); DG.drawPartial(g, pts, cum, d); g.restore(); }
  g.save(); g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; DG.drawPartial(g, pts, cum, d); g.restore();
};
// Rough-edged highlighter (multiply, over printed text): q 0..1 sweeps left to right
CL.highlight = (g, x0, y0, w, h, q, col = PALETTE.now.a('accent', 0.9)) => { if (q <= 0) return; g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = col;
  g.beginPath(); const ww = w * q; g.moveTo(x0, y0 + 4); for (let i = 0; i <= 20; i++) g.lineTo(x0 + ww * i / 20, y0 + Math.sin(i * 1.7) * 2); g.lineTo(x0 + ww + 6, y0 + h / 2); g.lineTo(x0 + ww, y0 + h);
  for (let i = 20; i >= 0; i--) g.lineTo(x0 + ww * i / 20, y0 + h + Math.sin(i * 2.3) * 2); g.closePath(); g.fill(); g.restore(); };
})();
