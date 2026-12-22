// Slides are due and look like nothing: pick a template, or bring your own colours and type.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import {
  C,
  E,
  P,
  el,
  ground,
  LOOP,
  headline,
  knock,
  offset,
  put,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { ask, askCues, opening } from "../kit/props.js";

const WISH = "Make this look good.";
const ASK = { at: 3.6, type: 4.4, rate: 12, send: 6.6, out: 8 };
const TEMPLATES = [
  ["sakura", "Slides", -2],
  ["site", "Website", 1.6],
  ["resume", "Résumé", -1.2],
  ["zine", "Magazine", 2.2],
  ["app", "App screens", -1.8],
  ["invoice", "Invoice", 1],
  ["wedding", "Photo story", -2.4],
  ["editorial", "Pitch deck", 0]
];
const FLICK = TEMPLATES.map((_, i) => 10 + i);
const TOKENS = [20.4, 21, 21.6, 22.2]; // ground, picture, words, letters: each one lands in the slide
const FILES = [
  [23.5, "PowerPoint", 96],
  [24, "PDF", 462],
  [24.5, "Picture", 632]
];

/** The slide everybody has made, and what the four brand pieces turn it into. */
export function slide(parent, top) {
  const node = el(parent, "card", { left: 60, top, width: 828, height: 466, overflow: "hidden" });
  node.innerHTML = `
    <div class="fill" data-part="ground" style="background:#17594f;transform-origin:12% 100%"></div>
    <svg class="abs" data-part="picture" width="400" height="466" viewBox="0 0 400 466" style="right:0;top:0;overflow:visible"><circle cx="230" cy="190" r="118" fill="#f4b942"/><path d="M-40 330 q55 -46 110 0 t110 0 t110 0 t110 0 t110 0 V480 H-40 Z" fill="#f3ead7"/><path d="M-60 392 q55 -46 110 0 t110 0 t110 0 t110 0 t110 0 V480 H-60 Z" fill="#e36b4f"/></svg>
    <div class="abs" data-part="plain" style="left:48px;top:44px;font:400 54px/1.1 'Times New Roman',serif;color:#000">Our trip to the coast<div style="font-size:35px;line-height:1.6;margin-top:26px">• Day 1: harbour and old town<br>• Day 2: boat to the island<br>• Day 3: beach and home<br>• Bring a jacket!!</div></div>
    <div class="abs" data-part="words" style="left:48px;top:52px;font:600 74px/1 var(--sans);letter-spacing:-0.035em;color:#f3ead7">Three days<br>by the sea<div style="font:500 32px/1.45 var(--sans);letter-spacing:-0.01em;margin-top:34px">Harbour and old town<br>Boat to the island<br>Beach and home</div></div>
    <div class="abs" data-part="letters" style="left:48px;top:52px;font:italic 400 86px/0.95 var(--serif);letter-spacing:-0.02em;color:#f3ead7">Three days<br>by the sea</div>`;
  return Object.assign(node, {
    piece: (name) => node.querySelector(`[data-part="${name}"]`)
  });
}

export default {
  id: "design",
  cues: [
    ...askCues(ASK, WISH),
    { b: 8.2, kind: "whoosh" },
    ...FLICK.flatMap((b, n) => [
      { b: b - 0.25, kind: "paper" },
      { b, kind: "pop", n }
    ]),
    { b: 18, kind: "whoosh" },
    ...TOKENS.map((b, n) => ({ b: b - 1, kind: "pop", n })),
    ...TOKENS.map((b) => ({ b: b + 0.4, kind: "print" })),
    ...FILES.map(([b]) => ({ b, kind: "stamp" }))
  ],
  build(stage) {
    const first = opening(stage, "paper", [470, 1500]);
    const due = headline(first.layer, ["Slides are due", "*tomorrow.*"], {
      size: 138,
      y: 296,
      stroke: C.apricot
    });
    const plain = el(first.layer, "abs", { left: 0, top: 0 });
    const plainSlide = slide(plain, 628);
    for (const part of ["ground", "picture", "words", "letters"])
      show(plainSlide.piece(part), false);
    const wish = ask(first.layer, WISH, { y: 1072, h: 160, size: 54 });
    const drawFirst = cup(first.layer);

    const g1 = ground(stage, "apricot");
    const pick = headline(stage, ["Pick one of over", "a hundred *templates.*"], {
      size: 96,
      y: 300
    });
    const pages = TEMPLATES.map(([name]) => {
      const page = el(stage, "frame", { left: 60, top: 560, width: 828, height: 466 });
      page.style.setProperty("--print", C.ink);
      el(page, "shot", {
        background: `url(captures/tpl-${name}.png) 0 0 / 100% 100%`
      });
      return page;
    });
    const names = TEMPLATES.map(([, name]) => {
      const holder = el(stage, "abs", { left: 60, top: 1088, transformOrigin: "160px 60px" });
      const chip = el(holder, "chip", { padding: "0 40px", height: 112, fontSize: 52 }, name);
      chip.style.setProperty("--print", C.white);
      chip.dataset.safe = `template ${name}`;
      return holder;
    });
    const drawSecond = cup(stage);

    const g2 = ground(stage, "ink");
    const own = headline(stage, ["Or bring your", "*own* look."], {
      size: 138,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const moved = el(stage, "abs", { left: 0, top: 0 });
    const branded = slide(moved, 610);
    branded.style.setProperty("--print", C.apricot);
    branded.dataset.safe = "own slide";
    const tokens = ["#17594f", "#f4b942", "#e36b4f", "Aa"].map((token, i) => {
      const letters = token === "Aa";
      const node = el(
        stage,
        "card mid",
        {
          left: 104 + i * 190,
          top: 1500,
          width: 168,
          height: 168,
          borderRadius: "30px",
          background: letters ? C.cream : token,
          font: "italic 400 96px/1 var(--serif)"
        },
        letters ? token : ""
      );
      node.style.setProperty("--print", C.apricot);
      return node;
    });
    const files = FILES.map(([, name, left]) => {
      const holder = el(stage, "abs", { left, top: 1130 });
      const chip = el(holder, "chip", { padding: "0 32px" }, name);
      chip.style.setProperty("--print", C.apricot);
      chip.dataset.safe = name;
      return holder;
    });

    const drawThird = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- the plain slide, and the ask
      first.draw(b, 9.4);
      due(w, -1.2, 7.9);
      const inn = P(w, -1.1, 1, E.expo);
      const gulp = P(w, 7.7, 0.7, E.in2);
      put(plain, {
        x: gulp * 60,
        y: (1 - inn) * 1500 + gulp * 700 - Math.sin(gulp * Math.PI) * 200,
        r: 1.4 + knock(b, 6.7, 1.3, 2.5) * 2 + gulp * 20,
        s: 1 - gulp * 0.6,
        o: gulp < 0.999 ? 1 : 0
      });
      plain.style.transformOrigin = "474px 860px";
      wish(b, ASK);
      const rise = P(w, -0.9, 0.9, E.expo);
      drawFirst({
        x: 470,
        y: 1780 + (1 - rise) * 700,
        size: 8.6,
        squash: knock(b, 6.7, 1.4, 3.4) * 0.16 + knock(b, 8.35, 1.4, 3.4) * 0.3,
        lean: Math.sin(w * 0.78) * 2,
        look: [0.4, -3],
        blink: Math.max(0.42 * (1 - P(b, 6.4, 0.3)), blinks(b, [2, 6.6])),
        steam: 0.6 * (1 - P(b, 3.4, 0.4)) + (b > LOOP ? 0.6 : 0),
        heart: 0,
        time: b
      });

      // ---- the templates: one lands on every beat
      g1.open(470, 1500, b < 19.2 ? P(b, 8.4, 0.9, E.inOut) : 0);
      const second = b > 8.6 && b < 19.2;
      pick(b, 8.9, 17.9);
      pages.forEach((page, i) => {
        const at = FLICK[i];
        const slideIn = P(b, at - 0.4, 0.55, E.out);
        const drop = P(b, 17.95, 0.55, E.in);
        const covered = i < pages.length - 1 && b > FLICK[Math.min(i + 2, pages.length - 1)] + 0.3;
        put(page, {
          x: (1 - slideIn) * 1150,
          y: Math.sin(slideIn * Math.PI) * -70 + drop * 1500,
          r: TEMPLATES[i][2] + (1 - slideIn) * 16 + knock(b, at + 0.1, 1.4, 4) * 1.2,
          o: second && slideIn > 0 && drop < 1 && !covered ? 1 : 0
        });
        const next = FLICK[i + 1] ?? 17.95;
        put(names[i], {
          s: 0.55 + 0.45 * spring(b, at, 1.4, 5.5),
          r: -2,
          o: b >= at && b < next ? 1 : 0
        });
      });
      const beat = FLICK.reduce((sum, at) => sum + knock(b, at, 1.6, 5), 0);
      drawSecond({
        x: 640,
        y: 1640 + P(b, 17.95, 0.55, E.in) * 900 - Math.abs(beat) * 30,
        size: 5.4 * P(b, 8.9, 0.7, E.back),
        squash: beat * 0.16,
        look: [1.6, -3],
        blink: blinks(b, [9.6, 12.5, 15.5]),
        time: b,
        heart: spring(b, 13.2),
        print: C.white,
        o: second ? 1 : 0
      });

      // ---- the own look: four pieces fly into the slide, each one prints its part
      g2.lift(b < 27.6 ? P(b, 18, 0.8, E.inOut) : 0);
      show(g2.node, b > 18 && b < 27.6);
      own(b, 18.5, 26.1);
      const drop = P(b, 26.2, 0.6, E.in);
      const third = b > 18.3 && drop < 1;
      const hit = TOKENS.reduce((sum, at) => sum + knock(b, at + 0.4, 1.6, 4.5), 0);
      put(moved, {
        y: (1 - P(b, 18.7, 0.9, E.expo)) * 1400 + drop * 1500 + hit * 14,
        r: hit * 0.7,
        o: third ? 1 : 0
      });
      offset(branded, P(b, 19.2, 0.6, E.expo));
      const landed = TOKENS.map((at) => P(b, at + 0.4, 0.45, E.expo));
      branded.piece("ground").style.clipPath = `circle(${landed[0] * 1000}px at 20% 100%)`;
      branded.piece("picture").style.transform = `translateX(${(1 - landed[1]) * 460}px)`;
      show(branded.piece("plain"), landed[2] <= 0);
      if (landed[2] <= 0) branded.piece("plain").style.color = landed[0] > 0.3 ? "#f3ead7" : "#000";
      show(branded.piece("words"), landed[2] > 0);
      branded.piece("words").style.clipPath = `inset(-20px ${(1 - landed[2]) * 104}% -20px -10px)`;
      const setTitle = landed[3] > 0;
      show(branded.piece("letters"), setTitle);
      branded.piece("letters").style.clipPath =
        `inset(-20px ${(1 - landed[3]) * 104}% -30px -10px)`;
      const words = branded.piece("words");
      words.style.color = setTitle ? "transparent" : "#f3ead7";
      words.lastElementChild.style.color = "#f3ead7";
      tokens.forEach((node, i) => {
        const fly = P(b, TOKENS[i], 0.45, E.in2);
        const x = (474 - (188 + i * 190)) * fly;
        put(node, {
          x,
          y: -390 - 480 * fly - Math.sin(fly * Math.PI) * 60,
          r: (i % 2 ? 3 : -3) + fly * 40,
          s: spring(b, TOKENS[i] - 1, 1.3, 5) * (1 - fly * 0.6),
          o: third && b > TOKENS[i] - 1 && fly < 1 ? 1 : 0
        });
      });
      files.forEach((node, i) => {
        const at = FILES[i][0];
        put(node, {
          y: drop * 1500,
          r: [-3, 2, -1.5][i],
          s: 1.7 - 0.7 * P(b, at - 0.2, 0.25, E.in),
          o: b > at - 0.15 && drop < 1 ? 1 : 0
        });
      });
      drawThird({
        x: 640,
        y: 1700 + (1 - P(b, 19, 0.8, E.expo)) * 900 + drop * 900,
        size: 5.4,
        squash: hit * 0.2,
        look: [-1.4, -3],
        blink: blinks(b, [20.2, 22.7, 25]),
        time: b,
        heart: spring(b, 24.6),
        o: third ? 1 : 0
      });
      end(b);
    };
  }
};
