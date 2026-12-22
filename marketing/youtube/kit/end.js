// The last bars of every Short, for people who have never heard of Mokun: what it is called,
// what it is, what it does, where it runs and where to get it. The cup lands on the card and
// jumps off again when the loop starts over.
import { blinks, cup } from "./cup.js";
import { C, E, LOOP, P, el, ground, key, knock, offset, put, spring } from "./kit.js";

const ICONS = "/marketing/mokun_website/assets/img/icons.svg#i-";
const TILES = [
  ["chat-circle", "Chat"],
  ["code", "Code"],
  ["palette", "Design"],
  ["lightning", "Automate"]
];
const TILE_AT = [29, 29.5, 30, 30.5];
const CUP_Y = 632;

export const END_CUES = [
  { b: 26.6, kind: "whoosh" },
  { b: 27.6, kind: "thud" },
  ...TILE_AT.map((b, n) => ({ b, kind: "pop", n })),
  { b: 31.5, kind: "print" }
];

/**
 * `from`: where the ground opens. `exit`: what the ground does when the loop starts over:
 * `cut` when the first scene has the same ground, `hold` when that scene prints over it,
 * `shrink` when it lies underneath.
 */
export function endCard(stage, { from = [540, 1300], exit = "cut" } = {}) {
  const base = ground(stage, "apricot");
  const drawCup = cup(stage);
  const word = el(
    stage,
    "end__word",
    {},
    `<img src="/marketing/promo-video/brand/wordmark.svg" style="width:100%;display:block">`
  );
  const what = el(stage, "end__what", {}, "The AI <i>workspace</i> app.");
  const tiles = TILES.map(([icon, name], i) => {
    const tile = el(stage, "card end__tile", { left: 172 + i * 181 });
    tile.innerHTML = `<svg width="60" height="60" viewBox="0 0 256 256" fill="${C.ink}"><use href="${ICONS}${icon}"/></svg><span>${name}</span>`;
    return tile;
  });
  const runs = el(stage, "end__runs", {}, "Free for Mac, Windows and Linux");
  const url = el(stage, "end__url", {}, "mokun.app");
  [word, what, ...tiles, runs, url].forEach((node, i) => (node.dataset.safe = `end card ${i}`));

  return (b) => {
    const open = P(b, 26.6, 0.9, E.inOut);
    const until = exit === "hold" ? LOOP + 0.95 : LOOP;
    if (exit === "shrink") base.open(...from, open * (1 - P(b, LOOP, 0.8, E.inOut)));
    else base.open(...from, b < until ? open : 0);

    const leave = P(b, LOOP, 0.7, E.in);
    const hop = TILE_AT.reduce((sum, at) => sum + knock(b, at, 1.7, 5), 0);
    drawCup({
      x: 520,
      y:
        key(b, [
          [26.8, -80],
          [27.55, CUP_Y, E.in2]
        ]) -
        leave * 1100,
      size: 5.6,
      squash: knock(b, 27.55, 1.35, 3.4) * 0.26 + hop * 0.05 - leave * 0.12,
      look: [
        0,
        key(b, [
          [28.6, 0],
          [29, 2.6],
          [31, 2.6],
          [31.4, 0]
        ])
      ],
      blink: blinks(b, [27.65, 31.2, 33]),
      time: b,
      heart: spring(b, 31.6),
      steam: P(b, 27.8, 0.8),
      print: C.white,
      o: b > 26.8 && leave < 1 ? 1 : 0
    });

    const rise = (node, at, i, lift = 60) => {
      const up = P(b, at, 0.9, E.expo);
      const out = P(b, LOOP + i * 0.05, 0.6, E.in);
      put(node, {
        y: (1 - up) * lift + out * 1300,
        o: b > at && out < 1 ? Math.min(1, up * 3) : 0
      });
    };
    rise(word, 27.2, 0);
    rise(what, 28, 1);
    tiles.forEach((tile, i) => {
      const at = TILE_AT[i];
      const out = P(b, LOOP + 0.08 + i * 0.05, 0.6, E.in);
      put(tile, {
        s: 0.5 + 0.5 * spring(b, at, 1.3, 5),
        y: out * 1300,
        o: b > at && out < 1 ? 1 : 0
      });
      offset(tile, P(b, at + 0.25, 0.5, E.expo));
    });
    rise(runs, 31, 3);
    const out = P(b, LOOP + 0.2, 0.6, E.in);
    put(url, {
      s: 0.7 + 0.3 * spring(b, 31.4),
      y: out * 1300,
      o: b > 31.4 && out < 1 ? 1 : 0
    });
    offset(url, P(b, 31.6, 0.6, E.expo));
  };
}
