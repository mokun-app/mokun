// Data chart animation CH: scales, nice ticks, grid (drawn first), bars (grow from 0), line (drawn by time, dot at the head), candles (one by one),
// callouts (dot → leader → text) and a newsroom page layout (red top rule, small red flag, title, unit subtitle, source note, "Sample data" badge).
// Order rule (accuracy and legibility): axes first → data second → callout last, one callout per shot; a bar chart's baseline is 0 (say so in the subtitle when the axis does not start at 0);
// the animation changes how a value appears, never the value; units go in the subtitle; made-up or sample data is marked in a corner of every shot.
(() => {
let W = 1920; U.onStage((w) => { W = w; });   // the canvas width follows U.setStage (default 1920)
const { clamp, lerp } = U;
const CH = window.CH = {};
const seg = (t, a, b) => clamp((t - a) / (b - a));

// Linear scale: value → screen; f.inv inverts it
CH.lin = (d0, d1, r0, r1) => { const f = v => r0 + (v - d0) / (d1 - d0) * (r1 - r0); f.inv = y => d0 + (y - r0) / (r1 - r0) * (d1 - d0); return f; };
// Nice ticks at 1/2/2.5/5 × 10^k
CH.ticks = (min, max, n = 5) => {
  const raw = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), steps = [1, 2, 2.5, 5, 10];
  const step = steps.map(s => s * mag).find(s => s >= raw) || 10 * mag;
  const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10)); return out;
};
CH.mixHex = (a, b, t) => { const A = PAINT.hex(a), B = PAINT.hex(b); return `rgb(${lerp(A[0], B[0], t) | 0},${lerp(A[1], B[1], t) | 0},${lerp(A[2], B[2], t) | 0})`; };

// ---------- grid: horizontal lines drawn left to right one by one (staggered by lag), the zero line darker and thicker; tick values fade in with them ----------
// F = {x,y,w,h} plot area; ys = tick values; yS = value → screen y; p = 0..1
CH.grid = (c, F, ys, yS, p, { col = PALETTE.now.a('fg', 0.14), zeroCol = PALETTE.now.fg, lw = 1.5, zeroLw = 3, lag = 0.12, font = '28px sans-serif', labelCol = PALETTE.now.mix('bg', 'fg', 0.65), fmt = v => String(v), side = 'right', labelDy = -10 } = {}) => {
  c.save(); c.font = font; c.textBaseline = 'alphabetic';
  ys.forEach((v, i) => {
    const q = MO.lagged(i, ys.length, p, lag), e = MO.quintOut(q); if (q <= 0) return;
    const y = Math.round(yS(v)) + 0.5, isZero = Math.abs(v) < 1e-9;
    c.strokeStyle = isZero ? zeroCol : col; c.lineWidth = isZero ? zeroLw : lw;
    c.beginPath(); c.moveTo(F.x, y); c.lineTo(F.x + F.w * e, y); c.stroke();
    c.globalAlpha = seg(q, 0.3, 1); c.fillStyle = labelCol;
    if (side === 'right') { c.textAlign = 'right'; c.fillText(fmt(v), F.x + F.w, y + labelDy); }
    else { c.textAlign = 'left'; c.fillText(fmt(v), F.x, y + labelDy); }
    c.globalAlpha = 1;
  });
  c.restore();
};
// x-axis labels (years etc.): fade in and rise one by one. items = [{x, label}]
CH.xLabels = (c, items, y, p, { font = '28px sans-serif', col = PALETTE.now.fg, lag = 0.1 } = {}) => {
  c.save(); c.font = font; c.textAlign = 'center'; c.fillStyle = col;
  items.forEach((it, i) => { const q = MO.quintOut(MO.lagged(i, items.length, p, lag)); if (q <= 0) return; c.globalAlpha = q; c.fillText(it.label, it.x, y + (1 - q) * 14); });
  c.restore();
};

// ---------- bars: grow from the 0 baseline (quintOut); value labels count with the bar top (tabular figures) ----------
// data: [{x, v}]; bw bar width; p 0..1 overall progress; hi highlighted index (the others move to dimCol with hiP). Returns each bar top [[x,y]]
CH.bars = (c, data, yS, bw, p, { lag = 0.18, col = PALETTE.now.accent, hi = -1, hiP = 0, hiCol, dimCol = PALETTE.now.mix('bg', 'fg', 0.25), label = true, fmt = v => v.toFixed(0), font = '30px sans-serif', labelCol = PALETTE.now.fg } = {}) => {
  const y0 = yS(0), tops = [];
  data.forEach((d, i) => {
    const q = MO.lagged(i, data.length, p, lag), e = MO.quintOut(q);
    const v = d.v * e, y = yS(v);
    let fill = col;
    if (hi >= 0) fill = i === hi ? (hiCol || col) : CH.mixHex(col, dimCol, hiP);
    c.fillStyle = fill; c.fillRect(d.x - bw / 2, y, bw, y0 - y);
    tops.push([d.x, y]);
    if (label && q > 0) {
      c.save(); c.font = font; c.textAlign = 'center'; c.fillStyle = labelCol; c.globalAlpha = seg(q, 0.05, 0.4);
      if (d.v < 0) { c.textBaseline = 'top'; TY.tabular(c, fmt(v), d.x, y + 12, { align: 'center' }); }   // negative bar: the value goes below the bar's foot, not inside the bar
      else TY.tabular(c, fmt(v), d.x, y - 14, { align: 'center' });
      c.restore();
    }
  });
  return tops;
};

// ---------- line: drawn as x (time) advances; dot at the head; optional area gradient; returns the head point ----------
// pts: screen coordinates (x increasing); p: 0..1 = how far along the x range it is drawn. area = {top, base, c0, c1}
CH.line = (c, pts, p, { col = PALETTE.now.accent, lw = 5, head = true, headR = 9, area, glow } = {}) => {
  if (p <= 0) return null;
  const xEnd = lerp(pts[0][0], pts[pts.length - 1][0], clamp(p));
  const vis = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][0] <= xEnd) vis.push(pts[i]);
    else { const a = pts[i - 1], b = pts[i], q = (xEnd - a[0]) / (b[0] - a[0]); vis.push([xEnd, lerp(a[1], b[1], q)]); break; }
  }
  const hp = vis[vis.length - 1];
  if (area) {
    const g = c.createLinearGradient(0, area.top, 0, area.base); g.addColorStop(0, area.c0); g.addColorStop(1, area.c1);
    c.save(); c.beginPath(); c.moveTo(vis[0][0], area.base); vis.forEach(q => c.lineTo(q[0], q[1])); c.lineTo(hp[0], area.base); c.closePath(); c.fillStyle = g; c.fill(); c.restore();
  }
  c.save(); c.strokeStyle = col; c.lineWidth = lw; c.lineJoin = 'round'; c.lineCap = 'round';
  if (glow) { c.shadowColor = col; c.shadowBlur = glow; }
  c.beginPath(); vis.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.stroke(); c.restore();
  if (head && p < 1.0001) { c.save(); c.fillStyle = col; c.beginPath(); c.arc(hp[0], hp[1], headR, 0, Math.PI * 2); c.fill();
    c.strokeStyle = PALETTE.now.bg; c.lineWidth = 3; c.stroke(); c.restore(); }
  return hp;
};

// ---------- candles: appear one by one, the body grows from open to close, the wick follows; red up / green down by default (a convention in some markets; swap for green up / red down and say so in the subtitle) ----------
// rows: [{o,h,l,c}]; xs: centre x of each; cw body width; p 0..1
CH.candles = (c, rows, xs, yS, cw, p, { up = PALETTE.now.accent, down = PALETTE.now.mix('bg', 'fg', 0.5), lag = 0.06, hollowUp = false } = {}) => {
  rows.forEach((r, i) => {
    const q = MO.lagged(i, rows.length, p, lag); if (q <= 0) return;
    const e = MO.quintOut(seg(q, 0, 0.7)), w = MO.quintOut(seg(q, 0.35, 1));
    const isUp = r.c >= r.o, col = isUp ? up : down, x = xs[i];
    const yo = yS(r.o), yc = lerp(yo, yS(r.c), e);
    c.save(); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2.5;
    if (w > 0) { const ym = (yo + yS(r.c)) / 2; c.beginPath(); c.moveTo(x, lerp(ym, yS(r.h), w)); c.lineTo(x, lerp(ym, yS(r.l), w)); c.stroke(); }
    const top = Math.min(yo, yc), hgt = Math.max(2, Math.abs(yc - yo));
    if (isUp && hollowUp) { c.fillStyle = PALETTE.now.bg; c.fillRect(x - cw / 2, top, cw, hgt); c.strokeRect(x - cw / 2, top, cw, hgt); }
    else c.fillRect(x - cw / 2, top, cw, hgt);
    c.restore();
  });
};

// ---------- callout: dot pops (spring) → pulse ring → leader line draws → text fades in. Times are in seconds so they can be set against a narration ----------
// lt seconds; t0 start time; (x,y) data point; (tx,ty) text anchor; lines: the first line uses font, the rest font2 (say the number first, the comparison after)
CH.callout = (c, lt, t0, { x, y, tx, ty, lines = [], col = PALETTE.now.fg, dotCol = PALETTE.now.accent, font = '600 30px sans-serif', font2, align = 'left', r = 11 }) => {
  const k = lt - t0; if (k <= 0) return;
  const s = MO.spring(k, { duration: 0.45, bounce: 0.25 });
  c.save();
  c.fillStyle = dotCol; c.beginPath(); c.arc(x, y, r * Math.max(0, s), 0, Math.PI * 2); c.fill();
  const pr = seg(k, 0, 0.6); if (pr > 0 && pr < 1) { c.strokeStyle = dotCol; c.globalAlpha = 1 - pr; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r + pr * 34, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1; }
  const lp = MO.quintOut(seg(k, 0.12, 0.45));
  if (lp > 0) { c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(lerp(x, tx, lp), lerp(y, ty, lp)); c.stroke(); }
  const fp = MO.quintOut(seg(k, 0.3, 0.7));
  if (fp > 0) {
    c.globalAlpha = fp; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'alphabetic';
    const dx = align === 'left' ? 12 : align === 'right' ? -12 : 0;
    lines.forEach((L, i) => { c.font = i === 0 ? font : (font2 || font); c.fillText(L, tx + dx + (1 - fp) * (align === 'right' ? 16 : -16), ty + 8 + i * 40); });
  }
  c.restore();
};

// ---------- layout ----------
CH.tag = (c, x, y, w = 64, h = 14, col = PALETTE.now.accent) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
// "Sample data" badge: a rounded box at the lower right. Made-up data carries it in every shot
CH.demoBadge = (c, text = 'Sample data', { x = W - 40, y = 1040, font = '600 24px sans-serif', col = PALETTE.now.mix('bg', 'fg', 0.5), box = PALETTE.black(0.06) } = {}) => {
  c.save(); c.font = font; c.textAlign = 'right'; c.textBaseline = 'middle';
  const w = c.measureText(text).width + 28; c.fillStyle = box; c.beginPath(); c.roundRect(x - w, y - 22, w, 44, 8); c.fill();
  c.strokeStyle = col; c.globalAlpha = 0.5; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1;
  c.fillStyle = col; c.fillText(text, x - 14, y + 1); c.restore();
};
})();
