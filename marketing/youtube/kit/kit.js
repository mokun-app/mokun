// Shared pieces of the Shorts: palette, easing, and the printed things every scene uses.
// Everything is a pure function of the beat `b`, so a frame can be drawn in any order and the
// last frame of a Short runs into its first one.

import { BEATS, LOOP } from "./beats.js";

export { BEATS, LOOP };
export const W = 1080;
export const H = 1920;
// The area Google keeps free of buttons and captions on a 1080 × 1920 video (README, "Safe area").
export const SAFE = { left: 48, top: 288, right: 888, bottom: 1248 };

export const C = {
  ink: "#1f1410",
  ink2: "#4a372b",
  apricot: "#eba06a",
  paper: "#fcf8f2",
  white: "#ffffff",
  cream: "#fbf3ea",
  coral: "#e8684f",
  coffee: "#7a4a30",
  line: "#4a2a1c",
  rule: "#eaded3"
};

// ---------- time ----------

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, p) => a + (b - a) * p;
export const E = {
  lin: (p) => p,
  in: (p) => p * p * p,
  in2: (p) => p * p,
  out: (p) => 1 - (1 - p) ** 3,
  expo: (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p)),
  inOut: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  back: (p) => 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2
};
/** 0..1 progress of a move that starts at beat `at` and takes `dur` beats. */
export const P = (b, at, dur, ease = E.lin) => ease(clamp((b - at) / dur));
/** Keyframes `[beat, value, ease?]`; the ease belongs to the move that ends at its key. */
export function key(b, keys) {
  if (b <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (b < keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1, ease = E.inOut] = keys[i];
      return lerp(v0, v1, ease((b - t0) / (t1 - t0)));
    }
  }
  return keys.at(-1)[1];
}
/** 0 → 1 with an overshoot that settles: how printed things pop in. */
export const spring = (b, at, freq = 1.5, damp = 5.5) =>
  b <= at ? 0 : 1 - Math.exp(-damp * (b - at)) * Math.cos(2 * Math.PI * freq * (b - at));
/** A knock at beat `at` that rings out around 0: landings, plugs, stamps. */
export const knock = (b, at, freq = 1.6, damp = 4) =>
  b <= at ? 0 : Math.exp(-damp * (b - at)) * Math.sin(2 * Math.PI * freq * (b - at));
/** Beats after `from` belong to the next pass: what they show is already in place at beat 0. */
export const wrap = (b, from = LOOP, beats = BEATS) => (b >= from ? b - beats : b);

export function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ---------- nodes ----------

export function el(parent, cls, css = {}, html = "") {
  const node = document.createElement("div");
  node.className = cls;
  for (const [name, value] of Object.entries(css)) {
    const px = typeof value === "number" && !["opacity", "zIndex", "fontWeight"].includes(name);
    node.style[name] = px ? `${value}px` : value;
  }
  node.innerHTML = html;
  parent.append(node);
  return node;
}
/** Position by transform; hidden nodes leave the page, so they cost nothing to draw. */
export function put(node, { x = 0, y = 0, r = 0, s = 1, sx = s, sy = s, o = 1 }) {
  const shown = o > 0.002 && Math.abs(sx) > 0.002 && Math.abs(sy) > 0.002;
  node.style.display = shown ? "" : "none";
  if (!shown) return;
  node.style.opacity = o >= 0.999 ? "1" : String(o);
  node.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg) scale(${sx}, ${sy})`;
}
export const show = (node, on) => {
  node.style.display = on ? "" : "none";
};
/** How far the second print sits off register, 0..1. */
export const offset = (node, o) => node.style.setProperty("--o", String(o));

// ---------- type ----------

const STROKE = "M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5";

/**
 * A headline whose words rise out of a mask. `lines` are strings; `*word*` is the emphasized
 * one: italic, with the hand-drawn stroke. Returns `draw(b, inAt, outAt)`.
 */
export function headline(
  parent,
  lines,
  { size = 150, x = 60, y = 300, color = C.ink, stroke = C.ink } = {}
) {
  const node = el(parent, "headline", { left: x, top: y, fontSize: size, color });
  node.dataset.safe = lines.join(" ");
  const words = [];
  const strokes = [];
  for (const line of lines) {
    const row = el(node, "headline__row");
    for (const part of line.split(/(\*[^*]+\*)/).filter(Boolean)) {
      const strong = part.startsWith("*");
      const group = document.createElement("span");
      if (strong) group.className = "em";
      for (const word of part.replaceAll("*", "").split(/(\s+)/)) {
        if (!word) continue;
        if (/^\s+$/.test(word)) {
          group.append(" ");
          continue;
        }
        const mask = document.createElement("span");
        mask.className = "mask";
        const inner = document.createElement("span");
        inner.className = "word";
        inner.textContent = word;
        mask.append(inner);
        group.append(mask);
        words.push(inner);
      }
      if (strong) {
        group.insertAdjacentHTML(
          "beforeend",
          `<svg class="stroke" viewBox="0 0 200 14" preserveAspectRatio="none"><path d="${STROKE}" style="stroke:${stroke}"/></svg>`
        );
        strokes.push([group.querySelector("svg"), words.length]);
      }
      row.append(group);
    }
  }
  const draw = (b, inAt, outAt = Infinity) => {
    const gone = b >= outAt + 0.6 + words.length * 0.04;
    show(node, b > inAt && !gone);
    if (b <= inAt || gone) return;
    words.forEach((word, i) => {
      const up = P(b, inAt + i * 0.13, 1.1, E.expo);
      const out = P(b, outAt + i * 0.04, 0.55, E.in);
      word.style.transform = `translateY(${(1 - up) * 118 - out * 118}%)`;
    });
    for (const [stroked, n] of strokes) {
      const p = P(b, inAt + n * 0.13 + 0.35, 0.75, E.out);
      const out = P(b, outAt - 0.1, 0.4);
      // Drawn from the left, and taken away from the left as well.
      stroked.style.clipPath = `inset(-30px ${104 - 108 * p}% -30px ${-4 + 108 * out}%)`;
    }
  };
  draw.node = node;
  return draw;
}

/** Text that is typed; returns `draw(b, at, charsPerBeat)`. */
export function typed(node, text, caret = true) {
  const line = document.createElement("span");
  const bar = document.createElement("span");
  bar.className = "caret";
  node.append(line, ...(caret ? [bar] : []));
  return (b, at, rate) => {
    const n = clamp(Math.floor((b - at) * rate), 0, text.length);
    line.innerHTML = text.slice(0, n).replaceAll("\n", "<br>");
    bar.style.opacity = n < text.length || Math.floor(b * 2) % 2 === 0 ? "1" : "0";
  };
}

// ---------- printed things ----------

/** A receipt: torn edge, a few lines, a sum. Drawn around its center. */
export function receipt(parent, { shop, sum, w = 190, h = 280, blurry = false, seed = 3 }) {
  const rnd = seeded(seed);
  const teeth = 9;
  const step = w / teeth;
  let edge = "";
  for (let i = teeth; i > 0; i--) {
    edge += ` L${(i - 0.5) * step} ${h - 13 + rnd() * 3} L${(i - 1) * step} ${h}`;
  }
  const outline = `M0 0 H${w} V${h}${edge} Z`;
  const rules = Array.from({ length: 5 }, (_, i) => {
    const y = 84 + i * 24;
    return `<path d="M22 ${y} H${w * (0.42 + rnd() * 0.2)} M${w - 58} ${y} H${w - 22}" stroke="${C.rule}" stroke-width="9" stroke-linecap="round"/>`;
  }).join("");
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  node.innerHTML = `<svg width="${w}" height="${h}" style="position:absolute;left:${-w / 2}px;top:${-h / 2}px;overflow:visible">
    <path d="${outline}" transform="translate(9 9)" fill="${C.ink}"/>
    <path d="${outline}" fill="${C.white}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>
    <g ${blurry ? 'filter="url(#smudge)"' : ""}><text x="22" y="48" class="r-shop">${shop}</text>${rules}
    <text x="${w - 22}" y="${h - 32}" text-anchor="end" class="r-sum">${sum}</text></g></svg>`;
  return node;
}

/** Halftone dots as a fill: the riso way to a second tone without a gradient. */
export function dots(id, color, pitch, radius) {
  return `<pattern id="${id}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><circle cx="${pitch / 2}" cy="${pitch / 2}" r="${radius}" fill="${color}"/></pattern>`;
}

/** Paper grain: specks printed once from a seeded generator, so they hold still. */
export function grain(rgb, count, seed) {
  const size = 900;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const rnd = seeded(seed);
  for (let i = 0; i < count; i++) {
    const r = rnd() < 0.9 ? 0.55 + rnd() * 0.6 : 1 + rnd() * 1.2;
    ctx.fillStyle = `rgba(${rgb}, ${0.14 + rnd() * 0.32})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * size, rnd() * size, r, r * (0.6 + rnd() * 0.5), rnd() * 3, 0, 7);
    ctx.fill();
  }
  return `url(${canvas.toDataURL("image/png")})`;
}

/** A full-screen ground; `open(cx, cy, p)` prints it as a growing disc, p 0..1. */
export function ground(parent, tone, ring = tone === "ink" ? C.apricot : C.ink) {
  const edge = el(parent, "ground", { background: ring, display: "none" });
  const node = el(parent, `ground ground--${tone}`);
  return {
    node,
    open(cx, cy, p) {
      show(node, p > 0);
      const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 20;
      // A second ink runs ahead of the disc, like a print that is off register.
      show(edge, p > 0 && p < 1);
      edge.style.clipPath = `circle(${p * far + 70 * Math.sin(Math.PI * p ** 0.6)}px at ${cx + 14}px ${cy + 14}px)`;
      node.style.clipPath = p >= 1 ? "none" : `circle(${p * far}px at ${cx}px ${cy}px)`;
    },
    /** Slides up from below like the next sheet on the press. */
    lift(p) {
      show(node, p > 0);
      node.style.clipPath = "none";
      node.style.transform = `translateY(${(1 - p) * H}px)`;
    }
  };
}

/**
 * A real app screen in a printed frame. `draw(b)` moves the picture under it: keys are
 * `[beat, y, zoom, x?]` with x / y as the shown middle in the capture's own pixels.
 */
export function screen(parent, name, { x, y, w, h, natural, keys }) {
  const node = el(parent, "frame", { left: x, top: y, width: w, height: h });
  const shot = el(node, "shot");
  const cam = el(shot, "cam", { width: natural.w, height: natural.h });
  cam.style.backgroundImage = `url(captures/${name}.png)`;
  const marks = el(cam, "abs");
  return {
    node,
    marks,
    draw(b) {
      const z = key(
        b,
        keys.map(([t, , zoom]) => [t, zoom])
      );
      const s = (w / natural.w) * z;
      const cy = key(
        b,
        keys.map(([t, at]) => [t, at])
      );
      const cx = key(
        b,
        keys.map(([t, , , at = natural.w / 2]) => [t, at])
      );
      const tx = clamp(w / 2 - cx * s, w - natural.w * s, 0);
      const ty = clamp(h / 2 - cy * s, h - natural.h * s, 0);
      cam.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    }
  };
}

/** The hand stroke under a line of a capture; `box` = [x, y, w, h] in the capture's pixels. */
export function underline(parent, [x, y, w, h], width = 5) {
  const node = el(parent, "abs", { left: x - 3, top: y + h * 0.9, width: w + 6, height: h * 0.4 });
  node.innerHTML = `<svg class="stroke stroke--pin" viewBox="0 0 200 14" preserveAspectRatio="none"><path d="${STROKE}" style="stroke:${C.apricot};stroke-width:${width}px"/></svg>`;
  return (p) => {
    node.style.clipPath = `inset(-30px ${104 - 108 * p}% -30px -4%)`;
  };
}
