// Canvas film engine: one parameterized explainer (a JSON spec) drawn on a canvas and driven by the page's
// Anime.js timeline. Ported from huashu-art-motion scripts/engine/clip.js (MIT), see NOTICE.md.
//
// The page loads, in order: vendor/anime.umd.min.js, vendor/motion-kit.js, vendor/clip/lib/*.js,
// vendor/clip/clip.js, one grammar (vendor/clip/grammars/<grammar>.js); then
//   <script type="application/json" id="clip-spec">{"grammar": "t3_finance_chart", "duration": 7, "data": {…}, "cues": […]}</script>
//   const tl = anime.createTimeline({ autoplay: false });
//   CLIP.mount({ id: 'film', tl });
//   MokunMotion.register(tl);
// mount() reads the spec, builds the timeline (MokunMotion.clock plus one `scene:<beat>` label per beat and the
// cue sounds) synchronously, then loads fonts and images and initialises the grammar. It hands that boot to
// MokunMotion.ready, so neither playback nor the export's first frame starts before the grammar can draw.
//
// Spec: { grammar, duration, fps = 30, pace = 1, safe?, alpha?, theme?, data?, cues: [{ at, kind, text?, sub?, data?, image?,
// dur?, sfx? }] }. `theme` replaces single colours of the palette (lib/palette.js: slot → colour), e.g. { "accent": "#ff5a36" }; every colour not given comes from the page's roles. The canvas size comes from the root's data-width / data-height (1080 × 1920 for a vertical film).
(() => {
window.CLIPS = window.CLIPS || {};
const C = window.CLIP = window.CLIP || {};

// ---------- helpers for grammar files ----------
// time inside a cue: the cue is first visible on the frame at t = at
C.lt = (t, at, fps) => t - at + 1 / fps;
C.p = (t, at, dur, fps) => U.clamp(C.lt(t, at, fps) / dur);
C.fit = (iw, ih, bx, by, bw, bh) => { const s = Math.min(bw / iw, bh / ih); const w = iw * s, h = ih * s; return { x: bx + (bw - w) / 2, y: by + (bh - h) / 2, w, h, s }; };
C.sub = (r, box) => ({ x: box.x + r[0] * box.w, y: box.y + r[1] * box.h, w: r[2] * box.w, h: r[3] * box.h });

// Font families the grammars draw with → files in the page's assets/fonts/ (all SIL OFL 1.1).
const FACES = C.FACES = {
  'NotoSansSC-500': ['NotoSansSC-500.woff'], 'NotoSansSC-700': ['NotoSansSC-700.woff'], 'NotoSansSC-800': ['NotoSansSC-800.woff'], 'NotoSansSC-900': ['NotoSansSC-900.woff'],
  'CMU-rm': ['cmunrm.woff'], 'CMU-it': ['cmunti.woff'], 'EBGaramond-400i': ['EBGaramond-400i.woff'],
  'Inter': ['Inter-var.woff', { weight: '100 900' }], 'RobotoCondensed': ['RobotoCondensed-var.woff', { weight: '100 900' }],
  'LXGWWenKai-500': ['LXGWWenKai-500.woff'],
};
C.fontDir = 'assets/fonts/';

// ---------- problems the author should see: listed on the frame itself, not only in the console ----------
const problems = C.problems = [];
C.problem = (msg) => { if (!problems.includes(msg)) { problems.push(msg); console.warn('[clip] ' + msg); } };

// Scene ids for a list of cues: name(q) → base or null; numbered from 1 per base ("point-1", "point-2"),
// except the first title, which is just "title".
C.beats = (cues, name) => { const n = {}; return cues.map(q => { const b = name(q); if (!b) return null; n[b] = (n[b] || 0) + 1;
  return { id: b === 'title' && n[b] === 1 ? 'title' : `${b}-${n[b]}`, at: q.at }; }).filter(Boolean); };

C.readSpec = (id = 'clip-spec') => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`no <script type="application/json" id="${id}"> on the page`);
  return JSON.parse(node.textContent);
};

// `pace` multiplies every time position of the spec: each cue's `at` and the film's `duration`. Animation speeds
// stay the same, so holds get longer. Returns a copy.
C.prepare = (input, pace = 1) => {
  const spec = JSON.parse(JSON.stringify(input));
  const p = Number(pace) > 0 ? Number(pace) : 1;
  for (const q of spec.cues || []) q.at = +((Number(q.at) || 0) * p).toFixed(6);
  spec.duration = +((Number(spec.duration) || 0) * p).toFixed(6);
  return spec;
};

// Default effect per cue kind: name, or [name, seconds before the cue, options]. A number cue lands at `at` after
// counting for about 0.8 s, a title floats in on a swell.
C.SFX = {
  title: ['riser', 0, { gain: 0.6 }], point: 'pop', number: ['count', 0.8], highlight: 'draw',
  bar: 'tick', candle: 'tick', line: ['draw', 0], enter: 'whoosh', image: 'paper', clip: 'paper',
  insert: 'pop', react: 'boing', draw: 'draw',
};

C.mount = function ({ id = 'film', canvas = 'c', tl = anime.createTimeline({ autoplay: false }), spec: given } = {}) {
  const root = document.getElementById(id) || document.body;
  const cv = document.getElementById(canvas), c = cv.getContext('2d');
  cv.width = Number(root.getAttribute('data-width')) || 1920; cv.height = Number(root.getAttribute('data-height')) || 1080;
  let spec, G, ctx, dur = 1, failed = null;
  const fail = (msg) => { failed = failed || msg; console.error('CLIP BOOT FAILED\n' + msg); };

  try {
    spec = given || C.readSpec();
    spec.data = spec.data || {}; spec.cues = spec.cues || [];
    const W = Number(root.getAttribute('data-width')) || spec.width || 1920, H = Number(root.getAttribute('data-height')) || spec.height || 1080;
    spec.width = W; spec.height = H;
    spec = C.prepare(spec, spec.pace);
    if (!spec.grammar) throw new Error('the spec has no grammar');
    if (!(spec.duration > 0)) throw new Error('spec.duration must be > 0');
    dur = spec.duration;
    G = CLIPS[spec.grammar];
    if (!G || typeof G.draw !== 'function') throw new Error(`grammar ${spec.grammar} is not loaded: the page needs <script src="vendor/clip/grammars/${spec.grammar}.js">`);
    const FPS = spec.fps || Number(root.getAttribute('data-fps')) || 30;
    // cues sorted, the ones past the end dropped, number captions unified (text = sub = data.text)
    const cues0 = spec.cues.map((q, i) => ({ ...q, i, at: +q.at || 0 })).sort((a, b) => a.at - b.at || a.i - b.i);
    for (const q of cues0) if (q.at > dur + 1e-9) console.warn(`cue ${q.kind} at=${q.at} is past the end (${dur}s) and was dropped`);
    const cues = cues0.filter(q => q.at <= dur + 1e-9);
    for (const q of cues) if (q.kind === 'number') { const cap = q.text ?? q.sub ?? (q.data && q.data.text); if (cap != null) { q.text = cap; q.sub = cap; } }
    const safe = { top: 0, bottom: 0, left: 0, right: 0, ...(spec.safe || {}) };
    const box = { x: safe.left, y: safe.top, w: W - safe.left - safe.right, h: H - safe.top - safe.bottom };
    if (!window.PALETTE) throw new Error('the page needs <script src="vendor/clip/lib/palette.js"> after lib/paint.js');
    ctx = { spec, data: spec.data, theme: spec.theme || {}, cues, W, H, FPS, u: Math.min(W, H) / 1080, portrait: H > W, alpha: !!spec.alpha, IMG: {}, dur, safe, box,
      of: (...kinds) => cues.filter(q => kinds.includes(q.kind)), lt: (t, at) => C.lt(t, at, FPS), p: (t, at, d) => C.p(t, at, d, FPS) };
    ctx.pal = PALETTE.make(spec.grammar, { alpha: ctx.alpha });
    for (const k in ctx.theme) ctx.pal.set(k, ctx.theme[k]);
    C.ctx = ctx;
  } catch (e) { fail(String(e && e.message || e)); }

  // ---------- the timeline: filled right away, so the page knows the length and the scenes ----------
  let ready = false, lastT = 0;
  const band = ctx && ctx.safe.fill && !ctx.alpha ? (cc => { const { W, H } = ctx, s = ctx.safe; cc.fillStyle = s.fill;
    if (s.top) cc.fillRect(0, 0, W, s.top); if (s.bottom) cc.fillRect(0, H - s.bottom, W, s.bottom); if (s.left) cc.fillRect(0, 0, s.left, H); if (s.right) cc.fillRect(W - s.right, 0, s.right, H); }) : null;
  const frame = (t) => {
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
    if (failed) return notice(c, ['The film could not start: ' + failed], true);
    try { c.save(); G.draw(c, t, ctx); c.restore(); } catch (e) { console.error(e); c.setTransform(1, 0, 0, 1, 0, 0); return notice(c, [`Cannot draw second ${t.toFixed(2)}: ${e.message}`], true); }
    if (band) band(c);
    if (problems.length) { c.setTransform(1, 0, 0, 1, 0, 0); notice(c, problems, false); }
  };
  C.frame = frame;
  MokunMotion.clock(tl, (t) => { lastT = t; if (ready) frame(t); }, dur);
  if (!failed && G.scenes) {
    let prev = -1;
    for (const s of G.scenes(ctx).sort((a, b) => a.at - b.at)) { if (!(s.at >= 0) || s.at > dur + 1e-9 || s.at - prev < 1e-3) continue; tl.label('scene:' + s.id, Math.round(s.at * 1000)); prev = s.at; }
  }
  // a sound effect per cue: cue.sfx names one, false turns it off
  if (!failed) for (const q of ctx.cues) {
    const s = q.sfx === undefined ? C.SFX[q.kind] : q.sfx;
    if (!s) continue;
    const [name, lead = 0, opts] = Array.isArray(s) ? s : [s];
    MokunMotion.sfx(name, Math.max(0, q.at - lead), opts);
  }

  // ---------- async boot: fonts, images, layout. Playback and capture wait for it (MokunMotion.ready) ----------
  const booted = (async () => {
    try {
      if (failed) return;
      cv.width = ctx.W; cv.height = ctx.H; U.setStage(ctx.W, ctx.H);
      const urls = new Set();
      ctx.cues.forEach(q => q.image && urls.add(q.image)); if (ctx.data.image) urls.add(ctx.data.image);
      await Promise.all([...urls].map(u => new Promise((res, rej) => { const im = new Image(); im.onload = () => { ctx.IMG[u] = im; res(); }; im.onerror = () => rej(new Error(`image failed to load: ${u} (the path is relative to the page)`)); im.src = u; })));
      const faces = [...new Set([...(G.faces || []), ...(G.fonts || [])])].filter(f => FACES[f]).map(f => ({ family: f, url: C.fontDir + FACES[f][0], desc: FACES[f][1] || {} }));
      await Promise.all(faces.map(async f => { const ff = new FontFace(f.family, `url(${f.url})`, f.desc); await ff.load(); document.fonts.add(ff); }));
      await document.fonts.ready;
      // glyph check: text a font file lacks falls back to a system font (looks different on another machine)
      if (G.fonts) {
        await U.loadCmaps(faces.filter(f => G.fonts.includes(f.family)));
        const txt = ctx.cues.map(q => [q.text, q.sub, q.data && q.data.text].filter(Boolean).join('')).join('') + JSON.stringify(ctx.data);
        for (const fam of G.fonts) { const miss = U.missingGlyphs(fam, [...txt].filter(ch => ch.codePointAt(0) >= 0x2E80).join(''));
          if (miss.length) console.warn(`font "${fam}" lacks ${miss.join('')} (a system font is used instead)`); }
      }
      if (G.init) G.init(ctx);
    } catch (e) { fail(String(e && e.message || e)); }
    ready = true;
    frame(lastT);
  })();
  MokunMotion.ready(booted);
  C.booted = booted;
  // the page's colours changed (a design system's stylesheet, the user's edits, the colour scheme): lay the film out again with them
  if (ctx && ctx.pal) PALETTE.watch(() => { if (ctx.pal.refresh() && ready && !failed) { try { if (G.init) G.init(ctx); } catch (e) { fail(String(e && e.message || e)); } frame(lastT); } });
  return { tl, spec, ctx, duration: dur, booted };
};

// A note in the top-left corner of the frame (spec problems, boot errors).
function notice(c, lines, fatal) {
  const A = window.PALETTE ? PALETTE.ALERT : { fatal: 'darkred', note: 'darkred', text: 'white' };
  const W = c.canvas.width, s = Math.max(0.6, Math.min(W, c.canvas.height) / 1080), pad = 16 * s, lh = 30 * s;
  c.save(); c.font = `${20 * s}px "NotoSansSC-500", sans-serif`; c.textBaseline = 'top';
  const shown = lines.slice(0, 6), w = Math.min(W - 40 * s, Math.max(...shown.map(l => c.measureText(l).width)) + 2 * pad);
  c.fillStyle = fatal ? A.fatal : A.note; c.fillRect(20 * s, 20 * s, w, shown.length * lh + 2 * pad - (lh - 22 * s));
  c.fillStyle = A.text; shown.forEach((l, i) => c.fillText(l, 20 * s + pad, 20 * s + pad + i * lh, w - 2 * pad));
  c.restore();
}
})();
