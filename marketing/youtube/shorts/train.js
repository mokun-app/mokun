// A bug report on the train: write it into the phone, and the computer at home fixes it.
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
  show,
  spring,
  typed,
  wrap
} from "../kit/kit.js";
import { answer, handset, keyboard, said } from "../kit/phone.js";
import { opening } from "../kit/props.js";
import { trainWindow } from "../kit/train-window.js";
import { laptopSvg } from "./local.js";

const ASK = "The form takes 31 February.\nFix it and test it.";
const TYPE = { at: 9.1, rate: 20 };
const SEND = 11.9;
const STEPS = [
  ["Read dates.ts", 12.6],
  ["Edited dates.ts", 13.2],
  ["Running tests", 13.8]
];
const STRIKE = 17;
const FIX = 17.5;
const TESTS = Array.from({ length: 12 }, (_, i) => 19 + i * 0.17);

/** What the app lists after a coding turn: the files, and how many lines came and went. */
function filesChanged(view, top) {
  const row = (name, more, less, css = "") =>
    `<div style="display:flex;align-items:center;gap:16px;height:74px;padding:0 28px;${css}"><span style="flex:1">${name}</span><b style="color:#2f7d4f">+${more}</b><b style="color:#b8432c">−${less}</b></div>`;
  const node = el(view, "abs", {
    left: 24,
    top,
    width: 628,
    height: 236,
    border: `4px solid ${C.ink}`,
    borderRadius: "30px",
    background: "#fff",
    font: "500 37px/1 var(--sans)",
    letterSpacing: "-0.02em"
  });
  node.innerHTML =
    row("2 Files Changed", 23, 1, `border-bottom:3px solid ${C.rule};color:${C.ink2}`) +
    row("dates.ts", 5, 1) +
    row("dates.test.ts", 18, 0);
  return node;
}

/** The app's line under the bar: which project this chat works in. */
const place = (view) =>
  el(
    view,
    "abs mid",
    {
      left: 176,
      top: 28,
      width: 324,
      height: 68,
      font: "600 36px/1 var(--sans)",
      letterSpacing: "-0.02em"
    },
    "boat-rental"
  );

const CODE = [
  "function isValid(day, month) {",
  "  return day <= 31;",
  "  return day <= daysIn(month);",
  "}"
];

export default {
  id: "train",
  cues: [
    ...[0.5, 1, 2.5, 3, 4.5, 5, 6.5].map((b) => ({ b, kind: "dull" })),
    { b: 7.4, kind: "whoosh" },
    ...Array.from({ length: 15 }, (_, i) => ({ b: TYPE.at + (i * 3) / TYPE.rate, kind: "key" })),
    { b: SEND, kind: "tap" },
    { b: SEND + 0.2, kind: "pop" },
    ...STEPS.map(([, b], n) => ({ b, kind: "tick", n })),
    { b: 14.8, kind: "whoosh" },
    { b: STRIKE, kind: "strike" },
    ...Array.from({ length: 7 }, (_, i) => ({ b: FIX + i * 0.14, kind: "key" })),
    ...TESTS.map((b, n) => ({ b, kind: "tick", n: n % 5 })),
    { b: 21.5, kind: "whoosh" },
    { b: 22.7, kind: "ding" },
    { b: 23.4, kind: "print" },
    { b: 35, kind: "dull" }
  ],
  build(stage) {
    // ---- on the train
    const first = opening(stage, "paper", [540, 1500]);
    const report = headline(first.layer, ["Bug report.", "You’re on a *train.*"], {
      size: 115,
      y: 292,
      stroke: C.apricot
    });
    const cabin = el(first.layer, "abs", { left: 0, top: 0, width: 1080, height: 1920 });
    const window = trainWindow(cabin, { x: 40, y: 610, w: 1000, h: 860 });
    el(cabin, "abs", {
      left: -20,
      top: 1600,
      width: 1120,
      height: 340,
      background: C.apricot,
      borderTop: `8px solid ${C.ink}`
    });
    const lying = el(cabin, "card", {
      left: 0,
      top: 0,
      width: 150,
      height: 268,
      borderWidth: "9px",
      borderRadius: "30px",
      background: C.white
    });
    const mail = el(first.layer, "card", {
      left: 70,
      top: 760,
      width: 800,
      height: 250,
      borderRadius: "44px",
      padding: "34px 44px",
      font: "600 58px/1.18 var(--sans)",
      letterSpacing: "-0.025em",
      transformOrigin: "85% 100%"
    });
    mail.dataset.safe = "bug report";
    mail.innerHTML = `<div style="font:500 38px/1 var(--sans);letter-spacing:-0.015em;color:${C.ink2};margin-bottom:18px">Nora, 9:12</div>Your booking form takes 31 February.`;
    const drawTraveller = cup(first.layer);

    // ---- into the phone
    const g1 = ground(stage, "apricot");
    const code = headline(stage, ["Code from", "*your phone.*"], { size: 138, y: 290 });
    const phone = handset(stage, C.ink);
    place(phone.view);
    const bubble = said(phone.view, ASK.replaceAll("\n", "<br>"));
    const steps = STEPS.map(([text], i) =>
      el(
        phone.view,
        "abs",
        {
          left: 36,
          top: 280 + i * 78,
          font: "500 42px/60px var(--sans)",
          letterSpacing: "-0.015em",
          whiteSpace: "nowrap"
        },
        `<span style="display:inline-block;width:54px;color:${i < 2 ? C.ink : C.apricot}">${i < 2 ? "✓" : "●"}</span>${text}`
      )
    );
    steps.forEach((node, i) => (node.dataset.safe = STEPS[i][0]));
    const { board, keys } = keyboard(phone.view);
    const field = el(phone.view, "abs", {
      left: 24,
      top: 380,
      width: 628,
      height: 138,
      border: `4px solid ${C.ink}`,
      borderRadius: "40px",
      background: "#fff",
      padding: "14px 30px",
      font: "500 38px/1.34 var(--sans)",
      letterSpacing: "-0.025em",
      whiteSpace: "nowrap"
    });
    field.dataset.safe = "message field";
    const type = typed(el(field, ""), ASK);
    const drawWatcher = cup(stage);

    // ---- at home
    const g2 = ground(stage, "ink");
    const home = headline(stage, ["Your computer at", "home *fixes it.*"], {
      size: 112,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const desk = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 });
    el(
      desk,
      "abs",
      { left: 0, top: 0, transform: "scale(1.42)", transformOrigin: "0 0" },
      laptopSvg(C.apricot)
    );
    const editor = el(desk, "abs", {
      left: 130,
      top: 40,
      width: 736,
      font: "500 37px/76px var(--mono)",
      letterSpacing: "-0.05em",
      whiteSpace: "pre"
    });
    editor.dataset.safe = "editor";
    const lines = CODE.map((text, i) => {
      const row = el(editor, "", {
        height: 76,
        margin: "0 -8px",
        padding: "0 8px",
        borderRadius: "10px",
        position: "relative"
      });
      return { row, write: i === 2 ? typed(row, text, false) : (row.textContent = text) };
    });
    const strike = el(lines[1].row, "abs", {
      left: 44,
      top: 36,
      width: 350,
      height: 7,
      background: C.ink,
      transformOrigin: "0 50%"
    });
    const checks = TESTS.map((_, i) =>
      el(
        desk,
        "abs",
        { left: 130 + i * 60, top: 396, width: 50, height: 50 },
        `<svg width="50" height="50" viewBox="0 0 84 84"><circle cx="42" cy="42" r="38" fill="${C.apricot}" stroke="${C.ink}" stroke-width="7"/><path d="M25 44 L38 56 L60 30" fill="none" stroke="${C.ink}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      )
    );
    const count = el(desk, "abs", {
      left: 130,
      top: 470,
      whiteSpace: "nowrap",
      font: "600 44px/1 var(--sans)",
      letterSpacing: "-0.02em"
    });
    const drawWorker = cup(stage);

    // ---- done before the next stop
    const g3 = ground(stage, "paper");
    const before = headline(stage, ["Fixed before", "the next *stop.*"], {
      size: 138,
      y: 290,
      stroke: C.apricot
    });
    const later = el(stage, "abs", { left: 0, top: 0, width: 1080, height: 1920 });
    const passing = trainWindow(later, { x: 40, y: 1080, w: 1000, h: 600 });
    const back = handset(stage, C.ink);
    place(back.view);
    said(back.view, ASK.replaceAll("\n", "<br>"));
    const done = answer(
      back.view,
      276,
      "31 February is refused now, and the message says why. 12 tests pass."
    );
    done.dataset.safe = "answer";
    const files = filesChanged(back.view, 506);
    const drawHappy = cup(stage);
    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      const rattle = (t) => Math.abs(Math.sin(t * Math.PI * 1.5)) ** 8 * 5;
      // ---- the message arrives
      first.draw(b, 8.5);
      report(w, -1.3, 6.8);
      const inn = P(w, -1.6, 0.9, E.expo);
      put(cabin, { y: (1 - inn) * 1500 });
      window.roll(w);
      put(lying, { x: 760, y: 1470 - rattle(w), r: 8, o: b < 7.3 || b >= 34 ? 1 : 0 });
      put(mail, {
        y: Math.sin(w * 1.4) * 5 + P(w, 6.8, 0.6, E.in) * 1500,
        s: spring(w, -0.7, 1.3, 5.5),
        o: w > -0.7 && w < 7.5 ? 1 : 0
      });
      drawTraveller({
        x: 300,
        y: 1690 - rattle(w + 0.1) + (1 - inn) * 900,
        size: 5,
        lean: Math.sin(w * 0.9) * 3,
        look: w > 2.4 && w < 6.6 ? [2.4, -3] : [2.6, 1],
        blink: blinks(w, [1.4, 2.4, 5]),
        steam: 1,
        time: w,
        heart: 0,
        print: C.white,
        o: inn > 0 && w < 8.4 ? 1 : 0
      });

      // ---- typed, sent, and it starts
      g1.open(840, 1600, b < 16.2 ? P(b, 7.4, 0.9, E.inOut) : 0);
      code(b, 7.9, 14.4);
      const up = P(b, 7.6, 0.9, E.expo);
      const away = P(b, 14.7, 0.6, E.in);
      const second = b > 7.6 && away < 1;
      put(phone.node, { x: 110, y: 590 + (1 - up) * 1400 + away * 1500, o: second ? 1 : 0 });
      const typing = P(b, SEND + 0.1, 0.5, E.in);
      put(board, { y: typing * 800 });
      const pressed = Math.floor((b - TYPE.at) * TYPE.rate);
      keys.forEach((k, i) => {
        const hit = pressed >= 0 && pressed < ASK.length && (pressed * 7) % 26 === i;
        k.style.background = hit ? C.apricot : "#fff";
      });
      put(field, { y: typing * 900, o: typing < 1 ? 1 : 0 });
      type(b, TYPE.at, TYPE.rate);
      put(bubble, { s: spring(b, SEND + 0.15, 1.3, 6), o: b > SEND + 0.15 ? 1 : 0 });
      steps.forEach((node, i) => {
        const p = P(b, STEPS[i][1], 0.4, E.out);
        put(node, { y: (1 - p) * 26, o: p });
      });
      drawWatcher({
        x: 480,
        y: 1700 + (1 - P(b, SEND + 0.5, 0.8, E.expo)) * 900 + away * 900,
        size: 5.6,
        squash: STEPS.reduce((s, [, t]) => s + knock(b, t, 1.6, 5), 0) * 0.1,
        look: [0, -3.2],
        blink: blinks(b, [13.5]),
        time: b,
        heart: 0,
        print: C.apricot,
        o: b > SEND + 0.4 && away < 1 ? 1 : 0
      });

      // ---- the cause goes, the tests run
      g2.lift(b < 22.7 ? P(b, 14.9, 0.8, E.inOut) : 0);
      home(b, 15.4, 21.2);
      const fall = P(b, 21.3, 0.6, E.in);
      const third = b > 15.2 && fall < 1;
      put(desk, {
        x: -24,
        y: 640 + (1 - P(b, 15.3, 0.9, E.expo)) * 1300 + fall * 1500,
        o: third ? 1 : 0
      });
      lines[1].row.style.background = b > STRIKE - 0.6 ? "#f6b9ac" : "none";
      put(strike, { sx: P(b, STRIKE, 0.35, E.out) || 0.001, sy: 1 });
      lines[2].write(b, FIX, 32);
      lines[2].row.style.background = b > FIX ? "#c9e6d3" : "none";
      checks.forEach((node, i) =>
        put(node, { s: spring(b, TESTS[i], 1.8, 7), o: b > TESTS[i] ? 1 : 0 })
      );
      const passed = TESTS.filter((t) => b > t).length;
      count.textContent = `${passed} of 12 tests pass`;
      show(count, passed > 0);
      drawWorker({
        x: 480,
        y: 1760 + (1 - P(b, 15.7, 0.8, E.expo)) * 900 + fall * 900,
        size: 5.2,
        squash:
          clamp(
            TESTS.reduce((s, t) => s + knock(b, t, 1.8, 7), 0),
            -0.6,
            0.6
          ) * 0.08,
        lean: Math.sin(b * Math.PI) * 3,
        look: [Math.sin(b * 2.4) * 2.4, -3.2],
        blink: blinks(b, [16.6, 18.6, 20.8]),
        time: b,
        heart: spring(b, 21),
        o: third ? 1 : 0
      });

      // ---- still on the train
      g3.lift(b < 27.6 ? P(b, 21.5, 0.8, E.inOut) : 0);
      before(b, 22.1, 26.2);
      const rise = P(b, 21.9, 0.9, E.expo);
      const leave = P(b, 26.4, 0.6, E.in);
      const last = b > 21.9 && leave < 1;
      put(later, { y: (1 - rise) * 1400 + leave * 1500, o: last ? 1 : 0 });
      passing.roll(b);
      put(back.node, {
        x: 110,
        y: 590 + (1 - rise) * 1500 + leave * 1500 - rattle(b) * 0.5,
        o: last ? 1 : 0
      });
      put(done, { y: (1 - P(b, 22.6, 0.6, E.out)) * 30, o: P(b, 22.6, 0.4) });
      put(files, { s: 0.8 + 0.2 * spring(b, 23.4, 1.4, 6), o: b > 23.4 ? 1 : 0 });
      offset(back.node, 1);
      drawHappy({
        x: 480,
        y: 1800 + (1 - P(b, 22.2, 0.8, E.expo)) * 900 + leave * 900 - rattle(b + 0.1),
        size: 5.4,
        lean: Math.sin(b * 0.9) * 3,
        look: [0, -3],
        blink: blinks(b, [23.8, 25.6]),
        time: b,
        heart: spring(b, 24.3),
        o: last ? 1 : 0
      });
      end(b);
    };
  }
};
