// The same instructions every month: teach them once, then a short sentence is enough.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import {
  C,
  E,
  P,
  el,
  ground,
  headline,
  knock,
  offset,
  put,
  show,
  spring,
  typed,
  wrap
} from "../kit/kit.js";
import { ask, askCues, opening } from "../kit/props.js";

const RULES = ["Keep it short.", "No jargon.", "Sign it “The Linden School”."];
// The beat a bubble lands, the month it is said in.
const SAID = [
  [-1.2, "March"],
  [-0.6, "April"],
  [0, "May"],
  [1, "June"],
  [2, "July"],
  [3, "August"],
  [4, "September"],
  [5, "October"],
  [6, "November"]
];
const SPOTS = [
  [60, 660, -2],
  [250, 830, 2],
  [90, 1000, -1.5],
  [280, 1170, 1.5],
  [70, 740, 2.5],
  [260, 910, -2.5],
  [100, 1080, 2],
  [230, 700, -3],
  [80, 900, 3]
];
const WRITE = [10.4, 11.6, 12.6];
const STAMP = 15;
const WISH = "/newsletter summer fair";
const ASK = { at: 17.6, type: 18, rate: 16, send: 19.9, out: 26.2 };
const PRINT = [20.4, 22];
const TICKS = [22.6, 23.2, 23.8];

export default {
  id: "skills",
  cues: [
    ...SAID.filter(([b]) => b >= 0).map(([b]) => ({ b, kind: "dull" })),
    { b: 34.8, kind: "dull" },
    { b: 35.4, kind: "dull" },
    { b: 7.4, kind: "whoosh" },
    ...WRITE.map((b) => ({ b, kind: "stroke" })),
    { b: STAMP, kind: "stamp" },
    { b: 16.6, kind: "whoosh" },
    ...askCues(ASK, WISH),
    { b: PRINT[0], kind: "scan" },
    { b: PRINT[1], kind: "print" },
    ...TICKS.map((b, n) => ({ b, kind: "tick", n }))
  ],
  build(stage) {
    const first = opening(stage, "apricot", [540, 1500]);
    const every = headline(first.layer, ["You explain it", "*every* month."], {
      size: 134,
      y: 296
    });
    const bubbles = SAID.map(([, month]) => {
      const node = el(first.layer, "abs", { left: 0, top: 0, transformOrigin: "80px 150px" });
      const card = el(node, "card", {
        left: 0,
        top: 0,
        width: 640,
        height: 196,
        padding: "22px 34px",
        font: "600 42px/1.25 var(--sans)",
        letterSpacing: "-0.02em"
      });
      card.innerHTML = `<div style="font-size:29px;font-weight:500">${month}</div>Keep it short. No jargon.<br>Sign it “The Linden School”.`;
      offset(card, 0.7);
      return node;
    });
    const drawFirst = cup(first.layer);

    const g1 = ground(stage, "paper");
    const teach = headline(stage, ["Teach it *once.*"], { size: 148, y: 300, stroke: C.apricot });
    const recipe = el(stage, "abs", { left: 60, top: 560, transformOrigin: "414px 300px" });
    const sheet = el(recipe, "card", { left: 0, top: 0, width: 828, height: 600 });
    sheet.dataset.safe = "recipe";
    sheet.style.setProperty("--print", C.apricot);
    sheet.innerHTML = `<div class="abs" style="left:46px;top:38px;font:400 76px/1 var(--serif);letter-spacing:-0.02em">Our newsletter</div><div class="abs" style="left:46px;right:46px;top:136px;height:5px;background:${C.ink}"></div>`;
    const lines = RULES.map((text, i) => {
      el(sheet, "abs", {
        left: 46,
        right: 46,
        top: 256 + i * 104,
        height: 3,
        background: "#e8d9c8"
      });
      const node = el(sheet, "abs", {
        left: 46,
        top: 188 + i * 104,
        width: 740,
        font: "500 50px/1.2 var(--sans)",
        letterSpacing: "-0.025em"
      });
      return { node, write: typed(node, text) };
    });
    const stamp = el(recipe, "abs", { left: 640, top: 548, width: 0, height: 0 });
    el(
      stamp,
      "mid",
      {
        position: "absolute",
        left: -190,
        top: -66,
        width: 380,
        height: 132,
        border: `9px solid ${C.coral}`,
        borderRadius: "22px",
        background: C.white,
        color: C.coral,
        font: "700 60px/1 var(--sans)",
        letterSpacing: "0.02em"
      },
      "NEW SKILL"
    );
    const drawSecond = cup(stage);

    const g2 = ground(stage, "ink");
    const short = headline(stage, ["Then one line", "is *enough.*"], {
      size: 134,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const wish = ask(stage, WISH, { y: 600, h: 140, size: 50 });
    const slot = el(stage, "abs", {
      left: 0,
      top: 764,
      width: 1080,
      height: 760,
      overflow: "hidden"
    });
    const letter = el(slot, "abs", { left: 130, top: 0 });
    const page = el(letter, "card", {
      left: 0,
      top: -30,
      width: 660,
      height: 560,
      borderRadius: 14
    });
    page.style.setProperty("--print", C.apricot);
    page.innerHTML = `<div class="abs" style="left:44px;top:62px;font:400 72px/1 var(--serif);letter-spacing:-0.02em">Summer fair</div><div class="abs" style="left:44px;top:168px;width:580px;font:500 38px/1.38 var(--sans);letter-spacing:-0.015em">Come by on Saturday at two.<br>There is cake, music and a raffle.<br>Bring a cup, we bring the coffee.</div><div class="abs" style="left:44px;top:446px;font:italic 400 48px/1 var(--serif)">The Linden School</div>`;
    const ticks = TICKS.map((_, i) => {
      const node = el(letter, "abs", { left: 660, top: [90, 240, 440][i], width: 0, height: 0 });
      const disc = el(node, "abs", {
        left: -42,
        top: -42,
        width: 84,
        height: 84,
        borderRadius: "50%",
        background: C.apricot,
        border: `5px solid ${C.ink}`
      });
      disc.innerHTML = `<svg width="74" height="74" viewBox="0 0 74 74" fill="none" stroke="${C.ink}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 39 L33 51 L55 25"/></svg>`;
      return node;
    });
    const drawThird = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- the same bubble, month after month
      first.draw(b, 9);
      every(w, -1.4, 7);
      const out = P(w, 7.1, 0.6, E.in);
      bubbles.forEach((node, i) => {
        const [at] = SAID[i];
        const [x, y, turn] = SPOTS[i];
        const p = spring(w, at - 0.15, 1.5, 6);
        put(node, {
          x,
          y: y + out * (1300 + i * 50),
          r: turn + out * (i % 2 ? 14 : -14),
          s: 0.3 + 0.7 * p,
          o: w > at - 0.15 && out < 1 ? 1 : 0
        });
      });
      const thump = SAID.reduce((sum, [at]) => sum + knock(w, at, 1.6, 4.5), 0);
      drawFirst({
        x: 560,
        y: 1800 + (1 - P(w, -1.7, 0.8, E.expo)) * 800 + out * 800,
        size: 6.6,
        squash: thump * 0.16 + 0.05,
        lean: Math.sin(w * 1.57) * 4,
        look: [0, 2],
        blink: Math.max(0.45, blinks(b, [1.5, 3.5, 5.5])),
        steam: 0,
        heart: 0,
        time: b,
        print: C.white,
        o: out < 1 ? 1 : 0
      });

      // ---- written down once, stamped
      g1.open(540, 1500, b < 18.2 ? P(b, 7.5, 0.9, E.inOut) : 0);
      const second = b > 7.8 && b < 18;
      teach(b, 8.1, 16.4);
      const fall = P(b, 16.5, 0.6, E.in);
      const hit = knock(b, STAMP, 1.3, 3.2);
      put(recipe, {
        y: (1 - P(b, 8.5, 0.9, E.expo)) * 1500 + fall * 1500 + hit * 18,
        r: -1.6 + hit * 1.4,
        o: second && fall < 1 ? 1 : 0
      });
      offset(sheet, P(b, 9.2, 0.6, E.expo));
      const writing = WRITE.findLastIndex((at) => b >= at);
      lines.forEach(({ node, write }, i) => {
        // Only the line being written has the caret.
        show(node, i <= writing);
        show(node.querySelector(".caret"), i === writing);
        write(b, WRITE[i], [16, 14, 17][i]);
      });
      put(stamp, {
        r: -7,
        s: 2.6 - 1.6 * P(b, STAMP - 0.3, 0.3, E.in),
        o: b > STAMP - 0.3 ? 1 : 0
      });
      drawSecond({
        x: 440,
        y: 1720 + (1 - P(b, 8.7, 0.8, E.expo)) * 800 + fall * 800,
        size: 6.2,
        squash: hit * 0.3,
        look: [b < 14 ? Math.sin(b * 2.6) * 1.8 : 0.8, -3],
        blink: blinks(b, [9.8, 12.2, 15.05]),
        time: b,
        heart: spring(b, 15.4),
        steam: 0.8,
        o: second ? 1 : 0
      });

      // ---- a slash, two words, the letter
      g2.lift(b < 27.6 ? P(b, 16.7, 0.8, E.inOut) : 0);
      show(g2.node, b > 16.7 && b < 27.6);
      short(b, 17.1, 26.1);
      wish(b, ASK);
      const drop = P(b, 26.2, 0.6, E.in);
      const feed = P(b, PRINT[0], PRINT[1] - PRINT[0], E.lin);
      // The sheet comes out line by line, like from a printer.
      const stepped = Math.min(1, (Math.floor(feed * 9) + E.out((feed * 9) % 1)) / 9);
      put(slot, { y: drop * 1500, o: b > PRINT[0] && drop < 1 ? 1 : 0 });
      put(letter, { y: -590 + stepped * 590 });
      ticks.forEach((node, i) =>
        put(node, { s: spring(b, TICKS[i], 1.4, 5), o: b > TICKS[i] ? 1 : 0 })
      );
      drawThird({
        x: 700,
        y: 1770 + (1 - P(b, 17.8, 0.8, E.expo)) * 900 + drop * 900,
        size: 4.9,
        squash:
          knock(b, ASK.send, 1.5, 4) * 0.16 +
          TICKS.reduce((s, t) => s + knock(b, t, 1.6, 5), 0) * 0.12,
        look: [-1.2, -3],
        blink: blinks(b, [19, 21.2, 25]),
        time: b,
        heart: spring(b, 24.2),
        o: b > 17.6 && drop < 1 ? 1 : 0
      });
      end(b);
    };
  }
};
