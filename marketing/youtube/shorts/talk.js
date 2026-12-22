// Both hands in the dough: ask out loud, and the answer comes out loud.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import {
  C,
  E,
  P,
  clamp,
  el,
  ground,
  headline,
  knock,
  offset,
  put,
  screen,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { opening } from "../kit/props.js";

const PRESS = [-1, 0, 1, 2, 3, 4, 5, 6]; // a hand goes into the dough on every beat
const WORDS = ["How", "long", "does", "the", "dough", "have", "to", "rest?"];
const SAID_AT = WORDS.map((_, i) => 9.4 + i * 0.36);
// What the app shows, from which beat.
const STATES = [
  [8, "talk-listening"],
  [13, "talk-thinking"],
  [14.4, "talk-said-0"]
];

/** An oven glove seen from above, its cuff at the top. */
export const glove = (fill) =>
  `<svg width="300" height="420" viewBox="0 0 300 420" style="position:absolute;left:-150px;top:-400px;overflow:visible" stroke="${C.ink}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"><path d="M70 40 H230 V190 Q262 236 250 306 Q236 396 150 400 Q58 398 52 304 Q50 270 60 240 Q18 250 8 214 Q2 186 34 168 Q62 156 70 130 Z" fill="${fill}"/><path d="M50 -900 H250 V54 H50 Z" fill="${C.coral}"/><path d="M50 0 H250 V54 H50 Z" fill="#fff"/><path d="M106 300 Q150 330 196 300 M112 252 Q150 276 190 252" fill="none" stroke-width="6"/></svg>`;

/** The dough, standing on its middle. */
export const DOUGH = `<svg width="820" height="400" viewBox="-410 -330 820 400" style="position:absolute;left:-410px;top:-330px;overflow:visible" stroke="${C.ink}" stroke-width="8" stroke-linejoin="round"><path d="M-330 18 Q-392 -60 -322 -140 Q-270 -236 -130 -240 Q0 -290 140 -238 Q290 -226 334 -128 Q386 -50 318 18 Q0 66 -330 18 Z" transform="translate(18 18)" fill="${C.ink}"/><path d="M-330 18 Q-392 -60 -322 -140 Q-270 -236 -130 -240 Q0 -290 140 -238 Q290 -226 334 -128 Q386 -50 318 18 Q0 66 -330 18 Z" fill="#f6dfb6"/><path d="M-250 -40 Q-214 -8 -160 -14 M182 -20 Q236 -20 262 -58" fill="none" stroke-width="6" stroke-linecap="round"/></svg>`;

/** Bars that move with a voice; `loud` 0..1. */
function voice(parent, count, { x, y, w, h, color }) {
  const node = el(parent, "abs", { left: x, top: y, width: w, height: h });
  const gap = w / count;
  const bars = Array.from({ length: count }, (_, i) =>
    el(node, "abs", {
      left: i * gap + gap * 0.18,
      top: 0,
      width: gap * 0.64,
      height: h,
      borderRadius: "40px",
      background: color,
      border: `4px solid ${C.ink}`
    })
  );
  return Object.assign(node, {
    draw(b, loud) {
      bars.forEach((bar, i) => {
        const arch = Math.sin(((i + 0.5) / count) * Math.PI);
        const wave = 0.5 + 0.5 * Math.sin(b * 5.1 + i * 1.9) * Math.cos(b * 3.3 - i * 0.8);
        const size = clamp(0.14 + loud * arch * (0.25 + wave * 0.75), 0.14, 1) * h;
        bar.style.height = `${size}px`;
        bar.style.top = `${(h - size) / 2}px`;
      });
    }
  });
}

export default {
  id: "talk",
  cues: [
    ...PRESS.filter((b) => b >= 0).map((b) => ({ b, kind: "dull" })),
    ...PRESS.filter((b) => b >= 0).map((b) => ({ b: b + 0.05, kind: "paper" })),
    { b: 35, kind: "dull" },
    { b: 7.4, kind: "whoosh" },
    ...SAID_AT.map((b, n) => ({ b, kind: "pop", n: n % 4 })),
    { b: 14.4, kind: "ding" },
    { b: 19.6, kind: "whoosh" },
    { b: 21.4, kind: "print" },
    { b: 23, kind: "stroke" }
  ],
  build(stage, marks) {
    const first = opening(stage, "apricot", [470, 1500]);
    const full = headline(first.layer, ["Your hands", "are *full.*"], { size: 158, y: 296 });
    const table = el(first.layer, "abs", {
      left: -20,
      top: 1470,
      width: 1120,
      height: 480,
      background: C.cream,
      borderTop: `8px solid ${C.ink}`
    });
    const dough = el(first.layer, "abs", { left: 540, top: 1560, width: 0, height: 0 });
    dough.innerHTML = DOUGH;
    const hands = [-1, 1].map((side) => {
      const node = el(first.layer, "abs", { left: 0, top: 0, width: 0, height: 0 });
      node.innerHTML = `<div style="transform:scaleX(${side})">${glove(C.white)}</div>`;
      return node;
    });
    const flour = Array.from({ length: 14 }, (_, i) =>
      el(first.layer, "abs", {
        left: -10,
        top: -10,
        width: 14 + (i % 4) * 7,
        height: 14 + (i % 4) * 7,
        borderRadius: "50%",
        background: C.white,
        border: `3px solid ${C.ink}`
      })
    );

    const g1 = ground(stage, "paper");
    const just = headline(stage, ["So just *talk.*"], { size: 150, y: 300, stroke: C.apricot });
    const answer = headline(stage, ["“About an hour,", "somewhere *warm.*”"], {
      size: 96,
      y: 296,
      stroke: C.apricot
    });
    const size = marks["talk-listening"].size;
    const apps = STATES.map(([, name]) =>
      screen(stage, name, {
        x: 60,
        y: 520,
        w: 760,
        h: 587,
        natural: { w: size[0], h: size[1] },
        keys: [[0, 0, 1]]
      })
    );
    const saying = el(stage, "abs", {
      left: 60,
      top: 1128,
      width: 800,
      font: "600 56px/1.14 var(--sans)",
      letterSpacing: "-0.025em"
    });
    const words = WORDS.map((word) => {
      const node = document.createElement("span");
      node.textContent = word;
      node.style.cssText = "display:inline-block;margin-right:0.24em";
      saying.append(node);
      return node;
    });
    const waves = voice(stage, 17, { x: 60, y: 1330, w: 760, h: 240, color: C.apricot });

    const g2 = ground(stage, "ink");
    const stays = headline(stage, ["Your voice stays", "on *your* computer."], {
      size: 106,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const laptop = el(stage, "abs", { left: 60, top: 640, width: 0, height: 0 });
    laptop.innerHTML = `<svg viewBox="0 0 700 500" width="828" height="592" style="overflow:visible" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round"><path d="M78 26 q0 -20 20 -20 h504 q20 0 20 20 v380 h-544 z" transform="translate(16 16)" fill="${C.apricot}"/><path d="M62 422 h544 l58 60 q6 14 -12 14 h-636 q-18 0 -12 -14 z" transform="translate(16 0)" fill="${C.apricot}"/><path d="M78 406 V26 q0 -20 20 -20 h504 q20 0 20 20 v380 z" fill="#fff"/><path d="M78 406 h544 l58 60 q6 14 -12 14 h-636 q-18 0 -12 -14 z" fill="#fff"/></svg>`;
    const inside = voice(laptop, 13, { x: 150, y: 130, w: 540, h: 230, color: C.apricot });
    const drawCup = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- two gloves, one dough
      first.draw(b, 8.8);
      full(w, -1.2, 6.9);
      const inn = P(w, -1.5, 0.9, E.expo);
      const out = P(w, 7.1, 0.6, E.in);
      put(table, { y: (1 - inn) * 600 });
      const dent = PRESS.reduce((sum, at) => sum + knock(w, at, 1.25, 3.4), 0);
      put(dough, { y: (1 - inn) * 900, sx: 1 + dent * 0.1, sy: 1 - dent * 0.24 });
      hands.forEach((hand, i) => {
        const side = i ? 1 : -1;
        // Up between its beats, in the dough on them; the two take turns.
        const phase = (((w + i) % 2) + 2) % 2;
        const lift = phase < 1 ? E.out(phase) : 1 - E.in(phase - 1);
        put(hand, {
          x: 540 + side * (170 + out * 900 + (1 - inn) * 900),
          y: 1420 - lift * 190 - out * 600 - (1 - inn) * 600,
          r: side * (50 + lift * 8),
          o: inn > 0 && out < 1 ? 1 : 0
        });
      });
      const last = Math.floor(clamp(w, -1, 6));
      const t = w - last;
      flour.forEach((speck, i) => {
        const angle = (i / 13) * Math.PI;
        const far = 260 + (i % 3) * 90;
        put(speck, {
          x: 540 + Math.cos(angle) * far * (0.6 + E.out(clamp(t)) * 0.7),
          y: 1430 - Math.sin(angle) * far * E.out(clamp(t * 1.2)) * 0.9 + t * t * 210,
          s: 1 - t * 0.5,
          o: w > -1 && w < 7 && t > 0.02 && t < 1 ? 1 : 0
        });
      });

      // ---- said, thought about, answered
      g1.open(470, 1500, b < 20.8 ? P(b, 7.5, 0.9, E.inOut) : 0);
      const second = b > 7.6 && b < 20.6;
      just(b, 8, 13.6);
      answer(b, 14.4, 19.5);
      const fall = P(b, 19.6, 0.6, E.in);
      const up = P(b, 8.2, 0.9, E.expo);
      const state = STATES.findLastIndex(([from]) => b >= from);
      apps.forEach((app, i) => {
        const swap = i > 0 ? knock(b, STATES[i][0], 1.3, 3.6) : 0;
        put(app.node, {
          y: (1 - up) * 1500 + fall * 1500 + swap * 12,
          s: 1 + swap * 0.015,
          o: second && i === state && fall < 1 ? 1 : 0
        });
        offset(app.node, P(b, 8.9, 0.6, E.expo));
        app.draw(b);
      });
      show(saying, second && b < 14.2);
      words.forEach((word, i) => {
        const p = spring(b, SAID_AT[i], 1.4, 6);
        const gone = P(b, 13.7 + i * 0.03, 0.35, E.in);
        word.style.transform = `translateY(${(1 - p) * 40 + gone * 90}px) scale(${0.7 + p * 0.3})`;
        word.style.opacity = b > SAID_AT[i] && gone < 1 ? "1" : "0";
      });
      const asking = P(b, 9.2, 0.3) * (1 - P(b, 12.4, 0.4));
      const answering = P(b, 14.5, 0.3) * (1 - P(b, 18.8, 0.5));
      put(waves, {
        y: (1 - up) * 700 + fall * 700 - answering * 60,
        o: second && fall < 1 ? 1 : 0
      });
      waves.draw(b, Math.max(asking, answering));

      // ---- and nothing of it leaves the laptop
      g2.lift(b < 27.6 ? P(b, 19.8, 0.8, E.inOut) : 0);
      show(g2.node, b > 19.8 && b < 27.6);
      stays(b, 20.3, 26.1);
      const drop = P(b, 26.2, 0.6, E.in);
      const third = b > 20.2 && drop < 1;
      put(laptop, {
        y: (1 - P(b, 20.5, 0.9, E.expo)) * 1400 + drop * 1500,
        o: third ? 1 : 0
      });
      inside.draw(b, P(b, 21.4, 0.5) * (0.75 + 0.25 * Math.sin(b * 1.1)));
      drawCup({
        x: 560,
        y: 1720 + (1 - P(b, 21, 0.8, E.expo)) * 900 + drop * 900,
        size: 5.4,
        squash: knock(b, 21.5, 1.4, 3.4) * 0.2,
        look: [-0.6, -3],
        blink: blinks(b, [22, 24, 25.8]),
        time: b,
        heart: spring(b, 23.4),
        o: third ? 1 : 0
      });
      end(b);
    };
  }
};
