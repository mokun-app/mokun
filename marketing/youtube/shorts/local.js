// Short 1 — the local model that only talks gets a pair of hands.
import { BASE, COFFEE_LINE as COFFEE, blinks, cup } from "../kit/cup.js";
import {
  C,
  E,
  H,
  P,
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
  typed,
  underline,
  wrap
} from "../kit/kit.js";
import { END_CUP, endCard } from "../kit/end.js";

const TALK =
  "Sure! Here’s how you can sort\nthe files yourself:\n1. Open each of the 52 PDFs\n2. Write down the amount\n3. Add it to a spreadsheet";
const SERVERS = [
  ["LM Studio", "lmstudio", 60, 760, 9],
  ["Ollama", "ollama", 520, 800, 10],
  ["llama.cpp", "llamacpp", 90, 930, 11],
  ["vLLM", null, 600, 960, 12]
];

/** A laptop in ink lines: the lid, the deck, and the lid's second print. */
const laptopSvg = (print, inside = "") =>
  `<svg viewBox="0 0 700 500" width="700" height="500" style="overflow:visible;fill:none;stroke:${C.ink};stroke-width:7;stroke-linejoin:round;stroke-linecap:round">
    <path d="M78 26 q0 -20 20 -20 h504 q20 0 20 20 v380 h-544 z" transform="translate(16 16)" fill="${print}"/>
    <path pathLength="1" d="M78 406 V26 q0 -20 20 -20 h504 q20 0 20 20 v380" fill="${C.white}"/>
    <path pathLength="1" d="M78 406 h544 l58 60 q6 14 -12 14 h-636 q-18 0 -12 -14 z" fill="${C.white}"/>${inside}</svg>`;

export default {
  id: "local",
  beats: 32,
  frames: 1152, // 19.2 s, 100 BPM
  cues: [
    ...Array.from({ length: 13 }, (_, i) => ({ b: i * 0.28 + 0.1, kind: "key" })),
    { b: 3.35, kind: "whoosh" },
    { b: 4, kind: "thud" },
    { b: 5.6, kind: "pop" },
    { b: 7.9, kind: "whoosh" },
    ...SERVERS.map(([, , , , at]) => ({ b: at, kind: "print" })),
    ...SERVERS.map(([, , , , at]) => ({ b: at + 0.62, kind: "plug" })),
    { b: 13.4, kind: "dive" },
    { b: 15.3, kind: "print" },
    { b: 19.4, kind: "stroke" },
    { b: 20.2, kind: "print" },
    { b: 20.7, kind: "print" },
    { b: 22, kind: "whoosh" },
    { b: 23.1, kind: "stroke" },
    { b: 24.4, kind: "pop" },
    { b: 26.6, kind: "whoosh" },
    { b: 27.6, kind: "print" },
    { b: 31.2, kind: "pop" }
  ],
  build(stage, marks) {
    const g0 = ground(stage, "apricot");
    const talks = headline(stage, ["Your local", "model can", "*talk.*"], { size: 176, y: 296 });
    const hands = headline(stage, ["Now give it", "*hands.*"], { size: 164, y: 296 });
    const speaker = el(stage, "abs", { left: 190, top: 1336, width: 700, height: 470 });
    speaker.innerHTML = laptopSvg(
      C.white,
      `<path d="M168 96 h210 M168 146 h330 M168 196 h270" stroke="${C.apricot}" stroke-width="16"/>`
    );
    const bubble = el(stage, "card", {
      left: 60,
      top: 878,
      width: 828,
      height: 366,
      padding: "36px 40px",
      font: "500 45px/1.3 var(--sans)",
      letterSpacing: "-0.015em",
      whiteSpace: "nowrap",
      transformOrigin: "50% 100%"
    });
    bubble.dataset.safe = "chat bubble";
    const tail = el(bubble, "abs", { left: 380, top: 354, width: 90, height: 70 });
    tail.innerHTML = `<svg width="90" height="70" style="overflow:visible"><path d="M8 0 L58 62 L66 0" fill="#fff" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/><path d="M8 -3 H66" stroke="#fff" stroke-width="9"/></svg>`;
    const bubbleText = el(bubble, "", {});
    const type = typed(bubbleText, TALK);

    const g1 = ground(stage, "paper");
    const finds = headline(stage, ["It finds your", "local server", "*by itself.*"], {
      size: 146,
      y: 296,
      stroke: C.apricot
    });
    const wires = el(stage, "fill");
    const chips = SERVERS.map(([name, icon, x, y]) => {
      const chip = el(
        stage,
        "chip",
        { left: x, top: y, "--print": C.apricot },
        `${icon ? `<img src="/marketing/mokun_website/assets/img/providers/${icon}.svg">` : ""}<span>${name}</span>`
      );
      chip.style.setProperty("--print", C.apricot);
      chip.dataset.safe = name;
      return chip;
    });
    const drawCup = cup(stage);

    const dark = el(stage, "fill", { background: C.line });
    const g2 = ground(stage, "ink");
    const works = headline(stage, ["Then it does", "the *work.*"], {
      size: 156,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const m = marks.quotes;
    const app = screen(stage, "quotes", {
      x: 60,
      y: 668,
      w: 860,
      h: 860,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [
        [15, 320, 1.02],
        [16.6, 320, 1.02],
        [18.8, 640, 1.2, 270],
        [22, 668, 1.2, 270]
      ]
    });
    const line = underline(app.marks, m.pick, 8);
    const files = ["Laptop order.docx", "Note for the office.docx"].map((name, i) => {
      const chip = el(
        stage,
        "chip",
        { left: 110 + i * 60, top: 1010 + i * 124 },
        `<svg width="40" height="50" viewBox="0 0 40 50"><path d="M3 3h22l12 12v32H3z" fill="${C.apricot}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/><path d="M11 25h18M11 35h18" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/></svg><span>${name}</span>`
      );
      chip.dataset.safe = name;
      return chip;
    });

    const g3 = ground(stage, "paper");
    const stays = headline(stage, ["With a local", "model, it all", "stays *here.*"], {
      size: 150,
      y: 296,
      stroke: C.apricot
    });
    const laptop = el(stage, "abs", {
      left: 60,
      top: 800,
      width: 700,
      height: 500,
      transformOrigin: "0 0"
    });
    laptop.innerHTML = laptopSvg(C.apricot);
    const [lidOff, lid, deck] = laptop.querySelectorAll("path");
    const sheets = Array.from({ length: 5 }, (_, i) => {
      const s = el(stage, "abs", {
        left: -38,
        top: -48,
        width: 76,
        height: 96,
        border: `4px solid ${C.ink}`,
        borderRadius: "6px",
        background: i % 2 ? C.apricot : "#fff"
      });
      s.innerHTML = `<div style="margin:18px 12px;height:5px;background:${C.ink};box-shadow:0 14px 0 ${C.ink},0 28px 0 ${C.ink}"></div>`;
      return s;
    });
    const drawInside = cup(stage);

    const g4 = ground(stage, "apricot");
    const drawEnd = cup(stage);
    const end = endCard(stage);

    return (b) => {
      const w = wrap(b, 30);
      // ---- the chat that only gives advice
      show(g0.node, b < 9.6 || b >= 30);
      talks(w, -1.5, 3.3);
      type(w, -0.9, 34);
      const flat = P(w, 3.92, 0.14, E.in);
      const pop = b >= 30 ? P(b, 31, 0.8, E.expo) : 1;
      put(bubble, {
        sx: (1 + flat * 0.08) * pop,
        sy: pop * (1 - flat * 0.86) + knock(w, 4.05, 1.4, 5) * 0.07,
        y: P(w, 7.8, 0.5, E.in) * 900,
        o: b < 8.4 || b >= 31 ? 1 : 0
      });
      put(bubbleText, { o: 1 - P(w, 3.9, 0.12) });
      show(tail, b < 3.94 || b >= 31);
      const sink = P(w, 7.7, 0.6, E.in) * 900 + (b > 30 ? (1 - P(b, 30.4, 0.8, E.expo)) * 900 : 0);
      put(speaker, { y: sink + knock(b, 4, 1.5, 4) * 34, o: b < 8.4 || b > 30.4 ? 1 : 0 });
      hands(b, 4.25, 7.6);

      // ---- the cup lands, then the paper opens behind it
      g1.open(540, 1100, P(b, 7.9, 1.0, E.inOut));
      show(g1.node, b > 7.9 && b < 15);
      finds(b, 8.5, 13.1);
      const plugged = SERVERS.reduce((sum, [, , , , at]) => sum + knock(b, at + 0.62, 1.7, 5), 0);
      const zoom = P(b, 13.3, 1.15, E.in2);
      const size =
        key(b, [
          [7.6, 7.2],
          [8.8, 6.6]
        ]) *
        420 ** zoom;
      const baseY = key(b, [
        [3.25, -60],
        [4, 1196, E.in2],
        [7.6, 1196],
        [8.8, 1500]
      ]);
      const cx = key(b, [
        [7.6, 540],
        [8.8, 480]
      ]);
      // The dive holds the coffee's middle in place while everything grows around it.
      const coffeeY = baseY - (BASE.y - COFFEE.y) * size;
      const coffeeX = cx + (COFFEE.x - BASE.x) * size;
      const aimY = lerp(1500 - (BASE.y - COFFEE.y) * 6.6, H / 2, zoom);
      drawCup({
        x: zoom > 0 ? lerp(coffeeX, 540, zoom) - (COFFEE.x - BASE.x) * size : cx,
        y: zoom > 0 ? aimY + (BASE.y - COFFEE.y) * size : baseY,
        size,
        squash:
          knock(b, 4, 1.35, 3.2) * 0.3 -
          P(b, 3.25, 0.4) * (b < 4 ? 0.1 : 0) +
          knock(b, 8.7, 1.4, 4) * 0.12 +
          plugged * 0.13,
        lean:
          knock(b, 4.2, 0.9, 1.6) * 5 +
          key(b, [
            [8.8, 0],
            [9.2, -4],
            [9.9, -4],
            [10.3, 4],
            [10.9, 4],
            [11.3, -4],
            [11.9, -4],
            [12.3, 4],
            [13, 0]
          ]),
        look: [
          key(b, [
            [5, 0],
            [5.3, -2.6],
            [6, -2.6],
            [6.3, 2.4],
            [7, 2.4],
            [7.3, 0],
            [9, 0],
            [9.3, -2.6],
            [10, -2.6],
            [10.3, 2.6],
            [11, -2.6],
            [12, 2.6],
            [12.8, 0]
          ]),
          key(b, [
            [5, 0],
            [5.3, -1.6],
            [7, -1.6],
            [7.3, 0],
            [8.8, 0],
            [9.1, -2],
            [12.8, -2],
            [13.2, 0]
          ])
        ],
        blink: blinks(b, [4.08, 5.15, 6.15, 7.4, 10.1, 12.9]),
        steam: (b < 4 ? 0.2 : 0.2 + 0.8 * P(b, 4.4, 1.2, E.out)) * (1 - P(b, 8.2, 0.3)),
        heart: spring(b, 5.5) * (1 - P(b, 8.9, 0.3)),
        time: b,
        print: b < 8.35 ? C.white : C.apricot,
        o: b >= 3.25 && b < 14.6 ? 1 : 0
      });

      // ---- servers plug in
      show(wires, b > 9 && b < 13.9);
      if (b > 9 && b < 13.9) {
        wires.innerHTML = `<svg width="1080" height="1920" style="position:absolute;overflow:visible;fill:none;stroke-linecap:round;opacity:${1 - P(b, 13.2, 0.3)}">${SERVERS.map(
          ([, , x, y, at], i) => {
            const from = [x + (i % 2 ? 70 : 250), y + 104];
            const to = [462 + i * 14, 1161];
            const p = P(b, at + 0.12, 0.5, E.inOut);
            if (p <= 0) return "";
            const mid = `C ${from[0]} ${from[1] + 130}, ${to[0]} ${to[1] - 190}, ${to[0]} ${to[1]}`;
            const d = `M${from[0]} ${from[1]} ${mid}`;
            const flow = ((b - at) * 0.9) % 1;
            return `<path d="${d}" pathLength="1" stroke="${C.ink}" stroke-width="15" stroke-dasharray="${p} 2"/><path d="${d}" pathLength="1" stroke="${C.apricot}" stroke-width="6" stroke-dasharray="${p} 2"/>${p >= 1 ? `<path d="${d}" pathLength="1" stroke="${C.white}" stroke-width="6" stroke-dasharray="0.12 1" stroke-dashoffset="${-flow}"/>` : ""}`;
          }
        ).join("")}</svg>`;
      }
      chips.forEach((chip, i) => {
        const at = SERVERS[i][4];
        const out = P(b, 13.1, 0.4, E.in);
        const side = i % 2 ? 1 : -1;
        put(chip, {
          x: side * ((1 - P(b, at - 0.3, 0.7, E.expo)) * 700 + out * 800),
          r: (1 - P(b, at - 0.3, 0.9, E.expo)) * side * 8 - side * 1.2,
          o: b > at - 0.3 && out < 1 ? 1 : 0
        });
        offset(chip, P(b, at + 0.1, 0.5, E.expo));
      });

      // ---- inside: the work, in the real app
      put(dark, { o: b >= 14.35 && b < 15.2 ? 1 : 0 });
      put(g2.node, { o: b < 23.4 ? P(b, 14.4, 0.5) : 0 });
      works(b, 14.75, 21.7);
      const rise = P(b, 15.1, 0.9, E.expo);
      const drop = P(b, 21.75, 0.6, E.in);
      put(app.node, {
        y: (1 - rise) * 1300 + drop * 1400,
        r: (1 - rise) * 5,
        o: b > 15.1 && drop < 1 ? 1 : 0
      });
      offset(app.node, P(b, 15.5, 0.8, E.expo));
      app.draw(b);
      line(P(b, 19.3, 0.6, E.out));
      files.forEach((chip, i) => {
        const at = 20.1 + i * 0.5;
        put(chip, {
          y: drop * 1400,
          s: 0.6 + 0.4 * spring(b, at),
          r: i ? 1.6 : -2,
          o: b > at && drop < 1 ? 1 : 0
        });
        offset(chip, P(b, at + 0.2, 0.5, E.expo));
      });

      // ---- it stays on this machine
      g3.lift(P(b, 21.95, 0.8, E.inOut));
      show(g3.node, b > 21.95 && b < 28);
      stays(b, 22.5, 26.3);
      const gone = P(b, 26.5, 0.6, E.in);
      show(laptop, b > 22.6 && gone < 1);
      const drawn = P(b, 22.7, 0.9, E.inOut);
      laptop.style.transform = `translateY(${gone * 1200}px) scale(1.2)`;
      lid.style.strokeDasharray = `${drawn} 2`;
      lid.style.fillOpacity = String(P(b, 23.3, 0.3));
      deck.style.strokeDasharray = `${P(b, 23.1, 0.7, E.inOut)} 2`;
      deck.style.fillOpacity = String(P(b, 23.6, 0.3));
      put(lidOff, {
        x: P(b, 23.5, 0.6, E.expo) * 16,
        y: P(b, 23.5, 0.6, E.expo) * 16,
        o: b > 23.5 ? 1 : 0
      });
      drawInside({
        x: 470,
        y: 1276 + gone * 1200,
        size: 5.6 * (b < 28 ? spring(b, 23.7, 1.4, 5) : 0),
        squash: knock(b, 24.5, 1.4, 4) * 0.12 + knock(b, 25.5, 1.4, 4) * 0.12,
        look: [Math.sin(b * 1.57) * 2.4, -1],
        blink: blinks(b, [24.6, 25.9]),
        time: b,
        heart: spring(b, 24.4),
        print: C.apricot
      });
      sheets.forEach((s, i) => {
        // Papers bounce around inside the screen and never cross its edge.
        const at = 23.9 + i * 0.16;
        const tri = (v) => Math.abs((((v % 2) + 2) % 2) - 1);
        const px = lerp(206, 752, tri((b - at) * (0.42 + i * 0.07) + i * 0.43));
        const py = lerp(866, 1216, tri((b - at) * (0.55 + i * 0.05) + i * 0.71));
        put(s, {
          x: px,
          y: py + gone * 1200,
          r: Math.sin(b * 1.3 + i * 2) * 16,
          s: spring(b, at, 1.5, 6),
          o: b > at && gone < 1 ? 1 : 0
        });
      });

      // ---- the name
      g4.open(470, 1080, b < 30 ? P(b, 26.6, 0.9, E.inOut) : 0);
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
        look: [
          0,
          key(b, [
            [28, 0],
            [28.3, 2],
            [29, 2],
            [29.3, 0]
          ])
        ],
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
