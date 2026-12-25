// A local model without the homework: Mokun picks one that fits, downloads it and runs it itself,
// and the network cable may go.
import { blinks, cup } from "../kit/cup.js";
import { pace } from "../kit/beats.js";
import { endCard } from "../kit/end.js";
import { C, E, P, el, ground, headline, key, knock, put, spring, typed, wrap } from "../kit/kit.js";
import { download, memory, modelBox, scrap } from "../kit/models.js";
import { opening } from "../kit/props.js";
import { laptopSvg } from "./local.js";

const HOLDS = [
  [6, 3],
  [10.4, 2],
  [12.9, 3],
  [18.5, 1],
  [19.6, 3],
  [22.3, 1],
  [25.9, 3]
];
const { beats } = pace(HOLDS);
const NOTES = [
  ["GGUF?", 250, 210, 700, -6, "#fff"],
  ["Q4_K_M?", 330, 660, 716, 5, C.coral],
  ["Which size?", 400, 290, 868, 4, C.ink],
  ["Terminal?", 350, 700, 890, -5, C.cream],
  ["Does it fit?", 400, 280, 1040, -4, C.cream],
  ["Ports?", 270, 720, 1062, 6, "#fff"]
];
const BIG = 9.2;
const GONE = 10.6;
const FITS = 11.6;
const LOAD = [14.7, 17.4];
const CHIPS = [
  ["No other app needed", 640, 17.7],
  ["Powered by llama.cpp", 660, 18.6]
];
const UNPLUG = 21.7;
const QUESTION = "Is my letter too harsh?";
const REPLY = "A little. I’d cut\n“or else”.";

/** What it used to take. */
function homework(stage) {
  const first = opening(stage, "apricot", [540, 1400]);
  const title = headline(first.layer, ["Local AI is a lot", "of *homework.*"], {
    size: 122,
    y: 296
  });
  const scraps = NOTES.map(([text, w, , , , fill]) =>
    scrap(first.layer, text, w, fill, fill === C.ink ? C.white : C.ink)
  );
  const drawCup = cup(first.layer);
  return (b, t) => {
    const w = wrap(b);
    const sway = wrap(t, beats - 2, beats);
    first.draw(b, 8.3);
    title(w, -1.3, 6.6);
    const drop = P(w, 6.7, 0.6, E.in) * 1500;
    scraps.forEach((node, i) => {
      const [, , x, y, r] = NOTES[i];
      const p = P(w, -1.6 + i * 0.12, 0.8, E.expo);
      put(node, {
        x: x + Math.sin(sway * 1.3 + i * 2) * 8,
        y: y + Math.cos(sway * 1.1 + i) * 8 - (1 - p) * 1300 + drop,
        r: r + Math.sin(sway * 0.9 + i) * 1.5,
        o: p > 0 ? 1 : 0
      });
    });
    const inn = P(w, -1.5, 0.8, E.expo);
    drawCup({
      x: 460,
      y: 1700 + (1 - inn) * 900 + drop,
      size: 6.4,
      lean: Math.sin(sway * 1.5) * 4,
      look: [Math.sin(sway * 1.5) * 3, -2.8 + Math.cos(sway * 1.5)],
      blink: blinks(w, [1.4, 3.6, 3.9, 5.4]),
      time: sway,
      heart: 0,
      print: C.white,
      o: inn > 0 && w < 8 ? 1 : 0
    });
  };
}

/** The box that is too large bounces off, the next one goes in. */
function fitting(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["Mokun picks one", "*that fits.*"], {
    size: 112,
    y: 296,
    stroke: C.apricot
  });
  const crate = memory(stage, C.ink);
  const big = modelBox(stage, {
    w: 780,
    h: 220,
    size: "42 GB",
    note: "Too large",
    fill: C.coral,
    print: C.ink
  });
  const right = modelBox(stage, {
    w: 560,
    h: 270,
    size: "14 GB",
    note: "Fits well",
    fill: C.apricot,
    print: C.white
  });
  right.firstElementChild.dataset.safe = "model that fits";
  const front = crate.front();
  const drawCup = cup(stage);
  return (b, t) => {
    paper.open(540, 1400, b < 14.8 ? P(b, 7.2, 0.9, E.inOut) : 0);
    title(b, 7.7, 13.2);
    const drop = P(b, 13.4, 0.6, E.in) * 1500;
    const on = b > 7.6 && b < 14;
    const rise = (1 - P(b, 7.8, 0.9, E.expo)) * 1200;
    const hit = knock(b, BIG, 1.5, 5) + knock(b, FITS, 1.5, 5);
    for (const node of [crate.back, front])
      put(node, { x: 470, y: 1150 + rise + drop + hit * 12, o: on ? 1 : 0 });
    const fall = P(b, BIG - 0.5, 0.5, E.in2);
    const off = P(b, GONE, 0.6, E.in2);
    put(big, {
      x: 470 + off * 1100,
      y: 826 - (1 - fall) * 1300 + off * 90 - knock(b, BIG, 1.4, 4) * 26,
      r: off * 34 + (b > BIG && b < GONE ? Math.sin((t - BIG) * 5) * 1.4 : 0),
      o: on && fall > 0 && off < 1 ? 1 : 0
    });
    const go = P(b, FITS - 0.5, 0.5, E.in2);
    put(right, { x: 470, y: 1140 - (1 - go) * 1500 + drop, o: on && go > 0 ? 1 : 0 });
    drawCup({
      x: 460,
      y: 1750 + rise + drop,
      size: 5.2,
      squash: hit * 0.14,
      look: [
        key(b, [
          [GONE, 0],
          [GONE + 0.5, 3],
          [FITS - 0.4, 0]
        ]),
        -3.4
      ],
      blink: blinks(b, [BIG + 0.1, 12.2]),
      time: t,
      heart: spring(b, FITS + 0.3),
      o: on ? 1 : 0
    });
  };
}

/** One download, and that is the setup. */
function loading(stage) {
  const night = ground(stage, "ink");
  const title = headline(stage, ["Downloads it,", "*runs it.*"], {
    size: 138,
    y: 290,
    color: C.cream,
    stroke: C.apricot
  });
  const card = download(stage, 14, C.apricot);
  card.dataset.safe = "download";
  const chips = CHIPS.map(([text, w], i) => scrap(stage, text, w, i ? C.apricot : "#fff", C.coral));
  const drawCup = cup(stage);
  return (b, t) => {
    night.lift(b < 21.6 ? P(b, 13.6, 0.8, E.inOut) : 0);
    title(b, 14.1, 19.8);
    const drop = P(b, 19.9, 0.6, E.in) * 1500;
    const on = b > 14 && b < 20.5;
    put(card, { y: 620 + (1 - P(b, 14.2, 0.8, E.expo)) * 1300 + drop, o: on ? 1 : 0 });
    const p = P(b, LOAD[0], LOAD[1] - LOAD[0], E.inOut);
    card.fill(p);
    chips.forEach((node, i) =>
      put(node, {
        x: 440 + i * 60,
        y: 1000 + i * 162 + drop,
        r: i ? 2 : -2,
        s: spring(b, CHIPS[i][2]),
        o: on && b > CHIPS[i][2] ? 1 : 0
      })
    );
    drawCup({
      x: 460,
      y: 1750 + (1 - P(b, 14.4, 0.8, E.expo)) * 900 + drop,
      size: 5.8,
      squash: CHIPS.reduce((s, [, , at]) => s + knock(b, at, 1.6, 5), 0) * 0.12,
      look: [-2.6 + p * 5.2, -3.2],
      blink: blinks(b, [15.4, 17.5, 19]),
      steam: 0.2 + p * 0.8,
      time: t,
      heart: 0,
      o: on ? 1 : 0
    });
  };
}

/** The cable goes, the answer still comes. */
function offline(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["Then pull", "*the plug.*"], {
    size: 146,
    y: 290,
    stroke: C.apricot
  });
  const desk = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 });
  const cable = el(desk, "abs", { left: 0, top: 0, width: 0, height: 0 });
  cable.innerHTML = `<svg width="1" height="1" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="M78 0 C 190 0 60 210 420 230" stroke-width="30"/><path d="M78 0 C 190 0 60 210 420 230" stroke="${C.coral}" stroke-width="14"/><path d="M-34 -30 H70 V30 H-34 Z" fill="#fff" stroke-width="8"/><path d="M-4 -30 V-46 H40 V-30" fill="${C.apricot}" stroke-width="8"/></svg>`;
  el(
    desk,
    "abs",
    { left: 0, top: 0, transform: "scale(1.36)", transformOrigin: "0 0" },
    laptopSvg(C.apricot)
  );
  const mine = el(
    desk,
    "abs",
    {
      right: -826,
      top: 44,
      background: C.rule,
      borderRadius: "28px",
      padding: "20px 30px",
      font: "600 47px/1.1 var(--sans)",
      letterSpacing: "-0.03em",
      whiteSpace: "nowrap"
    },
    QUESTION
  );
  mine.dataset.safe = "question";
  const text = el(desk, "abs", {
    left: 142,
    top: 190,
    width: 690,
    font: "400 78px/1.2 var(--serif)",
    letterSpacing: "-0.02em",
    whiteSpace: "pre"
  });
  text.dataset.safe = "answer";
  const type = typed(text, REPLY, false);
  const drawCup = cup(stage);
  return (b, t) => {
    paper.lift(b < 27.6 ? P(b, 20, 0.8, E.inOut) : 0);
    title(b, 20.5, 26.2);
    const drop = P(b, 26.4, 0.6, E.in) * 1500;
    const on = b > 20.4 && b < 27;
    const rise = (1 - P(b, 20.6, 0.9, E.expo)) * 1300;
    put(desk, { x: -4, y: 620 + rise + drop, o: on ? 1 : 0 });
    const out = P(b, UNPLUG, 0.5, E.out);
    put(cable, { x: 850 + out * 110, y: 470 + out * 170, r: out * 38 });
    put(mine, { s: spring(b, 22.4, 1.3, 6), o: b > 22.4 ? 1 : 0 });
    type(b, 23.1, 20);
    drawCup({
      x: 420,
      y: 1750 + rise + drop,
      size: 5.4,
      squash: knock(b, UNPLUG, 1.5, 4) * 0.2,
      look: [
        key(b, [
          [21.2, 3],
          [22.2, 3],
          [22.6, 0]
        ]),
        key(b, [
          [21.2, -1.5],
          [22.6, -3.2]
        ])
      ],
      blink: blinks(b, [UNPLUG + 0.05, 23.6, 25.4]),
      time: t,
      heart: spring(b, 24.5),
      o: on ? 1 : 0
    });
  };
}

export default {
  id: "engine",
  holds: HOLDS,
  cues: [
    ...[1, 3, 5].map((b) => ({ b, kind: "paper" })),
    { b: 6.8, kind: "whoosh" },
    { b: BIG, kind: "thud" },
    { b: GONE, kind: "whoosh" },
    { b: FITS, kind: "thud" },
    { b: FITS + 0.3, kind: "ding" },
    { b: 13.5, kind: "whoosh" },
    ...Array.from({ length: 6 }, (_, n) => ({ b: LOAD[0] + 0.4 + n * 0.4, kind: "tick", n })),
    { b: LOAD[1], kind: "ding" },
    ...CHIPS.map(([, , b], n) => ({ b, kind: "pop", n })),
    { b: 20, kind: "whoosh" },
    { b: UNPLUG, kind: "plug" },
    { b: 22.4, kind: "pop" },
    ...Array.from({ length: 7 }, (_, i) => ({ b: 23.1 + i * 0.16, kind: "key" }))
  ],
  build(stage) {
    const scenes = [homework(stage), fitting(stage), loading(stage), offline(stage)];
    const end = endCard(stage, { exit: "hold" });
    return (b, t) => {
      for (const draw of scenes) draw(b, t);
      end(b);
    };
  }
};
