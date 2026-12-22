// Things more than one Short uses: the first scene that comes back at the end, the box you ask
// Mokun in, the mouse pointer, paper confetti.
import { C, E, LOOP, P, clamp, el, ground, knock, lerp, put, seeded, show, typed } from "./kit.js";

/**
 * The first scene on its own layer. It shows until `until`, and from LOOP on it prints over the
 * end card (which has to `hold`), so the loop has no seam.
 */
export function opening(stage, tone, from = [540, 1400]) {
  const layer = el(stage, "fill");
  const paper = ground(layer, tone);
  return {
    layer,
    draw(b, until) {
      const late = b >= LOOP;
      show(layer, b < until || late);
      layer.style.zIndex = late ? "5" : "";
      paper.open(...from, late ? P(b, LOOP, 0.9, E.inOut) : 1);
    }
  };
}

/** The box you ask in: it comes up, the text is typed, the arrow is pressed. */
export function ask(parent, text, { y, h = 190, size = 46, print = C.apricot, mono = false }) {
  // `put` clears an inline display, so the grid sits inside the node it moves.
  const box = el(parent, "abs", { left: 0, top: 0 });
  const card = el(box, "card", {
    left: 60,
    top: y,
    width: 828,
    height: h,
    padding: "0 150px 0 42px",
    display: "grid",
    alignContent: "center",
    font: `500 ${size}px/1.28 var(${mono ? "--mono" : "--sans"})`,
    letterSpacing: mono ? "-0.04em" : "-0.015em"
  });
  card.style.setProperty("--print", print);
  card.dataset.safe = text;
  const type = typed(el(card, ""), text);
  const send = el(card, "abs", {
    right: 30,
    bottom: Math.min(30, (h - 98) / 2),
    width: 90,
    height: 90,
    borderRadius: "50%",
    background: C.apricot,
    border: `4px solid ${C.ink}`
  });
  send.innerHTML = `<svg width="82" height="82" viewBox="0 0 82 82" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M41 60 V24 M25 39 L41 23 L57 39"/></svg>`;
  /** `at` it rises, `rate` characters a beat from `type` on, `send` presses, `out` it falls. */
  return (b, { at, type: from, rate = 14, send: pressed, out }) => {
    const up = P(b, at, 0.8, E.expo);
    const down = P(b, out, 0.55, E.in);
    put(box, {
      y: (1 - up) * 1300 + down * 1500 + knock(b, pressed, 1.6, 4) * 8,
      o: b > at && down < 1 ? 1 : 0
    });
    type(b, from, rate);
    put(send, { s: 1 - 0.28 * knock(b, pressed - 0.1, 1.5, 5) });
  };
}
/** The cues that belong to an `ask`. */
export const askCues = ({ at, type, rate = 14, send }, text) => [
  { b: at, kind: "whoosh" },
  ...Array.from({ length: Math.floor(text.length / 3) }, (_, i) => ({
    b: type + (i * 3) / rate,
    kind: "key"
  })),
  { b: send, kind: "tap" }
];

/** The mouse pointer; its tip is the point it is put at. */
export function pointer(parent) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  node.innerHTML = `<svg width="90" height="110" viewBox="0 0 45 55" style="position:absolute;left:-8px;top:-6px;overflow:visible"><path d="M4 3 L4 42 L14 33 L21 49 L29 45 L22 30 L36 30 Z" fill="${C.ink}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>`;
  return node;
}

/** Cut paper thrown up from a point at beat `at`. */
export function confetti(parent, count = 26, seed = 9) {
  const rnd = seeded(seed);
  const bits = Array.from({ length: count }, (_, i) => {
    const size = 16 + rnd() * 16;
    const node = el(parent, "abs", {
      left: -size / 2,
      top: -size / 2,
      width: size,
      height: size * (0.5 + rnd() * 0.5),
      background: [C.apricot, C.coral, C.ink, C.white][i % 4],
      border: `3px solid ${C.ink}`
    });
    return { node, vx: (rnd() - 0.5) * 900, vy: -500 - rnd() * 700, turn: (rnd() - 0.5) * 900 };
  });
  return (b, at, x, y) => {
    const t = b - at;
    for (const { node, vx, vy, turn } of bits)
      put(node, {
        x: x + vx * t * 0.75,
        y: y + vy * t * 0.75 + 620 * t * t,
        r: turn * t,
        s: clamp(t * 6),
        o: t > 0 && t < 3 ? 1 : 0
      });
  };
}

/** Where a cup that hops through `stops` = [[beat, x, y]…] is, and how flat it lands. */
export function hop(b, stops, height = 260) {
  let i = stops.length - 1;
  while (i > 0 && b < stops[i][0] - 0.6) i--;
  const [at, x, y] = stops[i];
  const [, px, py] = stops[Math.max(0, i - 1)];
  const p = i === 0 ? 1 : clamp((b - at + 0.6) / 0.6);
  return {
    x: lerp(px, x, p),
    y: lerp(py, y, p) - Math.sin(p * Math.PI) * height,
    squash: i === 0 ? 0 : knock(b, at, 1.5, 4) * 0.24
  };
}
