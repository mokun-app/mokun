// A head full of ideas for the street party becomes one board, and the board stays yours to move.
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
  screen,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { ask, askCues, opening, pointer } from "../kit/props.js";

const WISH = "Plan our street party\non a board.";
const ASK = { at: 8.6, type: 9, rate: 24, send: 10.7, out: 11.2 };
// The beat a note comes out of the cup, what it says, where it sticks, its turn, its paper.
const NOTES = [
  [-1.0, "Band?", 150, 700, -8, "#fff"],
  [-0.6, "Grills", 470, 660, 5, "#fef3bd"],
  [-0.2, "Rain??", 770, 730, -4, "#d0ebff"],
  [1, "Cake", 960, 1010, 8, "#fcc2d7"],
  [2, "Who has a tent?", 130, 1000, 6, "#d3f9d8"],
  [3, "Road?", 890, 1330, -7, "#fef3bd"],
  [4, "Flyers", 120, 1310, -5, "#ffd8a8"],
  [4.5, "Chairs", 610, 890, 7, "#fff"],
  [5, "Quiz", 330, 860, -9, "#e5dbff"],
  [5.5, "Money", 960, 1640, 6, "#d3f9d8"],
  [6, "Ask No. 7", 130, 1640, 8, "#d0ebff"],
  [6.5, "Music", 480, 1130, -4, "#fcc2d7"]
];
const CUP = { x: 500, y: 1730 };
const STEPS = 12;
const DRAG = [21, 22.8]; // the card is taken, the card is let go

export default {
  id: "whiteboard",
  cues: [
    ...NOTES.filter(([b]) => b >= 0).map(([b], n) => ({ b, kind: "pop", n })),
    { b: 35, kind: "pop", n: 0 },
    { b: 35.4, kind: "pop", n: 1 },
    { b: 35.8, kind: "pop", n: 2 },
    { b: 7.6, kind: "whoosh" },
    ...askCues(ASK, WISH),
    { b: 11.5, kind: "print" },
    { b: 12.8, kind: "whoosh" },
    { b: 14.5, kind: "whoosh" },
    { b: 16.1, kind: "whoosh" },
    { b: 18.7, kind: "whoosh" },
    { b: DRAG[0], kind: "tap" },
    { b: DRAG[0] + 0.3, kind: "scan" },
    { b: DRAG[1], kind: "print" },
    { b: 23.4, kind: "ding" }
  ],
  build(stage, marks) {
    const first = opening(stage, "apricot", [500, 1500]);
    const many = headline(first.layer, ["So many *ideas*", "in one head."], { size: 134, y: 296 });
    const notes = NOTES.map(([, text, , , , paper]) => {
      const node = el(first.layer, "abs", { left: 0, top: 0, width: 0, height: 0 });
      const card = el(
        node,
        "card mid",
        {
          left: -112,
          top: -112,
          width: 224,
          height: 224,
          padding: 18,
          borderRadius: "10px",
          background: paper,
          font: "600 44px/1.08 var(--sans)",
          letterSpacing: "-0.02em"
        },
        text
      );
      offset(card, 0.7);
      return node;
    });
    const drawFirst = cup(first.layer);

    const g1 = ground(stage, "paper");
    const one = headline(stage, ["Mokun puts them", "on *one* board."], {
      size: 107,
      y: 296,
      stroke: C.apricot
    });
    const wish = ask(stage, WISH, { y: 720, h: 230, size: 58 });
    const board = marks.board.size;
    const view = screen(stage, "board", {
      x: 60,
      y: 600,
      w: 900,
      h: 1111,
      natural: { w: board[0], h: board[1] },
      keys: [
        [12.8, 505, 2.7, 810],
        [13.7, 505, 1.5, 810],
        [14.5, 505, 1.5, 810],
        [15.4, 1190, 1.9, 1134],
        [16.1, 1190, 1.9, 1134],
        [17, 1000, 1]
      ]
    });
    const drawSecond = cup(stage);

    const g2 = ground(stage, "ink");
    const move = headline(stage, ["Then move things", "*yourself.*"], {
      size: 107,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const lanes = el(stage, "frame", { left: 60, top: 610, width: 860, height: 752 });
    const shots = Array.from({ length: STEPS + 1 }, (_, i) =>
      el(lanes, "shot", { background: `url(captures/drag-${i}.png) 0 0 / 100% 100%` })
    );
    const arrow = pointer(stage);
    const drawThird = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- the cup is full of notes
      first.draw(b, 9);
      many(w, -1.2, 7.2);
      const back = P(w, 7.1, 0.8, E.in2);
      const pops = NOTES.reduce((sum, [at]) => sum + knock(w, at, 1.7, 5), 0);
      notes.forEach((node, i) => {
        const [at, , x, y, turn] = NOTES[i];
        const fly = P(w, at, 0.55, E.out);
        const settle = knock(w, at + 0.55, 1.4, 4);
        const from = { x: CUP.x, y: CUP.y - 470 };
        const toX = x + (from.x - x) * back;
        const toY = y + (from.y - y) * back;
        put(node, {
          x: from.x + (toX - from.x) * fly,
          y: from.y + (toY - from.y) * fly - Math.sin(fly * Math.PI) * 130,
          r: turn * fly + (1 - fly) * 60 + settle * 9 + back * 80,
          s: (0.3 + 0.7 * fly) * (1 - back * 0.75),
          o: w > at && back < 1 ? 1 : 0
        });
      });
      drawFirst({
        ...CUP,
        size: 8.2,
        squash: pops * 0.2 + back * 0.16 - knock(b, 7.9, 1.4, 3) * 0.2,
        lean: Math.sin(w * 1.57) * 3,
        look: [Math.sin(w * 1.57) * 1.6, -2],
        blink: blinks(b, [1, 3, 5, 6.5]),
        steam: 0,
        heart: 0,
        time: b,
        print: C.white,
        o: w > -1.6 ? 1 : 0
      });

      // ---- one sentence, then the whole board
      g1.open(CUP.x, 1300, b < 19.8 ? P(b, 7.9, 0.9, E.inOut) : 0);
      one(b, 8.4, 18.4);
      wish(b, ASK);
      const fall = P(b, 18.5, 0.6, E.in);
      const up = P(b, 11.2, 0.9, E.expo);
      put(view.node, {
        y: (1 - up) * 1400 + fall * 1500,
        r: (1 - up) * 4,
        o: b > 11.2 && fall < 1 ? 1 : 0
      });
      offset(view.node, P(b, 11.7, 0.6, E.expo));
      view.draw(b);
      const waits = P(b, 8.4, 0.7, E.back) * (1 - P(b, 11.1, 0.4, E.in));
      drawSecond({
        x: 480,
        y: 1660,
        size: 7.4 * waits,
        squash: knock(b, ASK.send, 1.5, 4) * 0.22,
        look: [0.6, -3],
        blink: blinks(b, [9.1, 10.7]),
        time: b,
        o: b > 8.6 && waits > 0.01 ? 1 : 0
      });

      // ---- the card is dragged by hand
      g2.lift(b < 27.6 ? P(b, 18.7, 0.8, E.inOut) : 0);
      show(g2.node, b > 18.7 && b < 27.6);
      move(b, 19.1, 26.1);
      const drop = P(b, 26.2, 0.6, E.in);
      const y = (1 - P(b, 19.2, 0.9, E.expo)) * 1400 + drop * 1500;
      const third = b > 19 && drop < 1;
      put(lanes, { y, r: knock(b, DRAG[1], 1.3, 3.5) * 0.5, o: third ? 1 : 0 });
      offset(lanes, P(b, 19.7, 0.6, E.expo));
      const p = P(b, DRAG[0], DRAG[1] - DRAG[0], E.inOut);
      const step =
        b < DRAG[0]
          ? 0
          : b >= DRAG[1]
            ? STEPS
            : Math.min(STEPS - 1, 1 + Math.floor(p * (STEPS - 1)));
      shots.forEach((shot, i) => show(shot, i === step));
      // The pointer holds the card where the captured drag held it (capture.mjs, board).
      const zoom = 860 / 640;
      const held = step / STEPS;
      const near = P(b, 20.1, 0.8, E.inOut);
      const away = P(b, 23.4, 0.8, E.inOut);
      put(arrow, {
        x: 64 + (168 + 313 * held) * zoom + (1 - near) * 420 + away * 90,
        y: y + 614 + (350 - 118 * held) * zoom + (1 - near) * 420 + away * 250,
        s: 1.25 - (b > DRAG[0] && b < DRAG[1] ? 0.15 : 0),
        o: third && b > 20 ? 1 : 0
      });
      drawThird({
        x: 660,
        y: 1780 + (1 - P(b, 19.3, 0.8, E.expo)) * 900 + drop * 900,
        size: 4.6,
        squash: knock(b, DRAG[1], 1.5, 3.6) * 0.22,
        look: [
          key(b, [
            [DRAG[0], -2.6],
            [DRAG[1], 1]
          ]),
          -3
        ],
        blink: blinks(b, [20.3, 22.85, 25]),
        time: b,
        heart: spring(b, 23.4),
        o: third ? 1 : 0
      });
      end(b);
    };
  }
};
