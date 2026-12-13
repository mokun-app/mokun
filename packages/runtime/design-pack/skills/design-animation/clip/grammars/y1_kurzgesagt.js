// Clip · Kurzgesagt-style flat science explainer (y1): a deep indigo night sky, a glowing flat planet = the concept being explained; every point is a satellite node
// that pops in with a label capsule (overshoot 108 %), signals flowing along the links; something is always moving gently (twinkling stars, floating, a breathing glow, a slow camera push).
// The signature is travelling through scale: enter makes the camera log-push into a satellite until its colour fills the whole screen, then pull out of a new planet of the same colour: "what is inside".
// cues: title (the title at the top rises letter by letter; text) · point (one satellite node of the current layer plus its label: text; data.color changes the accent colour)
//       highlight (the camera pushes in on node data.index (counting only the current layer's points, from 0; the latest by default), the other nodes and labels dim; the push takes 1.2 s)
//       enter (dive into node data.index (the latest by default): push in → full screen of one colour → pull out of the new centre planet; text = the new centre's name (the node's own name by default);
//              later points are satellites of the new layer; dur defaults to 1.6 s, the push starts on the frame `at`)
// data.center: the name of the first layer's centre planet. data.flow:true: the nodes chain in order (centre → 1 → 2 → 3), signals pass along them in turn and the nodes carry numbers: use it to say "first, then".
// Node arrangement is the same in landscape and portrait: up to 3 sit on the upper half circle (left to right), 4 or more go round a full circle (clockwise from the left). safe: the layout stays between top and H−bottom.
CLIPS.y1_kurzgesagt = (() => {
const { clamp, lerp, rng } = U;
const ACC = ['accent', 'warn', 'magenta', 'success', 'danger', 'violet'];                // slot names; data.color / data.planetColor may be any colour
let K, S, levels, flow;
const dark = (col, k = 0.72) => PAINT.rgb(PAINT.hex(K.c(col)).map(v => v * k)), light = col => PAINT.rgb(PAINT.hex(K.c(col)).map(v => v + (255 - v) * 0.4));
return {
  fonts: ['NotoSansSC-800', 'NotoSansSC-500'],
  faces: ['NotoSansSC-800', 'NotoSansSC-500'],
  safe: true,
  // scenes: the title, each layer's first satellite, each push-in (focus) and each dive
  scenes(ctx) { let fresh = true; return CLIP.beats(ctx.cues, q => { if (q.kind === 'enter') { fresh = true; return 'dive'; }
    if (q.kind === 'point') { const b = fresh ? 'layer' : null; fresh = false; return b; } return q.kind === 'title' ? 'title' : q.kind === 'highlight' ? 'focus' : null; }); },
  init(ctx) {
    K = ctx.pal;
    const { W, H, u, safe } = ctx, r = rng(11);
    flow = !!ctx.data.flow;
    const y0 = safe.top + (ctx.of('title').length ? (ctx.portrait ? 300 : 210) * u : 60 * u), y1 = H - safe.bottom - 40 * u;
    const R = (ctx.portrait ? 160 : 140) * u, cx = W / 2, cy = (y0 + y1) / 2 + (ctx.portrait ? 0 : 30 * u);
    S = { cx, cy, R, stars: Array.from({ length: 160 }, () => ({ x: r() * W * 1.4 - W * 0.2, y: r() * H * 1.4 - H * 0.2, r: (0.8 + r() * r() * 3) * u, ph: r() * 6.28, sp: 1 + r() * 2.5 })),
      motes: Array.from({ length: 24 }, () => ({ x: r() * W, y: r() * H, ph: r() * 6.28, d: 0.8 + r() * 0.5, s: (2 + r() * 3) * u })) };
    // layers: enter puts the points after it into a new layer
    levels = [{ start: 0, center: ctx.data.center || '', col: ctx.data.planetColor || 'planet', pts: [], hls: [] }];   // data.planetColor recolours the centre planet
    for (const q of ctx.cues) {
      const L = levels[levels.length - 1];
      if (q.kind === 'point') L.pts.push(q);
      else if (q.kind === 'highlight') L.hls.push(q);
      else if (q.kind === 'enter') { const D = q.dur || 1.6; L.exit = { q, at: q.at, D, sw: q.at + D * 0.55, idx: q.data && q.data.index };
        levels.push({ start: q.at + D * 0.55, end0: q.at + D, center: '', col: null, pts: [], hls: [], from: L }); }
    }
    // node positions per layer (the same angles in landscape and portrait: up to 3 on the upper half circle left → right, 4 or more a full circle clockwise from the left)
    const lab = 46 * u + 70 * u + 45 * u;                               // node radius + label offset + half a label's height: the lowest label must stay inside y1
    const rx = ctx.portrait ? W * 0.34 : Math.min(W * 0.32, 640 * u), ryHalf = Math.min(y1 - y0, H) * (ctx.portrait ? 0.3 : 0.42), ryRing = Math.min((y1 - y0) * (ctx.portrait ? 0.34 : 0.36), y1 - cy - lab, cy - y0 - 60 * u);
    levels.forEach((L, li) => {
      const n = L.pts.length, ring = n >= 4;
      L.nodes = L.pts.map((q, i) => { const ang = ring ? Math.PI + i / n * Math.PI * 2 : Math.PI + (i + 0.5) / n * Math.PI;
        const ry = ring ? ryRing : ryHalf; return { q, i, x: cx + Math.cos(ang) * rx, y: cy + Math.sin(ang) * ry, col: (q.data && q.data.color) || ACC[(i + li * 2) % ACC.length] }; });
      if (L.exit) { const nd = L.exit.idx != null ? L.nodes[L.exit.idx] : L.nodes.filter(z => z.q.at <= L.exit.at).pop() || L.nodes[L.nodes.length - 1];
        L.exit.node = nd; const N = levels[li + 1]; N.col = nd ? nd.col : ACC[0]; N.center = L.exit.q.text || (nd && nd.q.text) || ''; }
      // this layer's camera keyframes: a slow push of about 2 %/s; a highlight pushes in on a node (log zoom, 1.2 s, the target point drifts a little towards the centre planet so the centre is not cropped too much)
      const t0 = L.start, keys = [{ t: t0, x: W / 2, y: H / 2, z: 1 }];
      for (const h of L.hls) {
        const nd = h.data && h.data.index != null ? L.nodes[h.data.index] : L.nodes.filter(z => z.q.at <= h.at).pop(); if (!nd) continue;
        const last = keys[keys.length - 1], z0 = last.z * (1 + 0.02 * Math.max(0, h.at - last.t)), Z = (1 + 0.02 * (h.at - t0)) * (ctx.portrait ? 1.35 : 1.45);   // the push-in factor is computed from this layer's start, so two highlights in a row do not multiply
        const tx = lerp(nd.x, cx, 0.35), ty = lerp(nd.y, cy, 0.35);
        keys.push({ t: h.at, x: last.x, y: last.y, z: last.z > 1.2 ? last.z : z0, ease: MO.linear }); keys.push({ t: h.at + 1.2, x: tx, y: ty, z: Z, ease: MO.sineInOut }); h.node = nd;
      }
      const last = keys[keys.length - 1], tEnd = L.exit ? L.exit.at : ctx.dur; keys.push({ t: Math.max(last.t + 0.01, tEnd), x: last.x, y: last.y, z: last.z * (1 + 0.02 * Math.max(0, tEnd - last.t)), ease: MO.linear });
      L.keys = keys;
    });
  },
  draw(c, t, ctx) {
    const { W, H, u } = ctx;
    // current layer: past the switch point it is the new layer; around the switch point (±0.05 s) the two layers cross-dissolve (both sides are one colour at full screen, so the cut is invisible)
    let k = 0; levels.forEach((L, i) => { if (i > 0 && t >= L.start) k = i; });
    drawLevel(c, k, t, ctx);
    const L = levels[k], ex = L.exit;
    if (ex && t > ex.sw - 0.05 && t < ex.sw) { const buf = UI.scratch('clip_y1x', W, H), g = buf.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      drawLevel(g, k + 1, t, ctx); c.save(); c.globalAlpha = (t - (ex.sw - 0.05)) / 0.1; c.drawImage(buf, 0, 0); c.restore(); }
    // title: letters rise one by one (screen layer, not following the camera); it fades out at the first highlight / enter
    const qt = ctx.of('title')[0];
    if (qt) { const nx = ctx.of('highlight', 'enter')[0], out = nx ? 1 - MO.sineInOut(clamp((t - nx.at) / 0.5)) : 1;
      if (out > 0) { c.save(); c.globalAlpha = out; const fs = TY.fit(c, qt.text || '', W * 0.88, (ctx.portrait ? 84 : 76) * u, 'NotoSansSC-800', { maxLines: 2, balance: true });
        fs.lines.forEach((ln, i) => TY.charsIn(c, ln, W / 2, ctx.safe.top + (ctx.portrait ? 200 : 130) * u + i * fs.size * 1.2, ctx.lt(t, qt.at) - i * 0.2, { font: `${fs.size}px "NotoSansSC-800"`, color: K.fg, dur: 0.5, stagger: 0.045, dy: 30 * u, align: 'center', shadow: { color: K.a('titleShadow', 0.6), y: 6 * u, blur: ctx.alpha ? 14 * u : 0 } }));
        c.restore(); } }
  },
};
// camera: this layer's keyframes; diving out → push that node to full screen; just dived in → pull out of the full-screen centre planet
function camAt(L, t, ctx) {
  const { W, H } = ctx;
  if (L.from && t < L.end0) {                                            // pulling out: z drops logarithmically from "the centre planet covers the screen" to 1, and the planet goes from the screen centre back to its place
    const e = MO.cubicInOut(clamp((t - L.start) / (L.end0 - L.start))), Z = CAM.coverZoom(S.R) * 1.15;
    return CAM.anchor(S.cx, S.cy, CAM.zlerp(Z, 1, e), lerp(W / 2, S.cx, e), lerp(H / 2, S.cy, e));
  }
  const ex = L.exit;
  if (ex && t >= ex.at && ex.node) {                                      // pushing in: log zoom, the node glides to the frame centre, pushed until its circle covers the screen
    const base = CAM.at(L.keys, ex.at), e = MO.cubicIn(clamp((t - ex.at) / (ex.sw - ex.at)) ) * 0.5 + MO.cubicInOut(clamp((t - ex.at) / (ex.sw - ex.at))) * 0.5;
    return CAM.pushTo(base, ex.node.x, ex.node.y, CAM.coverZoom(46 * ctx.u) * 1.2, e, e);
  }
  return CAM.at(L.keys, t);
}
function drawLevel(c, k, t, ctx) {
  const { W, H, u } = ctx, L = levels[k], cam = camAt(L, t, ctx), { cx, cy, R } = S;
  if (!ctx.alpha) {
    c.fillStyle = SHAPES.vgrad(c, 0, H, [K.skyTop, K.bg, K.skyBot]); c.fillRect(0, 0, W, H);
    CAM.layer(c, cam, 0.05, g => { for (const s of S.stars) { g.globalAlpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph)); g.fillStyle = K.star; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.fill(); } g.globalAlpha = 1; });
  }
  // while a highlight is active: the node pushed in is lit, the other nodes and labels dim
  const hNow = [...L.hls].reverse().find(h => t >= h.at && h.node), dimK = hNow ? MO.smooth(clamp((t - hNow.at) / 0.6)) : 0;
  const col = K.c(L.col), fyP = MO.float(t, 6 * u, 4), pull = L.from && t < L.end0 ? MO.smooth(clamp(((t - L.start) / (L.end0 - L.start) - 0.45) / 0.45)) : 1;   // just dived in: first one full-screen colour; the name and the ring appear only in the second half of the pull-out
  CAM.layer(c, cam, 1, g => {
    // links + signal pulses (flow: centre → 1 → 2 → 3 chained, signals pass along them in turn)
    L.nodes.forEach((nd, i) => {
      const l = ctx.lt(t, nd.q.at); if (l <= 0) return;
      const from = flow && i > 0 ? L.nodes[i - 1] : { x: cx, y: cy }, p = MO.cubicOut(clamp(l / 0.4)), ex = lerp(from.x, nd.x, p), ey = lerp(from.y, nd.y, p);
      g.save(); g.globalAlpha = 1 - 0.6 * dimK * (hNow && hNow.node === nd ? 0 : 1);
      g.strokeStyle = K.a('link', 0.35); g.lineWidth = 4 * u; g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(ex, ey); g.stroke();
      if (flow && l > 0.4) { const ax = lerp(from.x, nd.x, 0.55), ay = lerp(from.y, nd.y, 0.55), a = Math.atan2(nd.y - from.y, nd.x - from.x); g.fillStyle = K.a('link', 0.7); g.translate(ax, ay); g.rotate(a); g.beginPath(); g.moveTo(10 * u, 0); g.lineTo(-8 * u, -9 * u); g.lineTo(-8 * u, 9 * u); g.closePath(); g.fill(); }
      g.restore();
      for (let kk = 0; kk < 3; kk++) { if (l < 0.4) break; const q = flow ? ((t * 0.7 - i * 0.33 + kk / 3) % 1 + 1) % 1 : ((l * 0.8 + kk / 3) % 1); const x = lerp(from.x, nd.x, q), y = lerp(from.y, nd.y, q); SHAPES.glow(g, x, y, 20 * u, K.accent, 0.6 * (1 - 0.7 * dimK)); g.fillStyle = K.spark; g.beginPath(); g.arc(x, y, 5 * u, 0, 7); g.fill(); }
    });
    // centre planet: two-tone faceting + a breathing glow + a ring
    SHAPES.glow(g, cx, cy, R * (2.4 + 0.1 * Math.sin(t * 1.6)), K.haze, 0.28);
    SHAPES.flat(g, SHAPES.circle(cx, cy + fyP, R), col, dark(col), light(col), [-18 * u, 14 * u], [-6 * u, 5 * u]);
    g.save(); g.globalAlpha = pull; g.strokeStyle = K.a('ring', 0.55); g.lineWidth = 6 * u; g.beginPath(); g.ellipse(cx, cy, R * 1.55, R * 0.35, -0.25, Math.PI * 1.05, Math.PI * 1.95); g.stroke(); g.restore();
    if (L.center) { const f = TY.fit(g, L.center, R * 1.7, 56 * u, 'NotoSansSC-800', { maxLines: 2, min: 0.5, balance: true });   // the name goes inside the planet: shrink the type first, then wrap to two lines
      g.save(); g.globalAlpha = pull; g.font = `${f.size}px "NotoSansSC-800"`; g.fillStyle = K.legible(K.fg, col, 2.4); g.textAlign = 'center'; g.textBaseline = 'middle';
      f.lines.forEach((ln, i) => g.fillText(ln, cx, cy + fyP + (i - (f.lines.length - 1) / 2) * f.size * 1.1)); g.restore(); }
    // nodes + label capsules (pop in over 0.5 s, overshoot 108 %)
    for (const nd of L.nodes) {
      const l = ctx.lt(t, nd.q.at); if (l <= 0) continue;
      const on = hNow && hNow.node === nd, a = 1 - 0.65 * dimK * (on ? 0 : 1);
      const pop = MO.backOut(clamp(l / 0.5), 1.1), fy = MO.float(t, 8 * u, 3.4 + nd.i * 0.4, nd.i), nr = 46 * u * pop * (on ? 1 + 0.15 * dimK : 1);
      g.save(); g.globalAlpha = a;
      SHAPES.glow(g, nd.x, nd.y + fy, nr * (on ? 4.2 : 2.6), K.c(nd.col), on ? 0.7 : 0.45);
      SHAPES.flat(g, SHAPES.circle(nd.x, nd.y + fy, nr), K.c(nd.col), dark(nd.col), K.fg, [-8 * u, -8 * u], [-3 * u, -3 * u]);
      if (flow) { g.font = `${30 * u * pop}px "NotoSansSC-800"`; g.fillStyle = K.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(nd.i + 1), nd.x, nd.y + fy + 2 * u); }
      const gone = L.exit ? 1 - clamp((t - L.exit.at) / 0.2) : 1;   // while diving in: as the push starts all of this layer's labels are withdrawn (or they would be magnified into half-screen white blocks, and the neighbours' too)
      const lp = MO.backOut(clamp((l - 0.15) / 0.5), 1.1) * gone; if (lp > 0) {
        const sc = lp * (on ? 1 + 0.18 * dimK : 1);
        const lf = TY.fit(g, nd.q.text || '', ctx.W * 0.44 - 56 * u, (ctx.portrait ? 44 : 38) * u, 'NotoSansSC-500', { maxLines: 1 });   // a long label shrinks its type first
        g.font = `${lf.size}px "NotoSansSC-500"`; const tw = g.measureText(nd.q.text || '').width, bw = tw + 56 * u, bh = 70 * u;
        const ly = nd.y + fy + (nd.y < cy - R * 0.5 && ctx.portrait ? -nr - 70 * u : nr + 70 * u);   // the label sits below the node (above it for the upper half circle in portrait)
        const z = cam.z || 1, vx0 = cam.x - ctx.W / 2 / z, vx1 = cam.x + ctx.W / 2 / z, hw = bw * sc / 2 + 20 * u / z;   // the world range visible in the current shot (a slow push would push edge labels out of frame)
        const lx = nd.x > vx0 && nd.x < vx1 ? (vx1 - vx0 > 2 * hw ? clamp(nd.x, vx0 + hw, vx1 - hw) : cam.x) : nd.x;   // when the node is in frame its label is clamped back into frame
        g.translate(lx, ly); g.scale(sc, sc);
        g.fillStyle = K.a('capShadow', 0.25); g.beginPath(); g.roundRect(-bw / 2 + 6 * u, -bh / 2 + 8 * u, bw, bh, bh / 2); g.fill();
        g.fillStyle = K.capsule; g.beginPath(); g.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2); g.fill();
        if (on) { g.strokeStyle = K.c(nd.col); g.lineWidth = 5 * u * dimK; g.stroke(); }
        g.fillStyle = K.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(nd.q.text || '', 0, 2 * u);
      }
      g.restore();
    }
    // fireflies
    for (const m of S.motes) { const x = m.x + Math.sin(t * 0.8 + m.ph) * 30 * u, y = m.y - ((t * 22 * u + m.ph * 40 * u) % (120 * u)); g.globalAlpha = 0.4 + 0.4 * Math.sin(t * 2 + m.ph); g.fillStyle = K.mote; g.beginPath(); g.arc(x, y, m.s, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  });
}
})();
