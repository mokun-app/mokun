// Short 2 — 52 receipts fall into the cup; one sorted sheet comes back out.
import { BASE, COFFEE, blinks, cup } from "../kit/cup.js";
import {
  C,
  E,
  P,
  W,
  clamp,
  el,
  ground,
  headline,
  key,
  knock,
  lerp,
  offset,
  put,
  receipt,
  screen,
  seeded,
  show,
  spring,
  typed,
  underline,
  wrap
} from "../kit/kit.js";
import { END_CUP, endCard } from "../kit/end.js";

const SHOPS = [
  ["Book shop", "€23.90"],
  ["Rail ticket", "€49.00"],
  ["Desk lamp", "€34.50"],
  ["Headset", "€79.00"],
  ["Gardener", "€86.40"],
  ["Paper & Pen", "€12.75"],
  ["Workshop", "€120.00"],
  ["Bistro", "€41.20"]
];
// The rows and sums of the app's own receipts example (site-showcase.ts).
const ROWS = [
  ["Work equipment", 6, "€318.40"],
  ["Books, teaching", 19, "€412.75"],
  ["Commute", 12, "€588.00"],
  ["Training", 2, "€240.00"],
  ["Household", 8, "€693.20"]
];
const ROW_AT = [11.5, 12.5, 13.5, 14.5, 15.5];
const FALL = 1.5;
const RAIN_END = 8.2;

export default {
  id: "receipts",
  beats: 32,
  frames: 1080, // 18.0 s, 106.7 BPM
  cues: [
    ...Array.from({ length: 16 }, (_, i) => ({ b: i * 0.5 + 0.25, kind: "paper" })),
    ...Array.from({ length: 12 }, (_, i) => ({ b: 4.2 + i * 0.26, kind: "key" })),
    { b: 9, kind: "rumble" },
    { b: 10.6, kind: "whoosh" },
    ...ROW_AT.map((b) => ({ b, kind: "print" })),
    { b: 16.5, kind: "ding" },
    { b: 18.4, kind: "whoosh" },
    { b: 19.4, kind: "print" },
    { b: 21.6, kind: "stroke" },
    { b: 23, kind: "pop" },
    { b: 23.5, kind: "pop" },
    { b: 24, kind: "pop" },
    { b: 26.6, kind: "whoosh" },
    { b: 27.6, kind: "print" }
  ],
  build(stage, marks) {
    const g0 = ground(stage, "paper");
    const hook = headline(stage, ["52 receipts.", "*One* ask."], {
      size: 166,
      y: 296,
      stroke: C.apricot
    });
    const ask = el(stage, "card", {
      left: 60,
      top: 300,
      width: 828,
      height: 330,
      padding: "40px 46px",
      borderRadius: "44px",
      font: "500 58px/1.24 var(--sans)",
      letterSpacing: "-0.02em",
      whiteSpace: "nowrap"
    });
    ask.style.setProperty("--print", C.apricot);
    ask.dataset.safe = "the ask";
    const type = typed(ask, "Sort these for my\ntax return and tell me\nwhat’s missing.");

    const g1 = ground(stage, "apricot");
    const sorted = headline(stage, ["Sorted, with", "*totals.*"], { size: 150, y: 296 });

    // Everything between the cup and its coffee is clipped at the coffee's edge.
    const well = el(stage, "fill");
    const strip = el(well, "abs", {
      left: 118,
      top: 0,
      width: 700,
      height: 1100,
      background: "#fff",
      border: `4px solid ${C.ink}`,
      borderBottom: "none",
      borderRadius: "10px 10px 0 0",
      padding: "14px 34px"
    });
    strip.innerHTML = `<div style="display:grid;grid-template-columns:1fr 70px 200px;font:600 28px/56px var(--sans);color:${C.ink2};border-bottom:4px solid ${C.ink}"><span>Category</span><span style="text-align:right">#</span><span style="text-align:right">Total</span></div>${ROWS.map(([name, n, sum]) => `<div class="row" style="display:grid;grid-template-columns:1fr 70px 200px;font:500 41px/80px var(--sans);letter-spacing:-0.02em;border-bottom:3px solid ${C.rule}"><span>${name}</span><span style="text-align:right">${n}</span><span style="text-align:right">${sum}</span></div>`).join("")}`;
    const stamp = el(
      strip,
      "abs",
      {
        left: 34,
        right: 34,
        top: 494,
        display: "grid",
        gridTemplateColumns: "1fr auto",
        font: "600 46px/80px var(--sans)",
        letterSpacing: "-0.02em"
      },
      `<span>47 receipts</span><span style="font:italic 60px/80px var(--serif)">€2,252.35</span>`
    );
    const back = cup(stage);
    const rnd = seeded(41);
    const drops = Array.from({ length: 20 }, (_, i) => {
      const [shop, sum] = SHOPS[i % SHOPS.length];
      return {
        node: receipt(well, {
          shop,
          sum,
          w: 176 + rnd() * 34,
          h: 240 + rnd() * 70,
          seed: 5 + i * 3
        }),
        at: i * 0.5 - 1.25,
        side: i % 2 ? 1 : -1,
        high: 760 + rnd() * 90,
        spin: (rnd() - 0.5) * 150,
        turn: (rnd() - 0.5) * 30,
        sway: rnd() * 6
      };
    });
    stage.append(well); // receipts and the strip in front of the cup's back, clipped by its rim

    const g2 = ground(stage, "ink");
    const honest = headline(stage, ["It says what it", "*couldn’t* read."], {
      size: 134,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const m = marks.receipts;
    const app = screen(stage, "receipts", {
      x: 60,
      y: 630,
      w: 860,
      h: 880,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [
        [19, 380, 1.0],
        [20.0, 380, 1.0],
        [21.6, 660, 1.2, 270]
      ]
    });
    const line = underline(app.marks, [m.need[0], m.need[1], m.need[2], m.need[3]], 8);
    const line2 = underline(app.marks, [m.blurry[0], m.blurry[1], m.blurry[2], m.blurry[3]], 8);
    const odd = [
      ["Photo 14", "€18.60", 220, 5],
      ["Photo 31", "€42.00", 490, -7],
      ["Photo 38", "€27.90", 760, 4]
    ].map(([shop, sum, x, r], i) => ({
      node: receipt(stage, { shop, sum, w: 230, h: 320, blurry: true, seed: 60 + i }),
      x,
      r
    }));

    const g3 = ground(stage, "apricot");
    const drawEnd = cup(stage);
    const end = endCard(stage);

    return (b) => {
      const w = wrap(b, 30);
      show(g0.node, b < 11.5 || b >= 30);
      hook(w, -1.5, 3.4);
      const askIn = P(b, 3.7, 0.7, E.expo);
      const askOut = P(b, 9.9, 0.5, E.in);
      put(ask, { y: (1 - askIn) * -700 - askOut * 800, o: b > 3.7 && askOut < 1 ? 1 : 0 });
      offset(ask, P(b, 4.1, 0.5, E.expo));
      type(b, 4.1, 17);

      // ---- the cup swallows: it opens to each receipt and gulps on the beat
      const raining = b < RAIN_END || b >= 30;
      const gulps = drops.reduce(
        (sum, d) => sum + (raining ? knock(w, d.at + FALL - 0.02, 2, 6) : 0),
        0
      );
      const brew = b > 8.4 && b < 11 ? P(b, 8.4, 1.9, E.in2) * (1 - P(b, 10.4, 0.3)) : 0;
      const size = key(w, [
        [10.4, 10.4],
        [11.4, 18.6],
        [17.9, 18.6]
      ]);
      const pose = {
        x: 500 + Math.sin(b * 38) * brew * 9,
        y:
          key(w, [
            [10.4, 1640],
            [11.4, 2262]
          ]) +
          P(w, 18.2, 0.7, E.in) * 900 +
          (b >= 30 ? (1 - P(b, 30.2, 0.9, E.expo)) * 1000 : 0),
        size,
        squash:
          gulps * 0.1 +
          brew * 0.16 -
          knock(b, 10.5, 1.3, 3.5) * 0.24 +
          ROW_AT.reduce((s, at) => s + knock(b, at, 2, 6), 0) * 0.05,
        look: [
          Math.sin(b * 0.8) * 1.6 * (raining ? 1 : 0),
          raining
            ? -3
            : key(b, [
                [8.4, -3],
                [8.8, 0],
                [10.4, 0.5],
                [10.8, -3]
              ])
        ],
        blink: Math.max(
          brew > 0 ? P(b, 8.6, 0.3) * (1 - P(b, 10.4, 0.15)) * 0.85 : 0,
          blinks(b, [2.1, 5.6, 12, 14, 16.2])
        ),
        steam: raining ? 0 : brew * 1.4,
        time: b * (brew > 0 ? 3 : 1),
        heart: 0,
        print: b < 11.1 || b >= 30 ? C.apricot : C.white,
        o: b < 19.2 || b >= 30 ? 1 : 0
      };
      back(pose);
      const lipX = pose.x + (COFFEE.x - BASE.x) * size;
      const lipY = pose.y - (BASE.y - COFFEE.y) * size * (1 - pose.squash);
      const rx = COFFEE.rx * size * (1 + pose.squash * 0.72);
      well.style.clipPath = `path("M-400 -900 H1500 V2600 H${lipX + rx} V${lipY} A${rx} ${COFFEE.ry * size} 0 0 1 ${lipX - rx} ${lipY} V2600 H-400 Z")`;
      for (const d of drops) {
        // A drop belongs to the pass in which it lands.
        const p = (w - d.at) / FALL;
        const on = raining && p > 0 && p < 1.12 && d.at + FALL < RAIN_END;
        const q = clamp(p, 0, 1.12);
        const fall = q ** 1.7;
        const near = E.out(clamp(q / 0.8));
        const start = 980 + d.sway * 20;
        // Thrown in from the side: up to a crest under the headline, then down into the coffee.
        const y =
          fall < 0.42
            ? lerp(start, d.high, E.out(fall / 0.42))
            : lerp(d.high, lipY + 190, E.in2((fall - 0.42) / 0.58));
        put(d.node, {
          x: lerp(d.side > 0 ? 1260 : -180, lipX, near),
          y,
          r: d.turn * near + d.side * (1 - near) * (60 + d.spin),
          s: lerp(1.2, 0.86, near),
          o: on ? 1 : 0
        });
      }

      // ---- the sheet is printed upwards out of the coffee
      g1.open(lipX, lipY, b < 19 ? P(b, 10.5, 0.9, E.inOut) : 0);
      show(g1.node, b > 10.5 && b < 20);
      sorted(b, 11.0, 17.9);
      const fed = key(b, [
        [11.25, 0],
        ...ROW_AT.flatMap((at, i) => [
          [at - 0.45, i === 0 ? 0 : 76 + i * 83],
          [at, 159 + i * 83, E.expo]
        ]),
        [16.1, 491],
        [16.5, 590, E.expo]
      ]);
      const away = P(b, 17.9, 0.6, E.in);
      put(strip, { y: lipY - fed - away * 1500, x: 0, o: b > 11.25 && away < 1 ? 1 : 0 });
      stamp.style.opacity = b > 16.2 ? "1" : "0";

      // ---- the honest part, in the real app
      g2.open(540, 1240, b < 27.6 ? P(b, 18.4, 0.9, E.inOut) : 0);
      show(g2.node, b > 18.4 && b < 27.6);
      honest(b, 19.0, 26.3);
      const rise = P(b, 19.3, 0.9, E.expo);
      const drop = P(b, 26.35, 0.6, E.in);
      put(app.node, {
        y: (1 - rise) * 1400 + drop * 1500,
        r: (1 - rise) * -5,
        o: b > 19.3 && drop < 1 ? 1 : 0
      });
      offset(app.node, P(b, 19.7, 0.8, E.expo));
      app.draw(b);
      line(P(b, 21.6, 0.5, E.out));
      line2(P(b, 22.0, 0.6, E.out));
      odd.forEach(({ node, x, r }, i) => {
        const at = 23 + i * 0.5;
        put(node, {
          x,
          y: 1530 + (1 - spring(b, at, 1.1, 4.5)) * 700 + drop * 1200,
          r: r + knock(b, at, 1, 2) * 8,
          o: b > at && drop < 1 ? 1 : 0
        });
      });

      g3.open(540, 1300, b < 30 ? P(b, 26.6, 0.9, E.inOut) : 0);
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
    };
  }
};
