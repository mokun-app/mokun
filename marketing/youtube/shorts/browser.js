// Library books are due: Mokun renews them in the reader's own browser, in the tab they shared.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import { C, E, P, el, ground, headline, key, knock, put, spring, wrap } from "../kit/kit.js";
import { BOOKS, connectPage, libraryWindow, openBook, spine } from "../kit/library.js";
import { ask, askCues, opening, pointer } from "../kit/props.js";

const WISH = "Renew my books in Chrome.";
const ASK = { at: 7.6, type: 8, rate: 20, send: 9.4, out: 13.4 };
const PAGE = 9.8;
const TICK = 11.2;
const ALLOW = 12.4;
const RENEW_AT = [15.8, 16.7, 17.5, 18.2, 18.8];
const DONE = 21.9;

/** The cup carries all five of them. */
function due(stage) {
  const first = opening(stage, "apricot", [540, 1400]);
  const title = headline(first.layer, ["Five books,", "*due tomorrow.*"], { size: 134, y: 296 });
  const pile = BOOKS.map((_, i) => spine(first.layer, i, C.white)).reverse();
  const drawCup = cup(first.layer);
  return (b) => {
    const w = wrap(b);
    first.draw(b, 8.3);
    title(w, -1.3, 6.6);
    const drop = P(w, 6.7, 0.6, E.in) * 1500;
    const inn = P(w, -1.6, 0.8, E.expo);
    const sway = Math.sin(w * 1.7);
    const land = pile.reduce((s, _, i) => s + knock(w, -1 + i * 0.12, 1.4, 5), 0);
    drawCup({
      x: 470 + sway * 10,
      y: 1770 + (1 - inn) * 900 + drop,
      size: 6,
      squash: 0.05 + land * 0.05,
      lean: sway * 2.4,
      look: [sway * 1.6, -2.6],
      blink: blinks(w, [1.1, 3, 3.3, 5.6]),
      steam: 0,
      time: w,
      heart: 0,
      print: C.white,
      o: inn > 0 && w < 8 ? 1 : 0
    });
    pile.forEach((book, i) => {
      const p = P(w, -1.5 + i * 0.12, 0.7, E.out);
      put(book, {
        x: 462 + sway * (16 + i * 9),
        y: 1470 - i * 122 - (1 - p) * 1700 + drop,
        r: sway * (0.6 + i * 0.35),
        o: p > 0 ? 1 : 0
      });
    });
  };
}

/** One tab is shared, by hand. */
function shared(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["Pick the tab,", "*press Allow.*"], {
    size: 136,
    y: 290,
    stroke: C.apricot
  });
  const drawAsk = ask(stage, WISH, { y: 594, h: 140, size: 46 });
  const page = connectPage(stage, C.ink);
  page.dataset.safe = "extension page";
  const drawCup = cup(stage);
  const hand = pointer(stage);
  return (b) => {
    paper.open(540, 1400, b < 14.8 ? P(b, 7.2, 0.9, E.inOut) : 0);
    title(b, 7.7, 13.2);
    drawAsk(b, ASK);
    const drop = P(b, 13.4, 0.6, E.in) * 1500;
    const on = b > 7.6 && b < 14;
    const up = P(b, PAGE, 0.8, E.expo);
    put(page, { x: 60, y: 774 + (1 - up) * 1300 + drop, o: on && up > 0 ? 1 : 0 });
    page.tick(b > TICK);
    page.press(Math.max(0, knock(b, ALLOW - 0.1, 1.4, 5)));
    put(hand, {
      x: key(b, [
        [10.2, 900],
        [TICK - 0.1, 130],
        [TICK + 0.4, 130],
        [ALLOW - 0.1, 740]
      ]),
      y:
        key(b, [
          [10.2, 1500],
          [TICK - 0.1, 926],
          [TICK + 0.4, 926],
          [ALLOW - 0.1, 1170]
        ]) + drop,
      s: 1 - 0.2 * Math.max(0, knock(b, TICK, 1.5, 6) + knock(b, ALLOW, 1.5, 6)),
      o: b > 10.2 && on ? 1 : 0
    });
    drawCup({
      x: 420,
      y: 1740 + (1 - P(b, 8.2, 0.8, E.expo)) * 900 + drop,
      size: 5.2,
      squash: knock(b, ALLOW, 1.5, 4) * 0.2,
      look: [
        key(b, [
          [10.4, 2],
          [11.1, -2],
          [11.7, -2],
          [12.3, 2.4]
        ]),
        -3.2
      ],
      blink: blinks(b, [9, 11.6]),
      time: b,
      heart: spring(b, ALLOW + 0.2),
      o: on ? 1 : 0
    });
  };
}

/** It works in that tab, on the account that is already open there. */
function renews(stage) {
  const night = ground(stage, "ink");
  const title = headline(stage, ["It clicks,", "*signed in as you.*"], {
    size: 120,
    y: 296,
    color: C.cream,
    stroke: C.apricot
  });
  const page = libraryWindow(stage, C.apricot);
  page.dataset.safe = "library";
  const drawCup = cup(stage);
  const hand = pointer(stage);
  return (b) => {
    night.lift(b < 21.8 ? P(b, 13.6, 0.8, E.inOut) : 0);
    title(b, 14.1, 20.2);
    const drop = P(b, 20.3, 0.6, E.in) * 1500;
    const on = b > 14 && b < 20.9;
    const up = P(b, 14.3, 0.9, E.expo);
    put(page, { x: 60, y: 594 + (1 - up) * 1400 + drop, o: on ? 1 : 0 });
    BOOKS.forEach((_, i) => page.row(i, P(b, RENEW_AT[i], 0.35, E.out)));
    const stops = RENEW_AT.flatMap((at, i) => [
      [at - 0.08, 594 + 108 + i * 104 + 56],
      [at + 0.2, 594 + 108 + i * 104 + 56]
    ]);
    put(hand, {
      x: key(b, [
        [14.8, 1000],
        [RENEW_AT[0] - 0.1, 756]
      ]),
      y: key(b, [[14.8, 1500], ...stops, [19.8, 1400]]) + drop,
      s:
        1 -
        0.2 *
          Math.max(
            0,
            RENEW_AT.reduce((s, at) => s + knock(b, at, 1.5, 7), 0)
          ),
      o: on && b > 14.8 ? 1 : 0
    });
    drawCup({
      x: 420,
      y: 1720 + (1 - P(b, 14.5, 0.8, E.expo)) * 900 + drop,
      size: 5.2,
      squash: RENEW_AT.reduce((s, at) => s + knock(b, at, 1.7, 6), 0) * 0.12,
      look: [2, -3.2],
      blink: blinks(b, [15.2, 17.1, 19.4]),
      time: b,
      heart: 0,
      o: on ? 1 : 0
    });
  };
}

/** Meanwhile. */
function reads(stage) {
  const paper = ground(stage, "paper");
  const title = headline(stage, ["You just", "*keep reading.*"], {
    size: 138,
    y: 290,
    stroke: C.apricot
  });
  const reply = el(
    stage,
    "card",
    {
      left: 60,
      top: 630,
      width: 828,
      height: 250,
      padding: "38px 44px",
      font: "400 68px/1.2 var(--serif)",
      letterSpacing: "-0.02em"
    },
    "All five are renewed until 15 January."
  );
  reply.dataset.safe = "answer";
  const pile = [2, 1, 0].map((i) => spine(stage, i, C.ink));
  const drawCup = cup(stage);
  const book = openBook(stage, C.ink);
  return (b) => {
    paper.lift(b < 27.6 ? P(b, 20.5, 0.8, E.inOut) : 0);
    title(b, 21, 26.2);
    const drop = P(b, 26.4, 0.6, E.in) * 1500;
    const on = b > 20.9 && b < 27;
    const rise = (1 - P(b, 21.1, 0.9, E.expo)) * 1200;
    put(reply, {
      y: (1 - P(b, DONE, 0.7, E.expo)) * 140 + drop,
      o: on && b > DONE ? Math.min(1, (b - DONE) * 5) : 0
    });
    pile.forEach((node, i) =>
      put(node, { x: 470, y: 1760 - i * 122 + rise + drop, r: (i - 1) * 0.6, o: on ? 1 : 0 })
    );
    const line = ((b * 0.55) % 1) * 2 - 1;
    drawCup({
      x: 460,
      y: 1394 + rise + drop,
      size: 5.8,
      lean: Math.sin(b * 0.8) * 2,
      look: [line * 2.2, 0.6],
      blink: blinks(b, [22.8, 24.9]),
      time: b,
      heart: spring(b, 23.6),
      o: on ? 1 : 0
    });
    put(book, { x: 452, y: 1450 + rise + drop + Math.sin(b * 0.8) * 5, s: 0.62, o: on ? 1 : 0 });
  };
}

export default {
  id: "browser",
  cues: [
    { b: 3, kind: "dull" },
    { b: 6.8, kind: "whoosh" },
    ...askCues(ASK, WISH),
    { b: PAGE, kind: "paper" },
    { b: TICK, kind: "tap" },
    { b: ALLOW, kind: "tap" },
    { b: ALLOW + 0.2, kind: "plug" },
    { b: 13.5, kind: "whoosh" },
    ...RENEW_AT.flatMap((b, n) => [
      { b, kind: "tap" },
      { b: b + 0.15, kind: "tick", n }
    ]),
    { b: 20.4, kind: "whoosh" },
    { b: DONE, kind: "ding" },
    { b: 24.4, kind: "paper" }
  ],
  build(stage) {
    const scenes = [due(stage), shared(stage), renews(stage), reads(stage)];
    const end = endCard(stage, { exit: "hold" });
    return (b) => {
      for (const draw of scenes) draw(b);
      end(b);
    };
  }
};
