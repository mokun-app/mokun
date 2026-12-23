// Somebody who cannot code describes a quiz for the class, plays it and has it changed.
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
  seeded,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { ask, askCues, confetti, opening, pointer } from "../kit/props.js";

const RAIN = ["{", "}", "</>", ";", "( )", "=>", "&&", "[ ]", "/*", "!=", "::", "#"];
const WISH = "A planet quiz for my class,\nwith big buttons.";
const ASK = { at: 8.8, type: 9.2, rate: 22, send: 11.6, out: 12.1 };
// The window, the question and the four answers land one after the other.
const PARTS = [12.4, 13, 13.5, 14, 14.5, 15];
const PLANETS = ["Mars", "Venus", "Saturn", "Earth"];
const PICK = 16.4;
const CHANGES = [
  ["Add a timer.", { at: 18.7, type: 19, rate: 15, send: 20.3, out: 21.4 }, 20.9],
  ["Make it dark.", { at: 21.7, type: 22, rate: 15, send: 23.3, out: 26.2 }, 23.9]
];

/** The quiz as the class sees it. */
export function quiz(parent) {
  const window_ = el(parent, "card", {
    left: 0,
    top: 0,
    width: 828,
    height: 520,
    overflow: "hidden"
  });
  window_.innerHTML = `<div class="fill" data-night style="background:#232a4d;clip-path:circle(0 at 50% 100%)"></div>
    <div class="abs" style="left:0;right:0;top:0;height:62px;border-bottom:5px solid ${C.ink};background:${C.cream}"><i class="abs" style="left:26px;top:19px;width:22px;height:22px;border-radius:50%;border:4px solid ${C.ink};background:${C.coral}"></i><i class="abs" style="left:62px;top:19px;width:22px;height:22px;border-radius:50%;border:4px solid ${C.ink};background:${C.apricot}"></i></div>`;
  const question = el(
    window_,
    "abs",
    {
      left: 44,
      top: 84,
      width: 560,
      font: "700 58px/1.1 var(--sans)",
      letterSpacing: "-0.035em"
    },
    "Which planet has the big rings?"
  );
  const answers = PLANETS.map((name, i) =>
    el(
      window_,
      "card mid",
      {
        left: 44 + (i % 2) * 376,
        top: 230 + Math.floor(i / 2) * 140,
        width: 352,
        height: 118,
        borderRadius: "26px",
        background: ["#ffc9b8", "#ffe39a", "#bfe3d0", "#bcd9f5"][i],
        font: "700 56px/1 var(--sans)",
        letterSpacing: "-0.03em"
      },
      name
    )
  );
  const timer = el(window_, "abs", { left: 716, top: 144, width: 0, height: 0 });
  const face = el(timer, "mid", {
    position: "absolute",
    left: -62,
    top: -62,
    width: 124,
    height: 124,
    borderRadius: "50%",
    background: C.apricot,
    border: `6px solid ${C.ink}`,
    font: "700 54px/1 var(--mono)"
  });
  return {
    window: window_,
    night: window_.querySelector("[data-night]"),
    question,
    answers,
    timer,
    face
  };
}

export default {
  id: "build",
  cues: [
    ...[0, 1, 2, 3, 4, 5, 6].map((b) => ({ b, kind: "tap" })),
    { b: 35, kind: "tap" },
    { b: 7.4, kind: "whoosh" },
    ...askCues(ASK, WISH),
    { b: PARTS[0], kind: "print" },
    ...PARTS.slice(1).map((b, n) => ({ b, kind: "pop", n })),
    { b: PICK, kind: "tap" },
    { b: PICK + 0.1, kind: "ding" },
    { b: 18.2, kind: "whoosh" },
    ...CHANGES.flatMap(([text, times]) => askCues(times, text)),
    { b: CHANGES[0][2], kind: "pop", n: 4 },
    { b: CHANGES[1][2], kind: "dive" },
    ...[21.9, 22.9, 23.9, 24.9].map((b) => ({ b, kind: "clock" }))
  ],
  build(stage) {
    const first = opening(stage, "ink", [500, 1500]);
    const cannot = headline(first.layer, ["“I can’t", "*code.*”"], {
      size: 190,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const rnd = seeded(21);
    const drops = Array.from({ length: 26 }, (_, i) => {
      const node = el(
        first.layer,
        "abs",
        {
          left: 0,
          top: 0,
          font: `600 ${70 + rnd() * 80}px/1 var(--mono)`,
          color: [C.apricot, C.cream, C.coral][i % 3],
          whiteSpace: "nowrap"
        },
        RAIN[i % RAIN.length].replaceAll("<", "&lt;")
      );
      return { node, x: 20 + rnd() * 940, y: rnd(), turn: (rnd() - 0.5) * 50 };
    });
    const drawFirst = cup(first.layer);

    const g1 = ground(stage, "apricot");
    const describe = headline(stage, ["Then just", "*describe* it."], { size: 128, y: 296 });
    const change = headline(stage, ["Ask, and it", "*changes.*"], { size: 128, y: 296 });
    const wish = ask(stage, WISH, { y: 640, h: 220, size: 52, print: C.ink });
    const holder = el(stage, "abs", { left: 60, top: 588, transformOrigin: "414px 260px" });
    const app = quiz(holder);
    app.window.style.setProperty("--print", C.ink);
    app.window.dataset.safe = "quiz";
    const cheer = confetti(stage, 30, 4);
    const arrow = pointer(stage);
    const changes = CHANGES.map(([text]) =>
      ask(stage, text, { y: 1126, h: 120, size: 52, print: C.white })
    );
    const drawSecond = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- it rains brackets on the cup
      first.draw(b, 8.9);
      cannot(w, -1.2, 7);
      const beatStep = Math.floor(w) + E.out(Math.min(1, (w - Math.floor(w)) * 1.6));
      drops.forEach(({ node, x, y, turn }, i) => {
        // They fall one step on every beat and come in again at the top.
        const way = (((y + beatStep * 0.17) % 1) + 1) % 1;
        const top = 700 + way * 1300;
        put(node, {
          x,
          y: top,
          r: turn + beatStep * (i % 2 ? 9 : -9),
          s: Math.min(1, way * 9),
          o: way > 0.01 && w < 8 ? 1 : 0
        });
      });
      drawFirst({
        x: 500,
        y: 1760 + (1 - P(w, -1.4, 0.9, E.expo)) * 900,
        size: 7.4,
        squash: 0.06 + knock(w, Math.floor(w), 1.5, 4) * 0.12,
        look: [Math.sin(w * 1.57) * 2, -3],
        blink: blinks(b, [0.6, 2.6, 4.6, 6.6]),
        steam: 0,
        heart: 0,
        time: b
      });

      // ---- described, built, played
      g1.open(500, 1500, b < 27.6 ? P(b, 7.5, 0.9, E.inOut) : 0);
      const on = b > 7.8 && b < 27.4;
      describe(b, 8.1, 18);
      change(b, 18.5, 26.1);
      wish(b, ASK);
      const drop = P(b, 26.2, 0.6, E.in);
      const up = P(b, PARTS[0] - 0.3, 0.8, E.expo);
      const right = P(b, PICK, 0.01);
      const jolt =
        knock(b, PICK, 1.4, 3.4) + CHANGES.reduce((s, [, , at]) => s + knock(b, at, 1.4, 3.6), 0);
      put(holder, {
        y: (1 - up) * 1400 + drop * 1500 + jolt * 8,
        r: jolt * 0.8,
        o: on && b > PARTS[0] - 0.3 && drop < 1 ? 1 : 0
      });
      offset(app.window, P(b, PARTS[0] + 0.3, 0.5, E.expo));
      put(app.question, {
        s: 0.6 + 0.4 * spring(b, PARTS[1], 1.3, 5.5),
        o: b > PARTS[1] ? 1 : 0
      });
      app.answers.forEach((node, i) => {
        const hit = i === 2 ? knock(b, PICK, 1.5, 3.6) : 0;
        put(node, {
          s: spring(b, PARTS[2 + i], 1.4, 5.5) * (1 + hit * 0.12),
          r: hit * 3,
          o: b > PARTS[2 + i] ? 1 : 0
        });
        offset(node, i === 2 && right ? 0.15 : 0.6);
        if (i === 2) {
          node.style.background = right ? C.apricot : "#bfe3d0";
          node.textContent = right ? "Saturn ✓" : "Saturn";
        }
      });
      const [, , timerAt] = CHANGES[0];
      const [, , darkAt] = CHANGES[1];
      put(app.timer, {
        s: spring(b, timerAt, 1.3, 5) * (1 + knock(b, Math.floor(b + 0.1) - 0.1, 1.6, 6) * 0.08),
        o: b > timerAt ? 1 : 0
      });
      app.face.textContent = String(Math.max(0, 20 - Math.floor(Math.max(0, b - timerAt))));
      app.night.style.clipPath = `circle(${P(b, darkAt, 0.9, E.inOut) * 1100}px at 50% 100%)`;
      app.question.style.color = b > darkAt + 0.5 ? C.cream : C.ink;
      cheer(b, PICK, 420, 980);
      const near = P(b, PICK - 0.9, 0.8, E.inOut);
      const away = P(b, 17.5, 0.8, E.inOut);
      put(arrow, {
        x: 330 + (1 - near) * 520 + away * 640,
        y: 1026 + (1 - near) * 560 + away * 500,
        s: 1.35 - knock(b, PICK - 0.06, 1.8, 6) * 0.35,
        o: on && b > PICK - 1 && away < 1 ? 1 : 0
      });
      changes.forEach((draw, i) => draw(b, CHANGES[i][1]));
      const low = P(b, 18.2, 0.7, E.inOut);
      drawSecond({
        x: 480 + low * 180,
        y: 1620 + low * 130 + (1 - P(b, 8.4, 0.8, E.expo)) * 900 + drop * 900,
        size: 6.4 - low * 0.8,
        squash:
          PARTS.reduce((s, at) => s + knock(b, at, 1.6, 5), 0) * 0.14 +
          knock(b, ASK.send, 1.5, 4) * 0.16 +
          jolt * 0.14,
        look: [-0.6, -3],
        blink: blinks(b, [9.5, 12, 14.7, 16.45, 20, 23]),
        time: b,
        heart: spring(b, 16.9),
        steam: 0.8 * (1 - P(b, PARTS[0] - 0.4, 0.3)),
        print: C.white,
        o: on ? 1 : 0
      });
      end(b);
    };
  }
};
