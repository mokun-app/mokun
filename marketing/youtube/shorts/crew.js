// Short 5 — one cup is not enough, so it calls the crew: sub-agents, each one a coffee.
import { BASE, COFFEE, blinks, cup } from "../kit/cup.js";
import {
  C,
  E,
  P,
  clamp,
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

const HAND = "/marketing/mokun_website/assets/img/hand/sub-";
// The names Mokun gives its sub-agents (packages/runtime/src/agent/sub-agent/name-generator.ts).
const ALL = [
  "espresso",
  "ristretto",
  "lungo",
  "doppio",
  "cortado",
  "macchiato",
  "latte",
  "cappuccino",
  "affogato",
  "americano",
  "breve",
  "piccolo",
  "galao",
  "corretto",
  "romano",
  "cafezinho",
  "marocchino",
  "cortadito",
  "bombon",
  "mazagran",
  "frappe",
  "freddo",
  "dalgona",
  "espressino"
];
const CREW = [
  ["cortado", "Cortado", "Compares quotes", 13.4],
  ["bombon", "Bombon", "Checks warranty", 14.4],
  ["latte", "Latte", "Looks up costs", 12.4],
  ["lungo", "Lungo", "Reads reviews", 15.2]
];
const JOBS = ["Quotes", "Warranty", "Setup costs", "Reviews"];
const spot = (i) => ({ x: 60 + (i % 2) * 424, y: 640 + Math.floor(i / 2) * 306 });
const POP = [4.2, 4.7, 5.2, 5.7];

export default {
  id: "crew",
  beats: 32,
  frames: 1024, // 17.1 s, 112.5 BPM
  cues: [
    { b: 0.02, kind: "paper" },
    { b: 1, kind: "dull" },
    { b: 2, kind: "dull" },
    { b: 3, kind: "dull" },
    { b: 3.6, kind: "whoosh" },
    ...POP.map((b, i) => ({ b, kind: "pop", n: i })),
    ...POP.map((b) => ({ b: b + 0.8, kind: "thud" })),
    { b: 7.9, kind: "whoosh" },
    { b: 8.6, kind: "print" },
    { b: 8.8, kind: "print" },
    { b: 9, kind: "print" },
    { b: 9.2, kind: "print" },
    ...CREW.map(([, , , b], i) => ({ b, kind: "tick", n: i * 2 })),
    { b: 15.9, kind: "whoosh" },
    { b: 17, kind: "print" },
    ...[18, 18.4, 18.8, 19.2].map((b) => ({ b: b + 0.6, kind: "paper" })),
    { b: 20.2, kind: "ding" },
    { b: 21.9, kind: "whoosh" },
    ...Array.from({ length: 6 }, (_, i) => ({ b: 22.7 + i * 0.25, kind: "pop", n: i })),
    { b: 26.6, kind: "whoosh" },
    { b: 27.6, kind: "print" },
    ...[30.9, 31.2, 31.5].map((b) => ({ b, kind: "paper" }))
  ],
  build(stage, marks) {
    const g0 = ground(stage, "apricot");
    const one = headline(stage, ["One cup", "isn’t *enough.*"], { size: 162, y: 296 });
    const calls = headline(stage, ["So it calls", "the *crew.*"], { size: 172, y: 296 });
    const drawBig = cup(stage);
    const folders = JOBS.map((job, i) => {
      const n = el(stage, "abs", { left: -210, top: -92, width: 420, height: 92 });
      n.innerHTML = `<svg width="420" height="100" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"><path d="M14 104 v-88 h120 l14 14 h266 v74 z" fill="${C.ink}"/><path d="M4 92 v-88 h120 l14 14 h278 v74 z" fill="${i % 2 ? C.paper : C.white}"/></svg><div class="abs" style="left:32px;top:28px;font:600 42px/52px var(--sans);letter-spacing:-0.015em">${job}</div>`;
      return n;
    });
    const hoppers = CREW.map(([id]) =>
      el(
        stage,
        "abs",
        { left: -180, top: -295, width: 360, height: 360, transformOrigin: "50% 82%" },
        `<img src="${HAND}${id}.svg" width="360" height="360">`
      )
    );

    const g1 = ground(stage, "paper");
    const four = headline(stage, ["Four jobs,", "*same time.*"], {
      size: 150,
      y: 296,
      stroke: C.apricot
    });
    const panels = CREW.map(([id, name, job], i) => {
      const { x, y } = spot(i);
      const n = el(stage, "card", {
        left: x,
        top: y,
        width: 404,
        height: 286,
        background: i % 3 ? C.apricot : "#fff"
      });
      n.style.setProperty("--print", i % 3 ? C.ink : C.apricot);
      n.dataset.safe = name;
      n.innerHTML = `<img class="abs fig" src="${HAND}${id}.svg" width="244" height="244" style="left:-24px;top:-36px;transform-origin:50% 82%"><div class="abs" style="left:192px;top:78px;font:400 50px/1 var(--serif);letter-spacing:-0.02em">${name}</div>
        <div class="abs" style="left:28px;top:172px;font:600 37px/1 var(--sans);letter-spacing:-0.02em;white-space:nowrap">${job}</div>
        <div class="abs" style="left:26px;right:26px;bottom:24px;height:30px;border:4px solid ${C.ink};border-radius:15px;overflow:hidden;background:#fff"><div class="bar" style="height:100%;background:${C.ink}"></div></div>
        <div class="abs ok" style="left:134px;top:14px;width:54px;height:54px;border-radius:50%;background:${C.ink};display:grid;place-items:center"><svg width="34" height="26" viewBox="0 0 34 26" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l9 9L30 4"/></svg></div>`;
      return {
        n,
        fig: n.querySelector(".fig"),
        bar: n.querySelector(".bar"),
        ok: n.querySelector(".ok")
      };
    });

    const watch = cup(stage);

    const g2 = ground(stage, "ink");
    const back = headline(stage, ["One answer", "comes *back.*"], {
      size: 158,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const m = marks.crew;
    const app = screen(stage, "crew", {
      x: 60,
      y: 658,
      w: 828,
      h: 340,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [
        [16, 50, 1.45, 150],
        [17.9, 50, 1.45, 150],
        [19.4, 140, 1.45, 150]
      ]
    });
    const drawAnswer = cup(stage);
    const well = el(stage, "fill");
    const reports = CREW.map((_, i) => {
      const n = el(well, "abs", {
        left: -70,
        top: -90,
        width: 140,
        height: 180,
        border: `5px solid ${C.ink}`,
        borderRadius: "10px",
        background: i % 2 ? C.apricot : "#fff"
      });
      n.innerHTML = `<div style="margin:30px 22px;height:8px;border-radius:4px;background:${C.ink};box-shadow:0 26px 0 ${C.ink},0 52px 0 ${C.ink},0 78px 0 ${C.ink}"></div>`;
      return n;
    });
    const answer = el(
      stage,
      "card",
      { left: 60, top: 1050, width: 828, height: 190, padding: "30px 40px" },
      `<div style="font:400 66px/1.05 var(--serif);letter-spacing:-0.02em">My pick: <i>Brandt IT.</i></div><div style="margin-top:12px;font:500 37px/1.2 var(--sans);letter-spacing:-0.015em;color:${C.ink2}">€120 more, but three years on site.</div>`
    );
    answer.style.setProperty("--print", C.apricot);
    answer.dataset.safe = "answer";

    const g3 = ground(stage, "paper");
    const all = headline(stage, ["Each a coffee.", "A crew of *24.*"], {
      size: 132,
      y: 296,
      stroke: C.apricot
    });
    const wall = [...ALL, "mokun"].map((id, i) =>
      el(
        stage,
        "abs",
        {
          left: 34 + (i % 5) * 202,
          top: 606 + Math.floor(i / 5) * 214,
          width: 206,
          height: 206,
          transformOrigin: "50% 82%"
        },
        `<img class="abs" src="${id === "mokun" ? "/marketing/promo-video/brand/cup.svg" : `${HAND}${id}.svg`}" style="${id === "mokun" ? "left:18px;top:22px;width:170px" : "left:-34px;top:-44px;width:274px"}">`
      )
    );

    const g4 = ground(stage, "apricot");
    const drawEnd = cup(stage);
    const end = endCard(stage);

    return (b) => {
      const w = wrap(b, 30);
      const late = b >= 30;
      show(g0.node, b < 9.2 || late);
      one(w, -1.5, 3.5);
      // ---- the pile on its head
      const load = key(w, [
        [-1.5, 0],
        [0, 0.6],
        [1, 0.72],
        [2, 0.86],
        [3, 1]
      ]);
      const free = P(w, 3.7, 0.3, E.out);
      const size = 7.6;
      const out = P(w, 7.7, 0.6, E.in);
      const sway = Math.sin(w * Math.PI) * 5.5 * (1 - free) * (w > -1 ? 1 : 0);
      const spit = POP.reduce((s, at) => s + knock(b, at - 0.05, 1.7, 4.5), 0);
      const dent = [1, 2, 3].reduce((s, at) => s + knock(w, at, 2.4, 5), 0);
      const pose = {
        x: 510,
        y: 1440 + out * 1100 + (late ? (1 - P(b, 30.2, 0.8, E.expo)) * 1100 : 0),
        size,
        squash:
          load * 0.2 * (1 - free) +
          dent * 0.06 -
          knock(b, 3.75, 1.3, 3) * 0.26 +
          (b > 4 ? spit * 0.14 : 0),
        lean: sway,
        look: [sway * 0.35, free ? -2.5 : -1.5 + Math.sin(w * 6) * 0.4],
        blink: Math.max((1 - free) * 0.55 * load, blinks(b, [4.4, 6.4])),
        steam: free,
        time: b,
        heart: 0,
        print: C.white,
        o: b < 8.4 || late ? 1 : 0
      };
      drawBig(pose);
      const lipY = pose.y - (BASE.y - COFFEE.y) * size * (1 - pose.squash);
      const lipX = pose.x + (COFFEE.x - BASE.x) * size;
      folders.forEach((n, i) => {
        const land = [-1.1, -0.8, -0.5, 0][i];
        const fall = P(w, land - 0.5, 0.5, E.in2);
        const lift = lipY - 6 - i * 90;
        const tilt = Math.sin(w * Math.PI - i * 0.5) * (1.2 + i * 1.5) * (1 - free);
        const lean = Math.tan((sway * Math.PI) / 180) * (420 + i * 90);
        // Thrown up when the cup straightens, and gone with the headline.
        const up = E.out(clamp((w - 3.72 - (3 - i) * 0.04) / 0.8));
        put(n, {
          x:
            lipX +
            (1 - E.out(clamp((w - land + 0.5) / 0.5))) * 1100 +
            lean * 0.75 +
            tilt * 4 +
            up * (i % 2 ? 420 : -420),
          y: lift - (1 - fall) * 70 - up * 1500,
          r: tilt + up * (i % 2 ? 60 : -50),
          o: (w > land - 0.5 && b < 4.8) || (late && w > land - 0.5) ? 1 : 0
        });
      });
      calls(b, 4.5, 7.6);
      hoppers.forEach((n, i) => {
        // Out of the coffee in an arc, one per half beat, and onto the floor beside the big cup.
        const p = clamp((b - POP[i]) / 0.8);
        const to = [
          [140, 1600],
          [400, 1690],
          [660, 1690],
          [920, 1600]
        ][i];
        const x = lerp(lipX, to[0], E.lin(p));
        const y = lerp(lipY, to[1], p) - Math.sin(p * Math.PI) * 330;
        const bump = knock(b, POP[i] + 0.8, 1.7, 4.5);
        const hop = p >= 1 ? Math.abs(Math.sin((b - POP[i]) * Math.PI)) * 16 : 0;
        put(n, {
          x,
          y: y - hop + out * 900,
          sx: (0.3 + 0.7 * E.out(p)) * (1 + bump * 0.2),
          sy: (0.3 + 0.7 * E.out(p)) * (1 - bump * 0.28),
          r: (1 - p) * (i % 2 ? 50 : -50),
          o: b > POP[i] && b < 8.4 ? 1 : 0
        });
      });

      // ---- four at once
      g1.open(510, 1300, b < 17 ? P(b, 7.8, 0.9, E.inOut) : 0);
      show(g1.node, b > 7.8 && b < 17);
      four(b, 8.3, 15.8);
      panels.forEach(({ n, fig, bar, ok }, i) => {
        const at = 8.4 + i * 0.2;
        const done = CREW[i][3];
        const away = P(b, 15.7 + i * 0.05, 0.5, E.in);
        put(n, {
          s: 0.6 + 0.4 * spring(b, at, 1.3, 5),
          y: away * 1500,
          o: b > at && away < 1 ? 1 : 0
        });
        offset(n, P(b, at + 0.4, 0.5, E.expo));
        // Each one works at its own pace: steady, with the small stops real work has.
        const p = clamp((b - 9.4) / (done - 9.4));
        bar.style.width = `${clamp(p + Math.sin(p * Math.PI * (3 + i)) * 0.035) * 100}%`;
        const beat = Math.abs(Math.sin((b + i * 0.25) * Math.PI));
        const joy = knock(b, done, 1.5, 3);
        fig.style.transform =
          b < done
            ? `translateY(${-beat * 9}px) scaleY(${0.96 + beat * 0.05}) rotate(${Math.sin((b + i * 0.5) * Math.PI) * 3}deg)`
            : `translateY(${-Math.max(0, joy) * 46}px) scale(${1 + joy * 0.12}, ${1 + joy * 0.1})`;
        ok.style.transform = `scale(${spring(b, done)})`;
      });

      const near = P(b, 9.2, 0.9, E.expo) - P(b, 15.7, 0.5, E.in);
      watch({
        x: 500,
        y: 1690 + (1 - near) * 800,
        size: 5.4,
        blink: blinks(b, [10.5, 12.5, 14.5]),
        time: b,
        heart: 0,
        print: C.apricot,
        o: b > 9.2 && b < 16.3 ? 1 : 0,
        look: [Math.sin(b * Math.PI * 0.5) * 2.8, -3],
        lean: Math.sin(b * Math.PI * 0.5) * 3,
        squash:
          Math.sin(b * Math.PI * 2) * 0.012 +
          CREW.reduce((s, [, , , at]) => s + knock(b, at, 1.6, 4), 0) * -0.09
      });

      // ---- one answer
      g2.open(470, 940, b < 23 ? P(b, 15.9, 0.9, E.inOut) : 0);
      show(g2.node, b > 15.9 && b < 23);
      back(b, 16.4, 21.7);
      const rise = P(b, 16.6, 0.8, E.expo);
      const drop = P(b, 21.75, 0.5, E.in);
      put(app.node, {
        y: (1 - rise) * 1300 + drop * 1500,
        r: (1 - rise) * 4,
        o: b > 16.6 && drop < 1 ? 1 : 0
      });
      offset(app.node, P(b, 17, 0.7, E.expo));
      app.draw(b);
      const aSize = 6.4;
      const gulps = [18, 18.4, 18.8, 19.2].reduce((s, at) => s + knock(b, at + 0.72, 2, 5), 0);
      const answerPose = {
        x: 500,
        y: 1720 + (1 - P(b, 16.9, 0.8, E.expo)) * 900 + drop * 1300,
        size: aSize,
        squash: gulps * 0.12 - knock(b, 20.1, 1.3, 3.5) * 0.2 + (b > 19.9 && b < 20.1 ? 0.1 : 0),
        look: [0, b < 20 ? -3 : -2.4],
        blink: blinks(b, [17.8, 20, 21]),
        steam: b > 20.3 ? 0 : 0,
        time: b,
        heart: spring(b, 20.6),
        print: C.apricot,
        o: b > 16.9 && drop < 1 ? 1 : 0
      };
      drawAnswer(answerPose);
      const aLipY = answerPose.y - (BASE.y - COFFEE.y) * aSize * (1 - answerPose.squash);
      const aLipX = answerPose.x + (COFFEE.x - BASE.x) * aSize;
      const rx = COFFEE.rx * aSize;
      well.style.clipPath = `path("M-400 -900 H1500 V2600 H${aLipX + rx} V${aLipY} A${rx} ${COFFEE.ry * aSize} 0 0 1 ${aLipX - rx} ${aLipY} V2600 H-400 Z")`;
      reports.forEach((n, i) => {
        const p = clamp((b - 18 - i * 0.4) / 0.8);
        const from = [160, 800, 300, 660][i];
        put(n, {
          x: lerp(from, aLipX, E.out(p)),
          y:
            p < 0.4
              ? lerp(1010, 1030, p / 0.4) - Math.sin((p / 0.4) * Math.PI * 0.5) * 60
              : lerp(970, aLipY + 130, E.in2((p - 0.4) / 0.6)),
          r: (i % 2 ? 24 : -24) * (1 - p),
          s: 0.3 + 0.7 * E.out(clamp(p * 3)),
          o: p > 0 && p < 1 ? 1 : 0
        });
      });
      const said = spring(b, 20.15, 1.2, 5);
      put(answer, {
        y: (1 - said) * 260 + drop * 1500,
        sx: 0.4 + 0.6 * said,
        sy: 0.4 + 0.6 * said,
        o: b > 20.15 && drop < 1 ? 1 : 0
      });
      offset(answer, P(b, 20.5, 0.5, E.expo));

      // ---- everyone
      g3.lift(b < 27.8 ? P(b, 21.9, 0.8, E.inOut) : 0);
      show(g3.node, b > 21.9 && b < 27.8);
      all(b, 22.3, 26.3);
      wall.forEach((n, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const at = 22.6 + (col + row) * 0.13;
        const leave = P(b, 26.2 + (col + row) * 0.03, 0.45, E.in);
        const wave = Math.max(0, Math.sin((b - (col + row) * 0.25) * Math.PI));
        put(n, {
          y: -wave * 26 * (b > 24 ? 1 : 0) + leave * 1500,
          sx: spring(b, at, 1.4, 5) * (1 - wave * 0.03),
          sy: spring(b, at, 1.4, 5) * (1 + wave * 0.05),
          r: Math.sin((b + col) * Math.PI * 0.5) * 3,
          o: b > at && leave < 1 ? 1 : 0
        });
      });

      g4.open(540, 1300, b < 30 ? P(b, 26.6, 0.9, E.inOut) : 0);
      const leave = P(b, 30.0, 0.6, E.in);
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
