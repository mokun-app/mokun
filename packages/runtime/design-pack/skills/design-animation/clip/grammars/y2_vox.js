// Clip · Vox-style collage (y2): one big desk = the world; material is laid on it in order of appearance and joined by a red line; the camera chases smoothly at 60 fps,
// while things on the desk (slide-in, highlighter, red circle, typing) step "on twos" at 12 fps.
// cues: image | clip (screenshot / photo / clipping: image is the path; text optional = a black label stuck below; data.halftone:true converts to greyscale halftone, the original colours are kept by default; it starts sliding in on the frame `at`)
//       title (a Borders-style black label strip with white text, typed at 13 characters/s) · point (a ruled index card, typed)
//       highlight (on the current image data.rect=[x,y,w,h] (0..1, relative to the image): from `at` the highlighter sweeps → a red pen circles it → the camera pushes in on that part)
// Screenshots are fitted (never cropped) and only get a white paper border and tape; landscape material is laid left → right, portrait material top → bottom, and the camera chases along the red line (long-tail ease plus a short motion blur).
CLIPS.y2_vox = (() => {
const { clamp, rng } = U;
let K;
const BOLD = '"NotoSansSC-800"', TXT = '"NotoSansSC-700"';
let items, keys, strings;
// time inside a clip, on twos: it is > 0 on the frame `at` itself
const ls = (t, at) => MO.step(t - at + 1e-6, 12) + 1 / 12;
return {
  fonts: ['NotoSansSC-800', 'NotoSansSC-700'],
  faces: ['NotoSansSC-800', 'NotoSansSC-700'],
  safe: true,
  // scenes: one per thing put on the desk (and per highlight)
  scenes: ctx => CLIP.beats(ctx.cues, q => q.kind === 'title' ? 'title' : ['image', 'clip'].includes(q.kind) ? 'image' : q.kind === 'point' ? 'note' : q.kind === 'highlight' ? 'highlight' : null),
  init(ctx) {
    const { W, H, u, portrait } = ctx, r = rng(7), g = document.createElement('canvas').getContext('2d');
    K = ctx.pal; K.set('accent', ctx.data.accent);                         // data.accent recolours the red string and circles
    items = []; let prev = null;
    for (const q of ctx.of('image', 'clip', 'title', 'point')) {
      let w, h, kind = q.kind === 'clip' ? 'image' : q.kind, lines = null, size = 0;
      if (kind === 'image') {
        const im = ctx.IMG[q.image]; if (!im) continue;
        const bw = W * (portrait ? 0.84 : 0.62), bh = H * (portrait ? 0.46 : 0.62), f = CLIP.fit(im.width, im.height, 0, 0, bw, bh);
        w = f.w + 32 * u; h = f.h + 32 * u + (q.text ? 70 * u : 0);
      } else {
        if (!String(q.text ?? '').trim()) { console.warn(`y2 ${q.kind} at=${q.at}: text is empty, the card is skipped`); continue; }   // an empty card's width is −Infinity and the torn-edge point list would loop forever
        size = (kind === 'title' ? 64 : 48) * u;
        lines = TY.wrap(g, q.text || '', W * (portrait ? 0.74 : 0.5), `${size}px ${kind === 'title' ? BOLD : TXT}`);
        g.font = `${size}px ${kind === 'title' ? BOLD : TXT}`;
        w = Math.max(...lines.map(l => g.measureText(l).width)) + (kind === 'title' ? 80 : 110) * u; h = lines.length * size * 1.45 + (kind === 'title' ? 50 : 100) * u;
      }
      const gap = 260 * u, jitter = (r() - 0.5) * (portrait ? W * 0.12 : H * 0.12);
      const x = portrait ? W / 2 + jitter : (prev ? prev.x + prev.w / 2 + gap + w / 2 : W / 2);
      const y = portrait ? (prev ? prev.y + prev.h / 2 + gap + h / 2 : H / 2) : H / 2 + jitter;
      const it = { q, kind, x, y, w, h, rot: (r() - 0.5) * 0.07, lines, size, seed: 11 + items.length * 7 };
      items.push(it); prev = it;
    }
    // text cards: typing speed and the moment they are "read": 13 characters/s by default; too close to the next item speeds it up (to 40 characters/s at most), so it finishes before the camera moves, then holds 0.5 s for reading
    items.forEach((it, i) => {
      if (it.kind === 'image') { it.done = it.q.at + 0.6; return; }
      const nC = [...(it.q.text || '')].length, next = items[i + 1] ? items[i + 1].q.at : ctx.dur;
      it.cps = clamp(nC / Math.max(0.3, next - it.q.at - 0.95 - 0.5), 13, 40);
      it.done = it.q.at + nC / it.cps + 0.5;
    });
    // red line: pinned from the previous item's right edge (bottom edge in portrait) to the next item's left edge (top edge)
    strings = items.slice(1).map((b, i) => { const a = items[i];
      const pa = portrait ? [a.x + a.w * 0.2, a.y + a.h / 2 - 20 * u] : [a.x + a.w / 2 - 30 * u, a.y + a.h * 0.25];
      const pb = portrait ? [b.x - b.w * 0.2, b.y - b.h / 2 + 20 * u] : [b.x - b.w / 2 + 30 * u, b.y - b.h * 0.25];
      const pts = CL.stringPts(pa, pb, 0.06); return { a: pa, b: pb, pts, cum: DG.cum(pts), at: b.q.at }; });
    // camera keyframes: about 0.9 s before each item arrives the camera starts chasing it (long tail) and settles before its `at`; a highlight pushes in on that part
    const Hs = H - ctx.safe.top - ctx.safe.bottom;                           // the usable height after clearing the subtitle band; the frame centre moves down / up with it (translated in draw)
    const zFor = it => clamp(Math.min(W * 0.82 / it.w, Hs * 0.8 / it.h), 0.5, 1.6);
    keys = []; let last = null;
    const hls = ctx.of('highlight');
    const events = [...items.map(it => ({ at: it.q.at, it })), ...hls.map(h => ({ at: h.at, h }))].sort((a, b) => a.at - b.at);
    let curItem = null;
    for (const e of events) {
      if (e.it) {
        const tgt = { x: e.it.x, y: e.it.y, z: zFor(e.it) };
        if (!last) { keys.push({ t: 0, ...tgt }); }
        else { const t0 = Math.max(last.t + 0.25, e.at - 0.95, Math.min(curItem ? curItem.done : 0, e.at - 0.4)), t1 = Math.max(t0 + 0.35, e.at - 0.05);   // the camera does not leave until the previous card has been read (it starts at `at`−0.4 at the latest)
          keys.push({ t: t0, x: last.x, y: last.y, z: last.z }); keys.push({ t: t1, ...tgt, ease: MO.longTail }); }
        last = keys[keys.length - 1]; curItem = e.it;
      } else if (curItem && curItem.kind === 'image' && e.h.data && e.h.data.rect) {
        const im = ctx.IMG[curItem.q.image], R = e.h.data.rect, ib = imgBox(curItem, im, u);
        const cx = curItem.x + (ib.x + (R[0] + R[2] / 2) * ib.w) - curItem.w / 2, cy = curItem.y + (ib.y + (R[1] + R[3] / 2) * ib.h) - curItem.h / 2;
        const rw = R[2] * ib.w, rh = R[3] * ib.h;
        let zFit = Math.min(W * 0.8 / (rw * 1.4 + 32 * u), Hs * 0.8 / (rh * 1.44 + 20 * u));   // the red circle (the ellipse in drawItem below) stays whole in frame after the push, with a tenth to spare on each side (a hand-wobbling circle and the motion blur would still run off frame at 0.9)
        if (R[2] >= 0.5) zFit = Math.min(zFit, Math.max(last.z, W * 0.96 / curItem.w));          // the box covers more than half the image: pushing in would only cut off the text at both sides of this image, so it does not push
        const z = Math.min(clamp(Math.min(W * (ctx.portrait ? 0.78 : 0.55) / rw, Hs * 0.55 / rh), last.z, last.z * 2.6), zFit);   // in portrait the width is the bottleneck: the box is pushed to about 80 % of the frame width
        // When the box's start (where the highlighter sweeps in from the left edge) is visible in the current shot: draw first, push in at at+0.2; when it is not visible (it is off screen after the last push):
        // move the shot over first, arriving one frame before `at`, then reveal; otherwise the reveal frame is off screen and the viewer sees it more than 0.2 s late
        const x0 = cx - rw / 2, inView = Math.abs(x0 - last.x) * last.z < W / 2 - 20 * u && Math.abs(cy - last.y) * last.z < Hs / 2 - rh * last.z / 2;
        const t0 = inView ? Math.max(last.t + 0.1, e.at + 0.2) : Math.max(last.t + 0.1, e.at - 0.8), t1 = inView ? t0 + 1.0 : Math.max(t0 + 0.35, e.at - 1 / ctx.FPS);
        keys.push({ t: t0, x: last.x, y: last.y, z: last.z }); keys.push({ t: t1, x: cx, y: cy, z, ease: MO.sineInOut });
        last = keys[keys.length - 1];
      }
    }
    if (!keys.length) keys.push({ t: 0, x: W / 2, y: H / 2, z: 1 });
    const end = keys[keys.length - 1]; keys.push({ t: Math.max(end.t + 0.01, ctx.dur), x: end.x, y: end.y, z: end.z * (1 + 0.01 * Math.max(0, ctx.dur - end.t)), ease: MO.linear });   // slow push of 1 %/s after it stops
  },
  draw(c, t, ctx) {
    const { W, H, u } = ctx, cam = CAM.at(keys, t);
    const buf = UI.scratch('clip_vox', W, H), g = buf.getContext('2d'); g.reset();
    g.save(); g.translate(0, (ctx.safe.top - ctx.safe.bottom) / 2); CAM.apply(g, cam);
    if (!ctx.alpha) { g.fillStyle = g.createPattern(CL.paperTile('clipdesk' + K.bg + K.fiber, K.bg, { amt: 12, fibers: 320, fiberCol: PAINT.hex(K.fiber) }), 'repeat'); const s = 4 / cam.z; g.fillRect(cam.x - W * s, cam.y - H * s, W * 2 * s, H * 2 * s); }
    // red line: drawn as the next item arrives (12 fps)
    for (const s of strings) { const q = MO.sineInOut(clamp(ls(t, s.at - 0.9) / 0.7)); if (t < s.at - 0.9) continue;
      CL.string(g, s.pts, s.cum, s.cum[s.cum.length - 1] * q, { col: K.accent, lw: 5 * u }); CL.pin(g, s.a[0], s.a[1], K.accent); if (q >= 1) CL.pin(g, s.b[0], s.b[1], K.accent); }
    for (const it of items) {
      const q = it.q; if (t < q.at - 1e-6) continue;
      // the twos count from `at` (ls), not from the absolute 12 fps grid: rounding to the grid would show the material 1–2 frames before its cue
      CL.slideIn(g, q.at + ls(t, q.at), q.at, it.x, it.y, it.rot, gg => drawItem(gg, it, t, ctx), { from: ctx.portrait ? [120 * u, 360 * u] : [420 * u, -60 * u], tilt: 0.2, dur: 0.55, fps: 1e6 });
    }
    g.restore();
    const [vx, vy] = CAM.velocity(tt => CAM.at(keys, tt), t);
    if (Math.hypot(vx, vy) >= 1.5) c.drawImage(buf, 0, 0);   // lay an unshifted copy first: motionBlur's first copy is already shifted, which would leave a translucent ring along the frame's four edges (a grey border in the output)
    CAM.motionBlur(c, buf, vx * 0.6, vy * 0.6, 7);
    if (!ctx.alpha) {                                                   // vignette + static grain (the paper texture is fixed, no per-frame jitter)
      const v = PAINT.cached('clip_vox_vig' + W + 'x' + H + K.vignette, W, H, gg => { const r = gg.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.62); r.addColorStop(0, K.a('vignette', 0)); r.addColorStop(1, K.a('vignette', 0.34)); gg.fillStyle = r; gg.fillRect(0, 0, W, H); });
      c.drawImage(v, 0, 0);
    }
  },
};
function imgBox(it, im, u) { const f = CLIP.fit(im.width, im.height, 16 * u, 16 * u, it.w - 32 * u, it.h - 32 * u - (it.q.text ? 70 * u : 0)); return f; }
function drawItem(g, it, t, ctx) {
  const { u } = ctx, q = it.q, w = it.w, h = it.h;
  if (it.kind === 'image') {
    const im = ctx.IMG[q.image], f = imgBox(it, im, u);
    CL.shadowed(g, () => { g.fillStyle = K.sheet; g.fillRect(-w / 2, -h / 2, w, h); }, { col: K.a('shade', 0.28), blur: 12 * u, x: 3 * u, y: 7 * u });
    if (q.data && q.data.halftone) { const src = PAINT.canvas(Math.round(f.w), Math.round(f.h)); src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); g.drawImage(CL.halftone('clipimg' + it.seed + K.fg + K.surfaceWarm, src, { cell: 5 * u, contrast: 1.25, ink: K.fg, paper: K.surfaceWarm }), -w / 2 + f.x, -h / 2 + f.y, f.w, f.h); }
    else g.drawImage(im, -w / 2 + f.x, -h / 2 + f.y, f.w, f.h);
    g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = K.a('tint', 0.18); g.fillRect(-w / 2, -h / 2, w, h); g.restore();   // printed on paper: laid under a tint of old paper
    CL.tape(g, -w / 2 + 40 * u, -h / 2 + 8 * u, -0.6, 120 * u, K.a('tape', 0.85)); CL.tape(g, w / 2 - 40 * u, -h / 2 + 8 * u, 0.5, 120 * u, K.a('tape', 0.85));
    if (q.text) { const fs = TY.fit(g, q.text, w - 72 * u, 34 * u, 'NotoSansSC-700', { maxLines: 1, min: 0.5 }); g.font = `${fs.size}px ${TXT}`;   // the label strip is sized to the text, and the type shrinks when it does not fit
      g.fillStyle = K.fg; g.fillRect(-w / 2 + 16 * u, h / 2 - 72 * u, g.measureText(q.text).width + 40 * u, 56 * u); g.fillStyle = K.surface; g.textBaseline = 'middle'; g.fillText(q.text, -w / 2 + 36 * u, h / 2 - 43 * u); }
    // highlight: highlighter (multiply, sweeping on twos) → red pen circle
    for (const hq of ctx.of('highlight')) {
      if (!hq.data || !hq.data.rect || hq.at < q.at) continue;
      const own = ctx.of('image', 'clip').filter(z => z.at <= hq.at).pop(); if (own !== q) continue;
      const l = t - hq.at; if (l < -1e-6) continue;
      const R = hq.data.rect, x0 = -w / 2 + f.x + R[0] * f.w, y0 = -h / 2 + f.y + R[1] * f.h, rw = R[2] * f.w, rh = R[3] * f.h;
      CL.highlight(g, x0 - 6 * u, y0 - 4 * u, rw + 12 * u, rh + 8 * u, MO.sineInOut(clamp(ls(t, hq.at) / 0.6)), K.a('marker', 0.9));
      const cq = MO.cubicOut(clamp((ls(t, hq.at) - 0.5) / 0.6));
      const newer = ctx.of('highlight').find(z => z.at > hq.at && z.at <= t + 1e-6 && z.data && z.data.rect && ctx.of('image', 'clip').filter(y => y.at <= z.at).pop() === q);
      const fa = newer ? 1 - 0.75 * clamp((t - newer.at) / 0.3) : 1;   // when the next spot on the same image is circled: the old red circle fades to a faint trace, so two circles do not overlap and the old one does not run off frame
      if (cq > 0) { const pts = DG.hand(DG.ellipsePts(x0 + rw / 2, y0 + rh / 2, rw * 0.7 + 16 * u, rh * 0.72 + 10 * u, -2.6, 1.08, 44), { amp: 2.2 * u, seed: it.seed }), L = DG.cum(pts);
        g.save(); g.globalAlpha *= fa; g.strokeStyle = K.accent; g.lineWidth = 7 * u; g.lineCap = 'round'; g.lineJoin = 'round'; DG.drawPartial(g, pts, L, L[L.length - 1] * cq); g.restore(); }
    }
  } else {
    const n = Math.ceil(ls(t, q.at) * (it.cps || 13)), title = it.kind === 'title';
    CL.shadowed(g, () => { g.fillStyle = title ? K.fg : K.surfaceWarm; g.save(); g.translate(-w / 2, -h / 2); CL.tornRect(g, w, h, it.seed, 3 * u); g.fill(); g.restore(); }, { col: K.a('shade', 0.28), blur: 10 * u, x: 3 * u, y: 6 * u });
    if (!title) { g.strokeStyle = K.a('lineBlue', 0.3); g.lineWidth = 2 * u; for (let y = -h / 2 + 90 * u; y < h / 2; y += it.size * 1.45) { g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke(); }
      g.strokeStyle = K.a('accent', 0.5); g.beginPath(); g.moveTo(-w / 2, -h / 2 + 56 * u); g.lineTo(w / 2, -h / 2 + 56 * u); g.stroke(); }
    g.fillStyle = title ? K.surface : K.fg; g.font = `${it.size}px ${title ? BOLD : TXT}`; g.textBaseline = 'alphabetic';
    let k = 0; it.lines.forEach((ln, li) => { let x = -w / 2 + (title ? 40 : 55) * u; const y = -h / 2 + (title ? 25 * u : 70 * u) + (li + 1) * it.size * 1.3;
      for (const ch of ln) { if (k < n) g.fillText(ch, x, y); x += g.measureText(ch).width; k++; } });
  }
}
})();
