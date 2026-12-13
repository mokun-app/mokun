// Clip · kinetic type (y5): the words are the actors. One cue is one page: the key word slams in on the frame `at` (spring overshoot about 8 %), the subline rises out of a slot;
// the page change is a colour-band wipe, and the frame where the new page shows = `at` (the wipe starts 0.3 s before `at`).
// cues: title | point (one page: text the key word (too long shrinks automatically, at most two lines), sub the subline, data.label a small label at the upper left such as "01")
//       number (one page with a big number: data {value, prefix, suffix, decimals}, at = when the number settles, the page appears 0.7 s earlier and starts rolling)
//       highlight (on the current page the word data.word gets a highlighter and a small zoom; without word the whole key word is brushed)
//       a keyword in sub: data.key names one word of the subline, which is set in the accent colour (like "next line" in the demo film)
//       a number's description may be given as text or sub (clip.js unifies them); data.label works as before
// Two or more point pages = a list: a progress track (01/02/03, telling the viewer which one of how many; upper right in landscape, below in portrait) and a giant background number (low contrast, drifting slowly on a slant; data.num can set it) are drawn.
// data.palette = [[background, text], ...] changes the colours (a slot name or any colour; the default pages are accent, warn, deep and bg from the palette plane). In alpha mode no background is drawn, and text is white with a dark outline. safe: the key-word block is centred between top and H−bottom, and the progress track stays in that band too.
CLIPS.y5_kinetic_type = (() => {
const { clamp, lerp } = U;
const PAL = [['accent', 'accentOn'], ['warn', 'onWarn'], ['deep', 'accent'], ['bg', 'fg']];
let K, pages, LIST;
const bgOf = P => K.c(P.col[0]), inkOf = P => P.explicit ? K.c(P.col[1]) : K.legible(P.col[1], P.col[0], 3);
// the highlight colour of a page: the accent, unless it would vanish on the page (its own colour, or too close to it) or is the text colour
const accentOf = P => [K.accent, K.warn].find(x => !K.same(x, inkOf(P)) && K.contrast(x, bgOf(P)) >= 1.6) || K.legible(K.warn, bgOf(P), 3);
return {
  fonts: ['NotoSansSC-900', 'NotoSansSC-800', 'NotoSansSC-700'],
  faces: ['NotoSansSC-900', 'NotoSansSC-800', 'NotoSansSC-700'],
  safe: true,
  // scenes: one per page (a number page starts 0.7 s before it lands) plus the highlight
  scenes: ctx => CLIP.beats(ctx.cues, q => q.kind === 'title' ? 'title' : q.kind === 'point' ? 'item' : q.kind === 'number' ? 'number' : q.kind === 'highlight' ? 'highlight' : null)
    .map((s, i, a) => s.id.startsWith('number') ? { ...s, at: s.at - 0.7 } : s),
  init(ctx) {
    K = ctx.pal;
    const { W, u } = ctx, pal = ctx.data.palette || PAL, g = document.createElement('canvas').getContext('2d');
    pages = ctx.of('title', 'point', 'number').map((q, i) => {
      const num = q.kind === 'number', nd = q.data || {};
      const text = num ? (nd.prefix || '') + TY.fmt(nd.value || 0, nd.decimals ?? 0) + (nd.suffix || '') : (q.text || '');
      const S0 = (ctx.portrait ? 250 : 300) * u;
      let f = TY.fit(g, text, W * 0.86, S0, 'NotoSansSC-900', { maxLines: 1, min: 0.55, soft: true });   // shrink the type to fit one line first, else wrap to two lines; one long Latin word still has to fit after shrinking
      if (!f.ok) f = num ? TY.fit(g, text, W * 0.86, S0, 'NotoSansSC-900', { maxLines: 1 })   // numbers do not wrap (the digits change width while rolling, so a wrap would jump): only the type shrinks
                     : TY.fit(g, text, W * 0.86, S0, 'NotoSansSC-900', { maxLines: 2, min: 0.3, balance: true });
      const sf = q.sub ? TY.fit(g, q.sub, W * 0.86, (ctx.portrait ? 64 : 80) * u, 'NotoSansSC-800', { maxLines: 2, min: 0.6, balance: true }) : null;   // subline: shrink first if it does not fit, then wrap to two lines
      const show = num ? q.at - 0.7 : q.at;
      return { q, i, num, nd, text, f, sf, show, col: pal[i % pal.length], explicit: !!ctx.data.palette };
    });
    const pts = pages.filter(p => p.q.kind === 'point'); pts.forEach((p, k) => { p.ord = k + 1; });
    LIST = pts.length >= 2 ? pts : null;
    // a highlighted word that is not on the page: only a warning
    for (const h of ctx.of('highlight')) { const w = h.data && h.data.word; if (!w) continue; const pg = [...pages].reverse().find(p => p.show <= h.at + 1e-6);
      if (pg && !pg.f.lines.some(l => l.includes(w))) console.warn(`y5 highlight at=${h.at}: the key word has no "${w}" (key word "${pg.text}"; the highlighter brushes only the key word, use data.key to colour a word in the subline), so it does nothing`); }
  },
  draw(c, t, ctx) {
    const { W, H, u } = ctx;
    let k = -1; pages.forEach((p, i) => { if (t >= p.show - 1e-6) k = i; });
    const P = pages[Math.max(0, k)]; if (!P) return;
    const page = (p, c2) => drawPage(c2, p, t, ctx);
    // background + dot grid
    if (!ctx.alpha) { c.fillStyle = bgOf(P); c.fillRect(0, 0, W, H); dots(c, t, inkOf(P), 0.07, u, W, H); }
    if (k >= 0) {
      // beat punch: every cue landing zooms the whole screen by 1.5 %, decaying over 0.15 s
      let bump = 1; for (const q of ctx.cues) { const l = t - q.at; if (l >= 0 && l < 0.4) bump += 0.015 * Math.exp(-l * 22); }
      const [dx, dy] = CAM.drift(t, 5 * u, 2);
      CAM.with(c, { x: W / 2 + dx, y: H / 2 + dy, z: bump, r: 0.008 * Math.sin(t * 0.8) }, cc => { ghost(cc, P, t, ctx); page(P, cc); });
      track(c, P, t, ctx);
    }
    // page change: two colour bands sweep from left to right, and the new page shows behind the last (the frame where it shows = the new page's show time)
    const N = pages[k + 1];
    if (N && !ctx.alpha) {
      const p = (t - (N.show - 0.3)) / 0.36; if (p > 0 && p < 1) {
        const mid = [K.accent, K.warn, K.deep, K.sky].find(x => !K.same(x, bgOf(P)) && !K.same(x, bgOf(N))), cols = [mid, bgOf(N)], sk = H * 0.35;   // two bands: one accent colour that differs from both the previous and the next background, plus the new background (a band in the text colour would flash the whole screen white before a white-text page)
        const edge = q => lerp(-sk - 40, W + sk + 40, MO.expoInOut(clamp(q)));
        cols.forEach((col, i) => { const x = edge((p - i * 0.12) / 0.76); c.save(); c.beginPath(); c.moveTo(-sk - 60, 0); c.lineTo(x + sk, 0); c.lineTo(x, H); c.lineTo(-sk - 60, H); c.closePath(); c.clip(); c.fillStyle = col; c.fillRect(0, 0, W, H); c.restore(); });
      }
    }
  },
};
function dots(c, t, col, a, u, W, H) { const g = 64 * u, ox = (t * 36 * u) % g, oy = (t * 18 * u) % g; c.save(); c.globalAlpha = a; c.fillStyle = col; for (let y = -g; y < H + g; y += g) for (let x = -g; x < W + g; x += g) { c.beginPath(); c.arc(x + ox, y + oy, 4 * u, 0, Math.PI * 2); c.fill(); } c.restore(); }
function drawPage(c, P, t, ctx) {
  const { W, H, u } = ctx, q = P.q, fg = ctx.alpha ? PALETTE.white() : inkOf(P), lt = ctx.lt(t, P.num ? P.show : q.at);
  const stroke = ctx.alpha ? { stroke: K.outline, strokeW: P.f.size * 0.06 } : {};
  const lines = P.num ? [P.text] : P.f.lines, size = P.f.size, lh = size * 1.08;
  const sub = q.sub, subSz = P.sf ? P.sf.size : 0, subL = P.sf ? P.sf.lines : [];
  const by0 = ctx.safe.top, by1 = H - ctx.safe.bottom - (ctx.portrait && LIST ? 220 * u : 0), cyB = ctx.portrait ? by0 + (by1 - by0) * 0.44 : (by0 + by1) / 2;
  const blockH = lines.length * lh + (sub ? subSz * (0.6 + subL.length * 1.15) : 0), y0 = cyB - blockH / 2 + size * 0.82;
  // label (upper left)
  const label = q.data && q.data.label;
  if (label) TY.rise(c, label, (ctx.portrait ? 80 : 140) * u, ctx.safe.top + (ctx.portrait ? 260 : 210) * u, MO.at(lt, 0, 0.3), { size: (ctx.portrait ? 56 : 52) * u, fam: 'NotoSansSC-700', color: fg, track: 6 * u, ...(ctx.alpha ? { stroke: K.outline, strokeW: 6 * u } : {}) });
  // highlight (drawn behind the text)
  const hq = ctx.of('highlight').filter(h => h.at >= (P.num ? P.show : q.at) - 1e-6).find(h => { const nx = ctx.of('title', 'point', 'number').find(z => z.at > q.at); return !nx || h.at < nx.at; });
  let hiScale = 1, knock = null;
  if (hq) {
    const hl = ctx.lt(t, hq.at), wd = hq.data && hq.data.word, found = !wd || lines.some(l => l.includes(wd));
    hiScale = hl > 0 && found ? 1 + 0.06 * MO.settle(hl, 1, 2.5, 6) : 1;                     // the word is not in the key word: no highlighter and no zoom (the warning came from init)
    if (hl > 0) lines.forEach((ln, i) => {
      const word = wd || ln, at = ln.indexOf(word); if (at < 0) return;
      const wPre = TY.width(c, ln.slice(0, at), size), wW = TY.width(c, word, size), wl = TY.width(c, ln, size), x = W / 2 - wl / 2 + wPre, y = y0 + i * lh;
      const mc = ctx.alpha ? K.warn : (K.same(bgOf(P), K.accent) ? K.warn : K.accent), mr = [x - 12 * u, y - size * 0.86, wW + 24 * u, size * 1.0, MO.at(hl, 0, 0.3)];
      TY.marker(c, ...mr, mc);
      if (K.same(mc, fg)) (knock = knock || []).push({ i, mr });   // the highlighter and the text have the same colour (yellow text on the dark-blue page): the text under the pen is knocked back to the background colour, or the whole word would be painted over
    });
  }
  // key word: each line slams in at `at` (+0.08 s per line); a number page rolls from 0 to its settled value
  lines.forEach((ln, i) => {
    let s = ln; if (P.num) { const k = MO.expoOut(clamp(lt / 0.7)); s = (P.nd.prefix || '') + TY.fmt((P.nd.value || 0) * k, P.nd.decimals ?? 0) + (P.nd.suffix || ''); }
    const w = TY.width(c, s, size), x = W / 2 - w / 2, y = y0 + i * lh;
    TY.slam(c, s, x, y, lt - i * 0.08, { size, color: fg, scale: hiScale, ox: W / 2, oy: y - size * 0.36, ...stroke });
    for (const k of (knock || []).filter(k => k.i === i)) {             // only inside the parallelogram of the highlighter, the same line is slammed in again in the background colour (the same shape as TY.marker)
      const [mx, my, mw, mh, mp] = k.mr, ww = mw * MO.expoOut(clamp(mp)), sk = mh * 0.18;
      c.save(); c.beginPath(); c.moveTo(mx + sk, my); c.lineTo(mx + ww + sk, my); c.lineTo(mx + ww, my + mh); c.lineTo(mx, my + mh); c.closePath(); c.clip();
      TY.slam(c, s, x, y, lt - i * 0.08, { size, color: bgOf(P), scale: hiScale, ox: W / 2, oy: y - size * 0.36 }); c.restore();
    }
  });
  if (sub) subL.forEach((ln, k) => {                                      // subline (may take two lines); the word data.key is set in the accent colour
    const sw = TY.width(c, ln, subSz, 'NotoSansSC-800'), sy = y0 + (lines.length - 1) * lh + subSz * (1.7 + k * 1.15), sp = MO.at(lt, 0.35 + k * 0.08, 0.35), so = { size: subSz, fam: 'NotoSansSC-800', color: fg, ...(ctx.alpha ? { stroke: K.outline, strokeW: subSz * 0.08 } : {}) };
    const key = q.data && q.data.key, ki = key ? ln.indexOf(key) : -1, x0 = W / 2 - sw / 2;
    if (ki < 0) return TY.rise(c, ln, x0, sy, sp, so);
    const pre = ln.slice(0, ki), post = ln.slice(ki + key.length), wp = TY.width(c, pre, subSz, 'NotoSansSC-800'), wk = TY.width(c, key, subSz, 'NotoSansSC-800');
    if (pre) TY.rise(c, pre, x0, sy, sp, so); TY.rise(c, key, x0 + wp, sy, sp, { ...so, color: ctx.alpha ? K.accent : accentOf(P) }); if (post) TY.rise(c, post, x0 + wp + wk, sy, sp, so);
  });
}
// giant background number: lower right of a list page (the lower half in portrait), low contrast, drifting slowly on a slant after the spring settles; it does not compete with the key word (text colour at 12 % opacity)
function ghost(c, P, t, ctx) {
  if (!LIST || !P.ord || ctx.alpha) return;
  const { W, H, u } = ctx, lt = t - P.show, k = MO.springHz(lt, 2.0, 8), sc = lerp(1.35, 1, k), s = String((P.q.data && P.q.data.num) ?? P.ord);
  const size = (ctx.portrait ? 1000 : 900) * u, x = W - (ctx.portrait ? 40 : 60) * u + lt * 14 * u, y = H - ctx.safe.bottom + (ctx.portrait ? -120 : 70) * u - lt * 10 * u;
  TY.text(c, s, x, y, { size, fam: 'NotoSansSC-900', align: 'right', color: inkOf(P), alpha: 0.12 * clamp(lt / 0.08), scale: sc, ox: x - size * 0.28, oy: y - size * 0.36 });
}
// progress track: 01/02/03 cells (as many as there are point pages); the current page's cell lights up on the frame the page change reveals; drawn outside the camera so it does not sway with the page
function track(c, P, t, ctx) {
  if (!LIST) return;
  const { W, H, u } = ctx, n = LIST.length, k = LIST.filter(p => p.show <= t + 1e-6).length; if (k === 0) return;
  const fg = ctx.alpha ? PALETTE.white() : inkOf(P), gap = 18 * u, seg = Math.min((ctx.portrait ? 150 : 110) * u, ((ctx.portrait ? W * 0.86 : W * 0.4) - (n - 1) * gap) / n), tot = n * seg + (n - 1) * gap;   // with many points each cell gets narrower, so the track stays in frame
  const x0 = ctx.portrait ? (W - tot) / 2 : W - (ctx.portrait ? 80 : 140) * u - tot, y = ctx.portrait ? H - ctx.safe.bottom - 130 * u : ctx.safe.top + 120 * u;
  const a = MO.expoOut(clamp((t - LIST[0].show) / 0.3));
  c.save(); c.globalAlpha = a;
  for (let i = 0; i < n; i++) { const x = x0 + i * (seg + gap), on = i < k, fill = on ? MO.expoOut(clamp((t - LIST[i].show) / 0.3)) : 0;
    c.fillStyle = fg; c.globalAlpha = a * 0.25; c.fillRect(x, y, seg, 10 * u); c.globalAlpha = a; c.fillRect(x, y, seg * fill, 10 * u);
    TY.text(c, String(i + 1).padStart(2, '0'), x, y - 20 * u, { size: (ctx.portrait ? 40 : 32) * u, fam: 'NotoSansSC-700', color: fg, align: 'left', alpha: on ? 1 : 0.4, track: 2 * u, ...(ctx.alpha ? { stroke: K.outline, strokeW: 5 * u } : {}) }); }
  c.restore();
}
})();
