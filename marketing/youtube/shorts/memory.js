// Grandma and the stairs: say it once in a project, and a month later it still counts.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import {
  C,
  E,
  P,
  el,
  ground,
  headline,
  key,
  knock,
  offset,
  put,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { ask, askCues, hop, opening } from "../kit/props.js";

const FLOOR = 1560;
const STEP = { x: 390, w: 118, h: 108, n: 7 };
export const FACTS = ["Grandma can’t do stairs.", "Ben is allergic to nuts.", "We go by train."];
const FACT_AT = [9.2, 10.7, 12];
const WISH = "Find us a flat in Lisbon.";
const ASK = { at: 15.4, type: 15.9, rate: 18, send: 17.6, out: 21.4 };
const ANSWER = 18.6;
const PROJECTS = [
  ["Family trip", "No stairs, no nuts"],
  ["New kitchen", "White, never grey"],
  ["Book club", "Thursdays, no thrillers"]
];
const PROJECT_AT = [22.9, 23.5, 24.1];

/** Grandma, standing on her middle; `print` is her second colour. */
export function grandma(parent, print) {
  const coat = "M-84 -34 Q-104 -196 -48 -222 H48 Q104 -196 84 -34 Q0 -12 -84 -34 Z";
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  node.innerHTML = `<svg width="300" height="400" viewBox="-150 -390 300 400" style="position:absolute;left:-150px;top:-390px;overflow:visible" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
    <g transform="translate(12 10)" fill="${print}" stroke="none"><path d="${coat}"/><circle cy="-272" r="64"/><circle cy="-350" r="32"/></g>
    <path d="M-30 -30 V-6 M30 -30 V-6" stroke-width="14"/><path d="M-52 0 H-16 M16 0 H52" stroke-width="18"/>
    <circle cy="-350" r="32" fill="#fff"/><path d="${coat}" fill="${C.coral}"/>
    <path d="M0 -216 V-26" stroke-width="5"/><g fill="#fff" stroke-width="5"><circle cx="20" cy="-160" r="8"/><circle cx="20" cy="-110" r="8"/></g>
    <circle cy="-272" r="62" fill="${C.cream}"/><path d="M-65 -262 Q-76 -342 0 -342 Q76 -342 65 -262 Q46 -306 0 -306 Q-46 -306 -65 -262 Z" fill="#fff"/>
    <g fill="none" stroke-width="5"><circle cx="-24" cy="-266" r="18"/><circle cx="24" cy="-266" r="18"/><path d="M-6 -266 H6"/></g>
    <g class="eyes" fill="${C.ink}" stroke="none"><circle cx="-22" cy="-268" r="6"/><circle cx="26" cy="-268" r="6"/></g>
    <g fill="#f29989" stroke="none"><ellipse cx="-40" cy="-240" rx="12" ry="7"/><ellipse cx="40" cy="-240" rx="12" ry="7"/></g><path class="mouth" fill="none" stroke-width="5"/>
    <path d="M-70 -176 Q-122 -150 -112 -104" fill="none" stroke-width="20" stroke="${C.ink}"/><path d="M-142 -104 H-84 V-52 H-142 Z M-128 -104 Q-113 -134 -98 -104" fill="${C.ink}"/>
    <g class="arm"><path d="M70 -176 Q112 -160 116 -120" fill="none" stroke-width="20"/><path d="M96 -128 Q98 -152 116 -148 Q126 -146 124 -120 L128 0" fill="none" stroke="${C.coffee}" stroke-width="11"/></g></svg>`;
  const eyes = node.querySelector(".eyes");
  const mouth = node.querySelector(".mouth");
  return Object.assign(node, {
    face(glad, [x, y] = [0, 0]) {
      eyes.setAttribute("transform", `translate(${x} ${y})`);
      mouth.setAttribute(
        "d",
        `M-14 ${-230 - glad * 3} Q0 ${-230 + glad * 13} 14 ${-230 - glad * 3}`
      );
    }
  });
}

/** A project as a folder: 828 wide, its name on it. */
export function folder(parent, name, h, print) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 828, height: h });
  node.innerHTML = `<svg width="828" height="${h}" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round">${[
    [14, print],
    [0, C.apricot]
  ]
    .map(
      ([by, fill]) =>
        `<path transform="translate(${by} ${by})" d="M0 ${h - 26} V26 Q0 0 26 0 H270 Q288 0 298 14 L320 46 H802 Q828 46 828 72 V${h - 26} Q828 ${h} 802 ${h} H26 Q0 ${h} 0 ${h - 26} Z" fill="${fill}"/>`
    )
    .join(
      ""
    )}</svg><div class="abs" style="left:42px;top:66px;font:400 76px/1 var(--serif);letter-spacing:-0.02em;white-space:nowrap">${name}</div>`;
  return node;
}

/** One thing it keeps. */
export function note(parent, text, y) {
  const node = el(parent, "card", {
    left: 34,
    top: y,
    width: 760,
    height: 118,
    borderRadius: "22px",
    padding: "0 34px",
    font: "600 50px/108px var(--sans)",
    letterSpacing: "-0.025em",
    whiteSpace: "nowrap"
  });
  offset(node, 0.6);
  node.innerHTML = text;
  return node;
}

/** The house: three floors, and light in the lowest one. */
const houseSvg = () => {
  const window = (x, y, fill) =>
    `<path d="M${x} ${y} h96 v112 h-96 z M${x + 48} ${y} v112 M${x} ${y + 56} h96" fill="${fill}"/>`;
  const rows = [90, 260].flatMap((y) => [60, 212, 364, 516].map((x) => window(x, y, C.ink2)));
  return `<svg width="672" height="680" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round"><path d="M16 680 V56 H688 V680 Z" fill="${C.apricot}"/><path d="M0 680 V40 H672 V680 Z" fill="${C.cream}"/><path d="M-26 40 H698 V-6 H-26 Z" fill="${C.coral}"/>${rows.join("")}${window(60, 440, "#ffd9a8")}${window(212, 440, "#ffd9a8")}<path d="M400 680 V440 Q400 420 420 420 H520 Q540 420 540 440 V680 Z" fill="${C.apricot}"/><circle cx="516" cy="566" r="8" fill="${C.ink}"/></svg>`;
};

export default {
  id: "memory",
  cues: [
    { b: 3, kind: "thud" },
    { b: 4, kind: "dull" },
    { b: 5, kind: "thud" },
    { b: 7.4, kind: "whoosh" },
    ...FACT_AT.map((b, n) => ({ b, kind: "pop", n })),
    ...FACT_AT.map((b) => ({ b: b + 0.6, kind: "print" })),
    { b: 14.2, kind: "whoosh" },
    ...askCues(ASK, WISH),
    { b: ANSWER, kind: "ding" },
    { b: ANSWER + 1.2, kind: "stroke" },
    { b: 21.6, kind: "whoosh" },
    ...PROJECT_AT.map((b) => ({ b, kind: "print" })),
    ...PROJECT_AT.map((b, n) => ({ b: b + 0.3, kind: "tick", n }))
  ],
  build(stage) {
    // ---- the problem
    const first = opening(stage, "apricot", [540, 1400]);
    const hates = headline(first.layer, ["Grandma", "hates *stairs.*"], { size: 160, y: 296 });
    const stairs = el(first.layer, "abs", { left: 0, top: 0, width: 1080, height: 1920 });
    const treads = Array.from({ length: STEP.n }, () => `v${-STEP.h} h${STEP.w}`).join(" ");
    stairs.innerHTML = `<svg width="1080" height="1920" style="overflow:visible" stroke="${C.ink}" stroke-width="8" stroke-linejoin="round"><path d="M-20 ${FLOOR} H1100 V1960 H-20 Z" fill="${C.cream}"/><path d="M${STEP.x} ${FLOOR} ${treads} V${FLOOR} Z" fill="${C.white}"/></svg>`;
    const sign = el(
      first.layer,
      "card mid",
      {
        left: 120,
        top: 760,
        width: 330,
        height: 140,
        background: C.ink,
        color: C.cream,
        font: "700 68px/1 var(--sans)",
        letterSpacing: "-0.01em"
      },
      "NO LIFT"
    );
    sign.style.setProperty("--print", C.white);
    const granny = grandma(first.layer, C.white);

    // ---- said once, in the project
    const g1 = ground(stage, "paper");
    const once = headline(stage, ["Tell it *once.*"], { size: 150, y: 300, stroke: C.apricot });
    const trip = folder(stage, "Family trip", 640, C.ink);
    trip.dataset.safe = "project";
    const notes = FACTS.map((text, i) => note(trip, text, 180 + i * 146));
    const drawCup = cup(stage);

    // ---- a month later
    const g2 = ground(stage, "ink");
    const knows = headline(stage, ["A month later,", "it still *knows.*"], {
      size: 134,
      y: 292,
      color: C.cream,
      stroke: C.apricot
    });
    const drawAsk = ask(stage, WISH, { y: 606, h: 146, size: 54 });
    const reply = el(stage, "card", {
      left: 60,
      top: 794,
      width: 828,
      height: 290,
      padding: "36px 42px",
      font: "400 60px/1.24 var(--serif)",
      letterSpacing: "-0.018em"
    });
    reply.style.setProperty("--print", C.apricot);
    reply.dataset.safe = "answer";
    reply.innerHTML = `<div style="font:500 36px/1 var(--sans);letter-spacing:-0.015em;color:${C.ink2};margin-bottom:26px">✓ Recalled memory</div>Flat 2 is on the ground floor.<br><i>No stairs for Grandma.</i>`;
    const house = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 }, houseSvg());
    const glad = grandma(stage, C.apricot);
    const heart = el(stage, "abs", { left: -34, top: -30, width: 68, height: 60 });
    heart.innerHTML = `<svg width="68" height="60" viewBox="0 0 68 60"><path d="M34 57 C-14 24 6 -4 24 4 Q32 8 34 16 Q36 8 44 4 C62 -4 82 24 34 57 Z" fill="${C.coral}"/></svg>`;

    // ---- every project for itself
    const g3 = ground(stage, "paper");
    const own = headline(stage, ["Each project", "keeps *its own.*"], {
      size: 138,
      y: 290,
      stroke: C.apricot
    });
    const shelf = PROJECTS.map(([name, keeps]) => {
      const node = folder(stage, name, 204, C.ink);
      node.dataset.safe = name;
      el(
        node,
        "abs",
        {
          left: 44,
          top: 144,
          font: "600 42px/1 var(--sans)",
          letterSpacing: "-0.02em",
          whiteSpace: "nowrap"
        },
        keeps
      );
      return node;
    });
    const drawLast = cup(stage);
    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      first.draw(b, 8.5);
      hates(w, -1.3, 6.8);
      const inn = P(w, -1.6, 0.9, E.expo);
      put(stairs, { y: (1 - inn) * 1300 });
      put(sign, { y: (1 - inn) * -900, r: -4 + knock(w, -0.7, 1, 2) * 8, o: inn > 0 ? 1 : 0 });
      // One brave step up, a wobble, and back down.
      const at = hop(
        w,
        [
          [-0.5, 210, FLOOR],
          [3, STEP.x + 62, FLOOR - STEP.h],
          [5, 210, FLOOR]
        ],
        120
      );
      put(granny, {
        x: at.x,
        y: at.y + (1 - inn) * 1300,
        r: w > 3 && w < 4.6 ? Math.sin((w - 3) * 9) * 5 : Math.sin(w * 1.6) * 1.2,
        sx: 1.18 * (1 + at.squash * 0.4),
        sy: 1.18 * (1 - at.squash * 0.5),
        o: inn > 0 ? 1 : 0
      });
      granny.face(-1, w < 2.4 || w > 5.4 ? [4, -7] : [0, 3]);

      // ---- three facts go into the folder
      g1.open(540, 1400, b < 15.4 ? P(b, 7.5, 0.9, E.inOut) : 0);
      once(b, 8, 13.8);
      const up = P(b, 8, 0.9, E.expo);
      const away = P(b, 14, 0.6, E.in);
      const second = b > 7.9 && away < 1;
      const land = FACT_AT.reduce((s, t) => s + knock(b, t + 0.6, 1.5, 5), 0);
      put(trip, {
        x: 60,
        y: 560 + (1 - up) * 1400 + away * 1500 + land * 10,
        o: second ? 1 : 0
      });
      notes.forEach((n, i) => {
        const p = P(b, FACT_AT[i], 0.65, E.out);
        put(n, {
          x: (1 - p) * 700,
          y: (1 - p) * 560,
          r: (1 - p) * 14,
          s: 0.5 + 0.5 * p,
          o: p > 0 ? 1 : 0
        });
      });
      drawCup({
        x: 480,
        y: 1700 + (1 - P(b, 8.4, 0.8, E.expo)) * 900 + away * 900,
        size: 5.6,
        squash: land * 0.12,
        look: [0, -3.4],
        blink: blinks(b, [9.9, 11.4, 13]),
        time: b,
        heart: spring(b, 13),
        o: second ? 1 : 0
      });

      // ---- the answer that still counts
      g2.lift(b < 22.8 ? P(b, 14.2, 0.8, E.inOut) : 0);
      knows(b, 14.8, 21.3);
      drawAsk(b, ASK);
      const drop = P(b, 21.4, 0.6, E.in);
      const third = b > 14.4 && drop < 1;
      put(reply, {
        y: (1 - P(b, ANSWER, 0.7, E.expo)) * 160 + drop * 1500,
        o: b > ANSWER && drop < 1 ? Math.min(1, (b - ANSWER) * 5) : 0
      });
      const rise = P(b, 16, 1, E.expo);
      put(house, { x: 60, y: 1290 + (1 - rise) * 800 + drop * 900, o: third ? 1 : 0 });
      const walk = P(b, ANSWER + 0.3, 1.2, E.inOut);
      put(glad, {
        x: 1180 - walk * 330,
        y: 1850 - Math.abs(Math.sin(walk * Math.PI * 3)) * 26 + drop * 900,
        r: Math.sin(b * 3.1) * 2,
        s: 1.2,
        o: third && walk > 0 ? 1 : 0
      });
      glad.face(1, [-3, 0]);
      put(heart, {
        x: 850,
        y: 1330 + drop * 900,
        s: spring(b, ANSWER + 1.5),
        o: third ? 1 : 0
      });

      // ---- three projects, three memories
      g3.lift(b < 27.6 ? P(b, 21.6, 0.8, E.inOut) : 0);
      own(b, 22.2, 26.2);
      const leave = P(b, 26.4, 0.6, E.in);
      shelf.forEach((node, i) => {
        const p = P(b, PROJECT_AT[i] - 0.5, 0.8, E.expo);
        put(node, {
          x: 60 + (1 - p) * (i % 2 ? 1100 : -1100),
          y: 600 + i * 222 + leave * 1500,
          o: p > 0 && leave < 1 ? 1 : 0
        });
      });
      const pleased = PROJECT_AT.reduce((s, t) => s + knock(b, t, 1.6, 5), 0);
      drawLast({
        x: 480,
        y: 1720 + (1 - P(b, 22.3, 0.8, E.expo)) * 900 + leave * 900,
        size: 5.4,
        squash: pleased * 0.12,
        look: [
          key(b, [
            [22.6, -2],
            [24.6, 2]
          ]),
          -3
        ],
        blink: blinks(b, [23.2, 25.2]),
        time: b,
        heart: spring(b, 25),
        o: b > 22.3 && leave < 1 ? 1 : 0
      });
      show(g3.node, b > 21.6 && b < 27.6);
      end(b);
    };
  }
};
