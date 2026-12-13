// Palette plane PALETTE: the one place the film engine gets its colours (no other engine file holds a colour literal).
// A grammar has a designed look (THEMES[grammar]: every colour it draws with, by slot name). The page re-anchors that look:
//  - a slot named like a page role (bg fg accent accentOn surface surfaceWarm fg2 muted meta border borderSoft success warn danger)
//    takes the page's `--<role>` when the page defines it, so a linked design system repaints the film;
//  - every other slot (a hue, a tint, a sky stop) keeps its relation to the designed bg / fg / accent: its lightness is placed between
//    the page's bg and fg the same way, its hue follows the page accent's turn, its chroma the accent's. A page whose bg, fg and accent
//    equal the designed ones gets the designed colours back unchanged;
//  - a colour the spec gives (`spec.theme`, or a grammar's own field such as data.accent) replaces that one slot and moves nothing else.
// Grammars read slots (`K.accent`, `K.a('fg', .3)`) and compare slots or `K.same(x, y)`, never a hex string. K.c(x) turns a slot name, a
// theme alias (a manim colour name), a hex, any CSS colour or `var(--x)` expression into '#rrggbb'.
(() => {
const P = window.PALETTE = {};
const clamp = U.clamp;

// ---------- colour maths: sRGB hex ⇄ OKLab ----------
const hexOf = rgb => '#' + rgb.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const gam = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const toLab = h => { const [r, g, b] = PAINT.hex(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const linRgb = ([L, a, b]) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
// back to hex; a colour outside sRGB loses chroma (not lightness or hue) until it fits
const fromLab = ([L, a, b]) => { L = clamp(L); const fits = k => linRgb([L, a * k, b * k]).every(v => v >= -0.0005 && v <= 1.0005);
  let k = 1; if (!fits(1)) { let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; } k = lo; }
  return hexOf(linRgb([L, a * k, b * k]).map(gam)); };
const lum = h => { const [r, g, b] = PAINT.hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (x, y) => { const p = lum(x), q = lum(y); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };
const norm = h => { h = String(h).trim().toLowerCase(); return /^#[0-9a-f]{3}$/.test(h) ? '#' + [...h.slice(1)].map(x => x + x).join('') : h; };
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

// ---------- the page: a CSS colour (a role's value, any expression) read through a probe element ----------
let probe = null;
const resolve = expr => {
  if (!probe) { probe = document.createElement('span'); probe.hidden = true; }
  probe.style.color = ''; probe.style.color = `color(from ${expr} srgb r g b / alpha)`;
  if (!probe.style.color) probe.style.color = expr;
  if (!probe.style.color) return null;
  if (!probe.parentNode) document.documentElement.appendChild(probe);
  const m = /^color\(srgb (\S+) (\S+) (\S+)(?: \/ \S+)?\)$/.exec(getComputedStyle(probe).color) || /^rgba?\((\d+), (\d+), (\d+)/.exec(getComputedStyle(probe).color);
  return m ? hexOf(m[0].startsWith('color') ? [m[1], m[2], m[3]].map(v => v * 255) : [m[1], m[2], m[3]].map(Number)) : null;
};
const ROLE = { bg: '--bg', surface: '--surface', surfaceWarm: '--surface-warm', fg: '--fg', fg2: '--fg-2', muted: '--muted', meta: '--meta', border: '--border', borderSoft: '--border-soft',
  accent: '--accent', accentOn: '--accent-on', success: '--success', warn: '--warn', danger: '--danger' };
const readRole = n => { const v = getComputedStyle(document.documentElement).getPropertyValue(ROLE[n]).trim(); return v ? resolve(v) : null; };
// '#rrggbb' for a hex, a CSS colour or a var() expression; null for anything else
const parse = x => typeof x !== 'string' || !x.trim() ? null : HEX.test(x.trim()) ? norm(x) : resolve(x.trim());

// ---------- re-anchoring: a designed colour d, designed anchors A0 {bg, fg, accent}, the page's anchors A1 ----------
const lch = lab => [lab[0], Math.hypot(lab[1], lab[2]), Math.atan2(lab[2], lab[1])];
function reanchor(d, A0, A1) {
  const [b0, f0, b1, f1] = [A0.bg, A0.fg, A1.bg, A1.fg].map(toLab), [L, a, b] = toLab(d), [, C, h] = lch([L, a, b]);
  const span = f0[0] - b0[0], lam = Math.abs(span) < 0.05 ? 0.5 : (L - b0[0]) / span;            // where d sits between the designed bg (0) and fg (1)
  const neutral = [0, 1, 2].map(i => b1[i] + lam * (f1[i] - b1[i]));                              // the same place between the page's bg and fg
  const [, C0, h0] = lch(toLab(A0.accent)), [, C1, h1] = lch(toLab(A1.accent)), turn = C0 > 0.02 && C1 > 0.02;
  const Cn = C * (C0 > 0.02 ? clamp(C1 / C0, 0.4, 1.5) : 1), hn = h + (turn ? h1 - h0 : 0), w = clamp(C / 0.05);   // a vivid colour turns with the accent, a grey follows bg → fg
  return fromLab([neutral[0], neutral[1] * (1 - w) + Cn * Math.cos(hn) * w, neutral[2] * (1 - w) + Cn * Math.sin(hn) * w]);
}

// ---------- the designed looks: slot → '#rrggbb' (re-anchored with the page), ['#rrggbb', 'fixed'] (kept) or ['#rrggbb', '<role>'] (a variant that follows that page role) ----------
// bg, fg and accent come first: they are the anchors. `alias` names the slots a spec may use under another name.
const THEMES = {
  t1_3b1b: { slots: { bg: '#000000', fg: '#ffffff', accent: '#2dcff4', success: '#6ecb44', warn: '#ffff00', danger: '#ff523f',
      blueD: '#00b8e6', blueE: '#007e9d', teal: '#2fddb2', gold: '#ffa834', maroon: '#ec5371', purple: '#a86cc3',
      greyA: '#dddddd', greyB: '#bbbbbb', greyC: '#888888', greyD: '#444444', greyE: '#222222' },
    alias: { BLUE_C: 'accent', BLUE_D: 'blueD', BLUE_E: 'blueE', TEAL_C: 'teal', GREEN_C: 'success', YELLOW: 'warn', GOLD_C: 'gold', RED_C: 'danger', MAROON_C: 'maroon', PURPLE_C: 'purple',
      GREY_A: 'greyA', GREY_B: 'greyB', GREY_C: 'greyC', GREY_D: 'greyD', GREY_E: 'greyE', WHITE: 'fg', BLACK: 'bg' } },
  t2_keynote_ui: { slots: { bg: '#050508', fg: '#f5f5f7', accent: '#3d6bff', accentOn: '#ffffff', muted: '#a7a7b4', fg2: '#c9c9d4',
      title: ['#f5f3ff', 'fg'], hi: ['#ffffff', 'fg'], soft: ['#ebebf5', 'fg'], iconInk: ['#f2f2f7', 'fg'],
      glowA: '#965aee', glowB: '#3868ff', glowC: '#78d6ff', glowD: '#ff6054', scrim: ['#0c0c16', 'fixed'] } },
  t3_finance_chart: { slots: { bg: '#ffffff', fg: '#0c0c0c', accent: '#006ba2', danger: '#e3120b', success: '#1b9e5a', fg2: '#4f5b61', muted: '#5b666b', meta: '#7c868b', label: ['#3a4246', 'fg2'], dim: '#c6d2d8' } },
  y1_kurzgesagt: { slots: { bg: '#0e0631', fg: '#ffffff', accent: '#32baee', warn: '#facc12', success: '#5cd0b3', danger: '#fc6255', magenta: '#be3a95', violet: '#8a6cf0', planet: '#f48301',
      skyTop: '#05020f', skyBot: '#2a1a6e', haze: '#000000', star: ['#f9fcfb', 'fg'], link: '#7dd3dc', spark: '#e9fdff', ring: '#ffe6be', mote: '#fff6d0', ink: ['#1f1a3a', 'bg'], capsule: ['#ffffff', 'fg'], titleShadow: ['#0a0828', 'fixed'], capShadow: ['#142814', 'fixed'] } },
  y2_vox: { slots: { bg: '#e4ddcf', fg: '#171716', accent: '#b8433f', surface: '#eeedeb', surfaceWarm: '#f6f4ee', sheet: ['#f2f0ea', 'surfaceWarm'], tint: '#d6cdb9', lineBlue: '#508cc8', fiber: '#6e5f46',
      tape: '#e2dcc8', marker: '#dacf08', vignette: ['#281e14', 'fixed'], shade: ['#322819', 'fixed'] } },
  y3_whiteboard: { slots: { bg: '#fbfbfb', fg: '#0a0503', accent: '#ef7226', penCap: '#e8e8e4', penBody: '#26262a' } },
  y5_kinetic_type: { slots: { bg: '#f4efe6', fg: '#111111', accent: '#ffd23f', accentOn: '#111111', warn: '#ff5a36', deep: ['#14213d', 'fg'], sky: '#3a86ff', onWarn: ['#ffffff', 'bg'], outline: ['#111111', 'fixed'] } },
};
P.THEMES = THEMES;
// the constants no palette changes: shadows, gloss, the white outline of a film composited over a picture
P.white = (a = 1) => `rgba(255,255,255,${a})`;
P.black = (a = 1) => `rgba(0,0,0,${a})`;
// error notes the engine writes on the frame (author-facing, whatever the palette)
P.ALERT = { fatal: '#7a1010', note: 'rgba(150,20,20,0.88)', text: '#ffffff' };

P.make = (id, { alpha = false } = {}) => {
  const T = THEMES[id]; if (!T) throw new Error(`no palette for grammar ${id}`);
  const names = Object.keys(T.slots), over = {}, spec = n => T.slots[n], designed = n => Array.isArray(spec(n)) ? spec(n)[0] : spec(n);
  const kept = n => Array.isArray(spec(n)) && spec(n)[1] === 'fixed', roleOf = n => ROLE[n] ? n : Array.isArray(spec(n)) && ROLE[spec(n)[1]] ? spec(n)[1] : null;
  const pal = { id, alpha, dark: false };
  const slotOrAlias = x => names.includes(x) ? x : T.alias && T.alias[x];
  pal.refresh = () => {
    const A0 = { bg: designed('bg'), fg: designed('fg'), accent: designed('accent') };
    const page = n => alpha && (n === 'bg' || n === 'fg') ? null : readRole(n);                    // a film composited over a picture keeps its own ink
    const A1 = { bg: page('bg') || A0.bg, fg: page('fg') || A0.fg, accent: page('accent') || A0.accent };
    const home = ['bg', 'fg', 'accent'].every(k => norm(A0[k]) === norm(A1[k]));
    // a variant (title ≠ fg) follows its role only when the page's role is not the film's own
    const own = n => { const r = roleOf(n), v = r && page(r); return v && (r === n || norm(v) !== norm(designed(r))) ? v : null; };
    let changed = false;
    for (const n of names) {
      const v = (over[n] !== undefined && parse(over[n])) || own(n) || (kept(n) || home ? designed(n) : reanchor(designed(n), A0, A1));
      if (pal[n] !== v) { pal[n] = v; changed = true; }
    }
    const dark = toLab(pal.bg)[0] < 0.6; if (dark !== pal.dark) { pal.dark = dark; changed = true; }
    return changed;
  };
  // a colour of the spec replaces this slot only
  pal.set = (n, x) => { if (x == null || x === '' || !names.includes(n)) return; over[n] = x; pal.refresh(); };
  pal.c = x => { if (x == null || x === '') return null; const n = typeof x === 'string' && slotOrAlias(x); return n ? pal[n] : Array.isArray(x) ? hexOf(x) : parse(x); };
  pal.a = (x, alpha) => { const v = PAINT.hex(pal.c(x)); return `rgba(${v[0]},${v[1]},${v[2]},${alpha})`; };
  pal.mix = (x, y, t) => { const p = toLab(pal.c(x)), q = toLab(pal.c(y)); return fromLab(p.map((v, i) => v + (q[i] - v) * t)); };
  pal.same = (x, y) => { const p = pal.c(x), q = pal.c(y); return !!p && !!q && norm(p) === norm(q); };
  pal.contrast = (x, y) => contrast(pal.c(x), pal.c(y));
  // x when it reads on bg at `min`, else the page's fg or bg, whichever reads better (ink on a colour: pass the colour as bg)
  pal.legible = (x, bg, min = 3) => {
    const f = pal.c(x), b = pal.c(bg);
    return contrast(f, b) >= min ? f : contrast(pal.fg, b) >= contrast(pal.bg, b) ? pal.fg : pal.bg;
  };
  pal.refresh();
  return (P.now = pal);
};

// `cb` runs when the page's colours may have changed (a stylesheet loads, the edits block changes, the colour scheme flips)
P.watch = cb => {
  const root = document.documentElement, obs = new MutationObserver(cb);
  obs.observe(root, { attributes: true });
  if (document.head) obs.observe(document.head, { subtree: true, childList: true, attributes: true, characterData: true });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', cb);
  addEventListener('load', cb, true);
};
})();
