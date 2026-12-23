// Small print in a bill gives the AI orders: it is known as outside text, a leaking address is
// refused by a rule, and commands run in a sandbox.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import { barrier, bill, darkDoor, lens, letter, rule, sandbox, stamp } from "../kit/guard.js";
import { C, E, P, el, ground, headline, key, knock, put, spring, wrap } from "../kit/kit.js";
import { opening } from "../kit/props.js";

const STAMP = 10;
const ROAD = 1600;
const BAR = 16.1;
const HIT = 16.4;
const RULES = [
  ["Work in your project", true],
  ["Change your other folders", false],
  ["Read saved passwords", false],
  ["Open unknown websites", false]
];
const RULE_AT = [20.4, 21.4, 22.2, 23];

/** The small print, found. */
function found(stage) {
  const first = opening(stage, "apricot", [540, 1400]);
  const title = headline(first.layer, ["A secret note", "*for your AI.*"], { size: 150, y: 292 });
  const paper = bill(first.layer, 800, C.ink, { left: 400, top: 460 });
  const glass = lens(first.layer, 236, C.ink);
  const drawCup = cup(first.layer);
  return (b) => {
    const w = wrap(b);
    first.draw(b, 8.3);
    title(w, -1.3, 6.6);
    const inn = P(w, -1.6, 0.9, E.expo);
    const drop = P(w, 6.7, 0.6, E.in) * 1500;
    put(paper, { x: 90, y: 650 + (1 - inn) * 1400 + drop, r: -2, o: inn > 0 ? 1 : 0 });
    const near = P(w, -1.1, 0.9, E.expo);
    put(glass, {
      x: 566 + Math.sin(w * 1.1) * 10 + (1 - near) * 900,
      y: 1112 + Math.cos(w * 1.1) * 8 + (1 - near) * 500 + drop,
      s: 1 + knock(w, 2.5, 0.9, 2) * 0.05,
      o: near > 0 ? 1 : 0
    });
    drawCup({
      x: 236,
      y: 1730 + (1 - inn) * 900 + drop,
      size: 4.8,
      lean: Math.sin(w * 0.9) * 3 + 3,
      look: [2.6, -3.2],
      blink: blinks(w, [1.2, 2.6, 2.9, 5.2]),
      time: w,
      heart: 0,
      print: C.white,
      o: inn > 0 && w < 8 ? 1 : 0
    });
  };
}

/** Your words and the bill's words are kept apart. */
function marked(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["Mokun knows it’s", "*not from you.*"], {
    size: 109,
    y: 296,
    stroke: C.apricot
  });
  const mine = el(
    stage,
    "card",
    {
      left: 60,
      top: 606,
      width: 828,
      height: 136,
      padding: "0 36px",
      font: "600 54px/124px var(--sans)",
      letterSpacing: "-0.025em"
    },
    `<b style="background:${C.apricot};border:4px solid ${C.ink};border-radius:16px;padding:12px 20px;margin-right:28px;font-size:44px">YOU</b>What do I owe?`
  );
  mine.dataset.safe = "your question";
  const outside = bill(stage, 560, C.ink);
  const mark = stamp(stage, "FROM OUTSIDE", 730, 88);
  mark.firstElementChild.dataset.safe = "stamp";
  const drawCup = cup(stage);
  return (b) => {
    paper.open(540, 1400, b < 13.9 ? P(b, 7.2, 0.9, E.inOut) : 0);
    title(b, 7.7, 12.3);
    const drop = P(b, 12.4, 0.6, E.in) * 1500;
    const on = b > 7.6 && b < 13;
    const hit = knock(b, STAMP, 1.5, 5);
    put(mine, { x: (1 - P(b, 7.9, 0.8, E.expo)) * -1100, y: drop, o: on ? 1 : 0 });
    put(outside, {
      x: 118 + (1 - P(b, 8.5, 0.8, E.expo)) * 1100,
      y: 800 + drop + hit * 14,
      r: 1.5,
      s: 0.92,
      o: on ? 1 : 0
    });
    const press = P(b, STAMP - 0.3, 0.3, E.in);
    put(mark, { x: 474, y: 1090 + drop, r: -8, s: 2.2 - 1.2 * press, o: press * (on ? 1 : 0) });
    drawCup({
      x: 480,
      y: 1740 + (1 - P(b, 8.1, 0.8, E.expo)) * 900 + drop,
      size: 5,
      squash: hit * 0.16,
      look: [0, -3.2],
      blink: blinks(b, [9.2, 11.4]),
      time: b,
      heart: 0,
      o: on ? 1 : 0
    });
  };
}

/** Even a fooled model cannot post the letter: the address is judged by a rule. */
function stopped(stage) {
  const night = ground(stage, "ink");
  const title = headline(stage, ["If the AI falls", "for it: *blocked.*"], {
    size: 134,
    y: 292,
    color: C.cream,
    stroke: C.apricot
  });
  const why = el(
    stage,
    "card",
    {
      left: 60,
      top: 620,
      width: 828,
      height: 206,
      padding: "34px 40px",
      whiteSpace: "nowrap"
    },
    `<div style="font:500 42px/1 var(--sans);letter-spacing:-0.02em;color:${C.ink2};margin-bottom:28px">The AI tries to open</div><div style="font:500 50px/1 var(--mono);letter-spacing:-0.05em">grab.example/?passwords=…</div>`
  );
  why.style.setProperty("--print", C.apricot);
  why.dataset.safe = "address";
  const no = stamp(stage, "It carries your data", 700, 60);
  no.firstElementChild.dataset.safe = "reason";
  const scene = el(stage, "abs", { left: 0, top: 0, width: 1080, height: 1920 });
  el(scene, "abs", { left: -20, top: ROAD, width: 1120, height: 8, background: C.cream });
  const door = darkDoor(scene);
  const mail = letter(scene);
  const gate = barrier(scene);
  const drawCup = cup(stage);
  return (b) => {
    night.lift(b < 20 ? P(b, 12.5, 0.8, E.inOut) : 0);
    title(b, 13, 18.4);
    const drop = P(b, 18.5, 0.6, E.in) * 1500;
    const on = b > 12.8 && b < 19.1;
    const rise = (1 - P(b, 13, 0.9, E.expo)) * 1200;
    put(scene, { y: rise + drop, o: on ? 1 : 0 });
    put(door, { x: 930, y: ROAD });
    const fall = P(b, BAR - 0.4, 0.4, E.in);
    put(gate, { x: 720, y: ROAD - (1 - fall) * 1700 - Math.abs(knock(b, BAR, 1.2, 5)) * 26 });
    // It slides up to the bar, bumps into it and falls back.
    const x = key(b, [
      [14.2, 330],
      [HIT, 545],
      [HIT + 0.7, 490]
    ]);
    const bump = b > HIT ? Math.sin(P(b, HIT, 0.7) * Math.PI) : 0;
    put(mail, { x, y: ROAD - 4 - bump * 90, r: -bump * 24, s: 0.92 });
    put(why, {
      x: (1 - P(b, 13.6, 0.8, E.expo)) * -1100,
      y: drop,
      o: on ? 1 : 0
    });
    const press = P(b, HIT, 0.3, E.in);
    put(no, { x: 500, y: 890 + drop, r: -3, s: 1.8 - 0.8 * press, o: on ? press : 0 });
    drawCup({
      x: 180,
      y: ROAD + rise + drop,
      size: 4.2,
      squash: knock(b, HIT, 1.5, 5) * 0.14,
      lean: key(b, [
        [14, 0],
        [15, 8],
        [HIT, 8],
        [HIT + 0.5, -5],
        [HIT + 1.4, 0]
      ]),
      look: [2.8, 0],
      blink: blinks(b, [14.4, 17.4]),
      time: b,
      heart: 0,
      o: on ? 1 : 0
    });
  };
}

/** What a command may do, and what it may not. */
function boxed(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["Commands run", "in a *sandbox.*"], {
    size: 122,
    y: 290,
    stroke: C.apricot
  });
  const rows = RULES.map(([text, ok]) => rule(stage, text, ok));
  const box = sandbox(stage, () => cup(stage));
  return (b) => {
    paper.lift(b < 27.6 ? P(b, 18.6, 0.8, E.inOut) : 0);
    title(b, 19.1, 26.2);
    const drop = P(b, 26.4, 0.6, E.in) * 1500;
    const on = b > 18.9 && b < 27;
    const rise = (1 - P(b, 19.2, 0.9, E.expo)) * 900;
    rows.forEach((node, i) => {
      const p = P(b, RULE_AT[i] - 0.4, 0.6, E.expo);
      put(node, {
        x:
          60 + (1 - p) * 1100 - Math.abs(RULES[i][1] ? 0 : knock(b, RULE_AT[i] + 0.1, 2.4, 4) * 12),
        y: 612 + i * 154 + drop,
        o: p > 0 && on ? 1 : 0
      });
    });
    for (const node of box.nodes) put(node, { x: 474, y: 1640 + rise + drop, o: on ? 1 : 0 });
    box.inside({
      x: 460,
      y: 1650 + rise + drop,
      size: 4.8,
      squash: RULE_AT.reduce((s, t) => s + knock(b, t, 1.6, 5), 0) * 0.1,
      lean: Math.sin(b * 1.2) * 3,
      look: [0, -3],
      blink: blinks(b, [20, 22.6, 24.8]),
      time: b,
      heart: spring(b, 24.2),
      o: on ? 1 : 0
    });
  };
}

export default {
  id: "security",
  cues: [
    { b: 2.5, kind: "scan" },
    { b: 6.8, kind: "whoosh" },
    { b: 8.5, kind: "paper" },
    { b: STAMP, kind: "stamp" },
    { b: 12.4, kind: "whoosh" },
    { b: BAR, kind: "thud" },
    { b: HIT + 0.3, kind: "stamp" },
    { b: 18.5, kind: "whoosh" },
    { b: RULE_AT[0], kind: "ding" },
    ...RULE_AT.slice(1).map((b) => ({ b, kind: "dull" }))
  ],
  build(stage) {
    const scenes = [found(stage), marked(stage), stopped(stage), boxed(stage)];
    const end = endCard(stage, { exit: "hold" });
    return (b) => {
      for (const draw of scenes) draw(b);
      end(b);
    };
  }
};
