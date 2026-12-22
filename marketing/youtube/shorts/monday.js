// Short 4 — Monday, eight o'clock: the job runs while its owner sleeps.
import { blinks, cup } from "../kit/cup.js";
import {
  C,
  E,
  P,
  clamp,
  dots,
  el,
  ground,
  headline,
  key,
  knock,
  lerp,
  offset,
  put,
  screen,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { END_CUP, endCard } from "../kit/end.js";

const HOPS = [9, 10, 11, 12, 13, 14];
const ORDERS = [
  ["Linen apron", 2],
  ["Tea towels", 4],
  ["Table runner", 1],
  ["Linen apron", 3],
  ["Napkins", 6],
  ["Linen apron", 2]
];
const STOCK = [
  ["Tea towels", 24, 0.86],
  ["Table runners", 11, 0.42],
  ["Linen aprons", 3, 0.12]
];

/** One flap of the clock: the old upper half folds down, the new lower half lands on it. */
function flap(parent, x, from, to) {
  const w = 208;
  const h = 280;
  const half = (digit, top) => {
    const n = el(parent, "abs", {
      left: x,
      top: top ? 0 : h / 2,
      width: w,
      height: h / 2,
      overflow: "hidden",
      background: C.white,
      border: `5px solid ${C.ink}`,
      borderRadius: top ? "26px 26px 0 0" : "0 0 26px 26px",
      transformOrigin: top ? "50% 100%" : "50% 0"
    });
    n.style[top ? "borderBottomWidth" : "borderTopWidth"] = "2px";
    el(
      n,
      "abs",
      {
        left: -5,
        top: top ? 37 : -h / 2 + 40,
        width: w,
        height: h,
        font: `400 270px/${h - 14}px var(--serif)`,
        letterSpacing: "-0.03em",
        textAlign: "center",
        color: C.ink
      },
      digit
    );
    return n;
  };
  const newTop = half(to, true);
  half(from, false);
  const oldTop = half(from, true);
  const newBottom = half(to, false);
  return (b, at) => {
    show(newTop, b > at);
    const fold = P(b, at, 0.22, E.in2);
    oldTop.style.transform = `scaleY(${1 - fold})`;
    show(oldTop, fold < 1);
    const land = P(b, at + 0.22, 0.2, E.out);
    newBottom.style.transform = `scaleY(${land + knock(b, at + 0.42, 2, 6) * 0.08})`;
    show(newBottom, land > 0);
  };
}

export default {
  id: "monday",
  beats: 32,
  frames: 1200, // 20.0 s, 96 BPM
  cues: [
    { b: 0.5, kind: "clock" },
    { b: 1, kind: "clock" },
    { b: 1.5, kind: "clock" },
    { b: 2, kind: "clock" },
    { b: 2.5, kind: "clock" },
    { b: 3, kind: "clock" },
    { b: 3.5, kind: "clock" },
    { b: 4.2, kind: "flip" },
    { b: 4.35, kind: "flip" },
    { b: 4.5, kind: "flip" },
    { b: 4.75, kind: "ding" },
    { b: 5, kind: "whoosh" },
    { b: 6, kind: "thud" },
    { b: 8, kind: "whoosh" },
    ...HOPS.flatMap((b) => [
      { b, kind: "stamp" },
      { b: b + 0.45, kind: "print" }
    ]),
    { b: 15.5, kind: "whoosh" },
    { b: 16.4, kind: "pop" },
    { b: 16.9, kind: "pop" },
    { b: 17.4, kind: "dull" },
    { b: 19.9, kind: "whoosh" },
    { b: 20.9, kind: "print" },
    { b: 24.4, kind: "tap" },
    { b: 24.6, kind: "ding" },
    { b: 26.6, kind: "whoosh" },
    { b: 27.6, kind: "print" }
  ],
  build(stage, marks) {
    const night = ground(stage, "ink");
    const asleep = headline(stage, ["It’s Monday.", "You’re *asleep.*"], {
      size: 150,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const day = ground(stage, "apricot", C.cream);
    const sun = el(stage, "abs", { left: -520, top: -520, width: 1040, height: 1040 });
    sun.innerHTML = `<svg width="1040" height="1040"><defs>${dots("sundots", C.cream, 22, 8.4)}</defs><circle cx="520" cy="520" r="516" fill="url(#sundots)"/><circle cx="520" cy="520" r="400" fill="${C.paper}"/></svg>`;
    const isnt = headline(stage, ["Mokun *isn’t.*"], { size: 146, y: 360 });
    const clock = el(stage, "abs", { left: 86, top: 0, width: 764, height: 280 });
    const flaps = [
      flap(clock, 0, "7", "8"),
      flap(clock, 330, "5", "0"),
      flap(clock, 548, "9", "0")
    ];
    const colon = el(
      clock,
      "abs",
      {
        left: 220,
        top: 0,
        width: 98,
        height: 280,
        font: "400 250px/230px var(--serif)",
        textAlign: "center"
      },
      ":"
    );
    clock.dataset.safe = "clock";
    const zees = [0, 1, 2].map(() =>
      el(stage, "abs", { font: "italic 400 150px/1 var(--serif)", color: C.apricot }, "z")
    );

    const g1 = ground(stage, "paper");
    const through = headline(stage, ["It goes through", "the *orders.*"], {
      size: 128,
      y: 296,
      stroke: C.apricot
    });
    const low = headline(stage, ["And says what’s", "running *low.*"], {
      size: 118,
      y: 296,
      stroke: C.apricot
    });
    const belt = el(stage, "abs", {
      left: -40,
      top: 1604,
      width: 1160,
      height: 64,
      border: `5px solid ${C.ink}`,
      borderRadius: "32px",
      background: C.apricot
    });
    const rollers = Array.from({ length: 9 }, (_, i) =>
      el(belt, "abs", {
        left: 24 + i * 128,
        top: 9,
        width: 36,
        height: 36,
        border: `5px solid ${C.ink}`,
        borderRadius: "50%",
        background: `linear-gradient(${C.ink}, ${C.ink}) 50% 0 / 5px 100% no-repeat #fff`
      })
    );
    const letters = HOPS.map(() => {
      const n = el(stage, "abs", {
        left: -125,
        top: -160,
        width: 250,
        height: 160,
        transformOrigin: "50% 100%"
      });
      n.innerHTML = `<svg width="250" height="160" style="overflow:visible" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"><rect x="10" y="10" width="244" height="154" rx="10" fill="${C.apricot}"/><rect x="2" y="2" width="244" height="154" rx="10" fill="#fff"/><path d="M6 8 L124 88 L242 8" fill="none"/></svg>`;
      return n;
    });
    const sheet = el(stage, "card", {
      left: 60,
      top: 610,
      width: 828,
      height: 594,
      overflow: "hidden"
    });
    sheet.style.setProperty("--print", C.apricot);
    sheet.dataset.safe = "orders sheet";
    const cell = `font:500 42px/82px var(--sans);letter-spacing:-0.02em;display:grid;grid-template-columns:1fr 150px;padding:0 40px;border-top:3px solid ${C.rule}`;
    sheet.innerHTML = `<div style="height:86px;background:${C.apricot};border-bottom:4px solid ${C.ink};font:600 36px/84px var(--sans);letter-spacing:-0.015em;padding-left:40px">Orders.xlsx</div>${ORDERS.map(([name, n]) => `<div class="row" style="${cell}"><span>${name}</span><span style="text-align:right">${n}</span></div>`).join("")}`;
    const rows = [...sheet.querySelectorAll(".row")];
    const stock = el(stage, "card", {
      left: 60,
      top: 610,
      width: 828,
      height: 594,
      padding: "44px 44px"
    });
    stock.style.setProperty("--print", C.apricot);
    stock.dataset.safe = "stock";
    stock.innerHTML = STOCK.map(
      ([name, n], i) =>
        `<div style="height:168px"><div style="display:flex;justify-content:space-between;font:600 46px/60px var(--sans);letter-spacing:-0.02em"><span>${name}</span><span>${i === 2 ? "only " : ""}${n} left</span></div><div style="margin-top:12px;height:58px;border:4px solid ${C.ink};border-radius:16px;overflow:hidden"><div class="bar" style="height:100%;background:${i === 2 ? C.coral : C.apricot};border-right:4px solid ${C.ink}"></div></div></div>`
    ).join("");
    const bars = [...stock.querySelectorAll(".bar")];
    const drawCup = cup(stage);

    const g2 = ground(stage, "ink");
    const dry = headline(stage, ["Try a *dry run*", "first."], {
      size: 142,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const m = marks.automation;
    const app = screen(stage, "automation", {
      x: 60,
      y: 660,
      w: 860,
      h: 840,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [
        [20.8, 260, 1.74, 380],
        [22.4, 260, 1.74, 380],
        [23.9, 250, 2.7, 1000]
      ]
    });
    const note = el(
      stage,
      "card mid",
      {
        left: 66,
        top: 1112,
        width: 812,
        height: 122,
        borderRadius: "26px",
        font: "600 41px/1 var(--sans)",
        letterSpacing: "-0.015em"
      },
      "It only shows what it would change."
    );
    note.style.setProperty("--print", C.apricot);
    note.dataset.safe = "dry run note";
    const arrow = el(stage, "abs", { left: 0, top: 0, width: 80, height: 100 });
    arrow.innerHTML = `<svg width="90" height="110" viewBox="0 0 45 55"><path d="M4 3 L4 42 L14 33 L21 49 L29 45 L22 30 L36 30 Z" fill="${C.ink}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>`;

    const g3 = ground(stage, "apricot");
    const drawEnd = cup(stage);
    const end = endCard(stage);
    const again = [asleep.node, clock, ...zees];

    return (b) => {
      const w = wrap(b, 30);
      const late = b >= 30;
      // ---- night: the clock turns to eight
      if (late) night.open(540, 1500, P(b, 30.0, 0.9, E.inOut));
      else {
        night.node.style.clipPath = "none";
        show(night.node, b < 6.4);
      }
      asleep(w, -1.3, 4.3);
      const inn = late ? P(b, 30.5, 1.0, E.expo) : 1;
      const up = P(w, 7.7, 0.5, E.in);
      put(clock, {
        y: 660 - (1 - inn) * 1100 - up * 1000,
        x: 0,
        r: knock(b, 4.7, 3, 3) * 2.4,
        o: b < 8.3 || b > 30.5 ? 1 : 0
      });
      flaps.forEach((f, i) => f(w, 4.5 - i * 0.15));
      colon.style.color = b > 5.4 && b < 30 ? C.ink : C.cream;
      const deep = w < 4.7;
      zees.forEach((z, i) => {
        const p = ((((w + 2) * 0.42 + i / 3) % 1) + 1) % 1;
        put(z, {
          x: 770 + p * 170 + Math.sin(p * 9) * 16,
          y: 1130 - p * 200,
          s: 0.35 + p * 0.75,
          r: 10 - p * 24,
          o:
            deep && (b < 5 || b > 31)
              ? Math.min(1, p * 5, (1 - p) * 4) * (late ? P(b, 31, 0.6) : 1)
              : 0
        });
      });

      // ---- day
      day.open(540, 1560, b < 9.2 ? P(b, 4.9, 1.1, E.inOut) : 0);
      show(day.node, b > 4.9 && b < 9.2);
      put(sun, {
        x: 540,
        y: lerp(2500, 1330, P(b, 5.0, 1.8, E.out)),
        s: 1 + Math.sin(b * 1.57) * 0.012,
        o: b > 5 && b < 9.2 ? 1 : 0
      });
      isnt(b, 5.5, 7.8);

      // ---- the orders: one hop, one letter, one row
      g1.lift(b < 21 ? P(b, 7.9, 0.8, E.inOut) : 0);
      show(g1.node, b > 7.9 && b < 21);
      through(b, 8.4, 15.0);
      const work = b > 8 && b < 20.8;
      const beltOut = P(b, 15.3, 0.6, E.in);
      const beltY = (1 - P(b, 8.2, 0.7, E.expo)) * 500 + beltOut * 600;
      put(belt, { y: beltY, o: work && beltOut < 1 ? 1 : 0 });
      const roll = b - 9;
      rollers.forEach(
        (r) =>
          (r.style.transform = `rotate(${E.inOut(clamp((((roll % 1) + 1) % 1) / 0.6)) * 180 + Math.floor(roll) * 180}deg)`)
      );
      letters.forEach((n, i) => {
        // The belt moves one letter further between two hops.
        const step = b - HOPS[i] + 0.98;
        const pos = Math.floor(step) + E.inOut(clamp((((step % 1) + 1) % 1) / 0.55));
        const hit = b > HOPS[i];
        put(n, {
          x: 540 - (1 - pos) * 420,
          y: 1604 + beltY,
          sy: hit ? 0.34 + knock(b, HOPS[i], 1.8, 5) * 0.2 : 1,
          sx: hit ? 1.12 : 1,
          o: work && pos > -1.8 && pos < 3 && beltOut < 1 ? 1 : 0
        });
      });
      const sheetIn = P(b, 8.5, 0.8, E.expo);
      const sheetOut = P(b, 15.4, 0.5, E.in);
      put(sheet, { x: (1 - sheetIn) * 1100 - sheetOut * 1100, o: work && sheetOut < 1 ? 1 : 0 });
      offset(sheet, P(b, 9, 0.6, E.expo));
      rows.forEach((row, i) => {
        const p = P(b, HOPS[i] + 0.12, 0.45, E.expo);
        row.style.opacity = p > 0 ? "1" : "0";
        row.style.transform = `translateY(${(1 - p) * 90}px)`;
        const fresh = 1 - P(b, HOPS[i] + 0.5, 0.6);
        row.style.background = p > 0 && fresh > 0 ? `rgba(235,160,106,${0.45 * fresh})` : "none";
      });

      low(b, 15.6, 19.9);
      const stockIn = P(b, 15.7, 0.8, E.expo);
      put(stock, { x: (1 - stockIn) * 1100, o: b > 15.7 && b < 21 ? 1 : 0 });
      offset(stock, P(b, 16.1, 0.6, E.expo));
      bars.forEach((bar, i) => {
        const at = 16.2 + i * 0.5;
        bar.style.width = `${STOCK[i][2] * 100 * spring(b, at, 1.1, 4.5)}%`;
        bar.style.opacity = b > at ? "1" : "0";
      });

      // ---- the cup: asleep, awake, hopping, then pointing at the short bar
      const hop = HOPS.reduce((sum, at) => {
        const t = b - (at - 0.55);
        return sum + (t > 0 && t < 0.55 ? Math.sin((t / 0.55) * Math.PI) : 0);
      }, 0);
      const land = HOPS.reduce((sum, at) => sum + knock(b, at, 1.7, 5), 0);
      const jump = b > 5.1 && b < 6 ? Math.sin(P(b, 5.1, 0.9) * Math.PI) * 60 : 0;
      const onBelt = P(w, 8.3, 0.7, E.inOut);
      const toShelf = P(w, 15.4, 0.7, E.inOut);
      const sleepy = late ? 1 : 1 - P(b, 4.7, 0.3);
      const beltTop = 1550;
      drawCup({
        x: lerp(540, 690, toShelf),
        y:
          lerp(1560, beltTop, onBelt) +
          toShelf * 90 -
          jump -
          hop * 130 +
          (late ? (1 - P(b, 30.4, 1, E.expo)) * 1100 : 0) +
          P(w, 19.9, 0.6, E.in) * 900,
        size: lerp(8.6, 5.6, onBelt),
        squash:
          sleepy * (0.07 + Math.sin(w * 1.57) * 0.035) +
          knock(b, 6, 1.4, 3.2) * 0.24 +
          land * 0.17 -
          hop * 0.05 +
          (b > 4.85 && b < 5.1 ? P(b, 4.85, 0.25) * 0.14 : 0),
        lean:
          sleepy * (6 + Math.sin(w * 0.785) * 2) -
          toShelf *
            key(b, [
              [16.9, 0],
              [17.3, 7]
            ]),
        look: [toShelf * -2.8, sleepy * 3 + hop * 2 - toShelf * 2.6],
        blink: Math.max(sleepy, blinks(b, [5.2, 7, 9.5, 12.5, 17.5, 18.9])),
        steam: b < 8.2 || late ? 0 : P(b, 8.2, 0.6),
        time: b,
        heart: sleepy > 0 ? 0 : b < 8 ? spring(b, 6.2) : 0,
        print: b < 5.4 || b > 8.4 ? C.apricot : C.white,
        o: b < 20.8 || b >= 30.4 ? 1 : 0
      });

      // ---- the dry run, in the real app
      g2.open(540, 1500, b < 27.6 ? P(b, 19.95, 0.9, E.inOut) : 0);
      show(g2.node, b > 19.95 && b < 27.6);
      dry(b, 20.5, 26.3);
      const rise = P(b, 20.7, 0.9, E.expo);
      const drop = P(b, 26.35, 0.6, E.in);
      put(app.node, {
        y: (1 - rise) * 1300 + drop * 1500,
        r: (1 - rise) * -5,
        o: b > 20.7 && drop < 1 ? 1 : 0
      });
      offset(app.node, P(b, 21.1, 0.8, E.expo));
      app.draw(b);
      const glide = P(b, 23.3, 1.0, E.inOut);
      const click = clamp(1 - Math.abs(b - 24.4) / 0.12);
      const zoom = (860 / m.size[0]) * 2.7;
      put(arrow, {
        x: lerp(980, 60 + 430 + (m.dry[0] + 118 - 1000) * zoom, glide),
        y: lerp(1500, 660 + 420 + (m.dry[1] + 10 - 250) * zoom, glide) + drop * 1500,
        s: 1 - click * 0.16,
        o: b > 23.2 && drop < 1 ? 1 : 0
      });
      put(note, { s: spring(b, 24.7), y: drop * 1500, r: -1.4, o: b > 24.7 && drop < 1 ? 1 : 0 });
      offset(note, P(b, 25, 0.5, E.expo));

      g3.open(540, 1300, b < 30.95 ? P(b, 26.6, 0.9, E.inOut) : 0);
      const leave = P(b, 30.0, 0.7, E.in);
      drawEnd({
        x: END_CUP.x,
        y:
          key(b, [
            [26.8, -80],
            [27.55, END_CUP.y, E.in2]
          ]) -
          leave * 1100,
        size: END_CUP.size,
        squash: knock(b, 27.55, 1.35, 3.4) * 0.26 - leave * 0.12,
        blink: blinks(b, [27.65, 29.2]),
        time: b,
        heart: spring(b, 28.2),
        steam: P(b, 27.8, 0.8),
        print: C.white,
        o: b > 26.8 && leave < 1 ? 1 : 0
      });
      end(b, 27.2, 30.0);
      night.node.style.zIndex = late ? "1" : "";
      for (const n of [...again, drawCup.node]) n.style.zIndex = late ? "2" : "";
    };
  }
};
