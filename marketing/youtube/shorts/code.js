// Short 3 — a dead button on somebody else's phone: find the cause, fix it, check it, then say done.
import { blinks, cup } from "../kit/cup.js";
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
  offset,
  put,
  screen,
  seeded,
  show,
  spring,
  underline,
  wrap
} from "../kit/kit.js";
import { END_CUP, endCard } from "../kit/end.js";

const K = "#e8684f";
const S = "#eba06a";
// The cause and the fix of the app's own code example (site-showcase.ts).
const CODE = [
  `<i>export</i> function <b>formatPrice</b>(cents) {`,
  `  const n = (cents / 100).toFixed(2);`,
  `  return <u>"€"</u> + n.replace(`,
  `    /(?&lt;=\\d)(?=(\\d{3})+\\.)/g,`,
  `    <u>","</u>`,
  `  );`,
  `}`
];
const TAPS = [0.5, 1.25, 2, 2.75];
const TESTS = Array.from({ length: 9 }, (_, i) => 18 + i * 0.25);

/** The invented shop's checkout on a phone. */
function phone(stage) {
  const node = el(stage, "abs", {
    left: -200,
    top: -400,
    width: 400,
    height: 800,
    border: `10px solid ${C.ink}`,
    borderRadius: "62px",
    background: "#fff",
    padding: "76px 34px"
  });
  node.innerHTML = `<div class="abs" style="left:135px;top:22px;width:110px;height:26px;border-radius:13px;background:${C.ink}"></div>
    <div style="font:400 56px/1 var(--serif);letter-spacing:-0.02em">Checkout</div>
    <div style="margin-top:34px;height:190px;border:4px solid ${C.ink};border-radius:18px;background:${C.apricot};display:grid;place-items:center"><svg width="150" height="150" viewBox="0 0 150 150" fill="#fff" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"><path d="M48 18 q27 26 54 0 l8 40 q10 4 14 16 l6 66 h-110 l6 -66 q4 -12 14 -16z"/><path d="M52 88 h46 v28 h-46z" fill="none"/></svg></div>
    <div style="margin-top:26px;font:500 32px/1.3 var(--sans);letter-spacing:-0.015em;display:flex;justify-content:space-between"><span>Linen apron</span><span>€48.00</span></div>
    <div style="margin-top:14px;height:4px;background:${C.rule}"></div>
    <div class="pay abs" style="left:30px;right:30px;bottom:44px;height:104px;border:4px solid ${C.ink};border-radius:24px;background:${C.ink};color:#fff;font:600 40px/96px var(--sans);text-align:center;letter-spacing:-0.015em"></div>`;
  return { node, pay: node.querySelector(".pay") };
}

export default {
  id: "code",
  beats: 32,
  frames: 1104, // 18.4 s, 104.3 BPM
  cues: [
    ...TAPS.map((b) => ({ b, kind: "tap" })),
    ...TAPS.map((b) => ({ b: b + 0.12, kind: "dull" })),
    { b: 3.9, kind: "whoosh" },
    { b: 5, kind: "print" },
    { b: 7.6, kind: "scan" },
    { b: 9.3, kind: "stroke" },
    { b: 9.6, kind: "pop" },
    { b: 12.6, kind: "strike" },
    ...Array.from({ length: 9 }, (_, i) => ({ b: 13.4 + i * 0.2, kind: "key" })),
    { b: 15.4, kind: "ding" },
    { b: 16.4, kind: "whoosh" },
    ...TESTS.map((b, i) => ({ b, kind: "tick", n: i })),
    { b: 21, kind: "tap" },
    { b: 21.15, kind: "ding" },
    { b: 22.4, kind: "whoosh" },
    { b: 23.4, kind: "print" },
    { b: 24.5, kind: "stroke" },
    { b: 25, kind: "thud" },
    { b: 26.6, kind: "whoosh" },
    { b: 27.6, kind: "print" }
  ],
  build(stage, marks) {
    const g0 = ground(stage, "ink");
    const works = headline(stage, ["“It works on", "*my* phone.”"], {
      size: 158,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const reads = headline(stage, ["So Mokun", "reads the *code.*"], {
      size: 134,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const fixes = headline(stage, ["And fixes", "the *cause.*"], {
      size: 158,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });

    const paper = el(stage, "card", {
      left: 48,
      top: 636,
      width: 1000,
      height: 660,
      padding: "44px 40px",
      font: "400 35px/70px var(--mono)",
      letterSpacing: "-0.03em",
      whiteSpace: "pre"
    });
    paper.style.setProperty("--print", C.apricot);
    paper.innerHTML = `<style>.src i{font-style:normal;color:#8a4a1c}.src b{font-weight:700}.src u{text-decoration:none;color:#8a4a1c}</style><div class="abs" style="left:0;right:0;top:0;height:70px;border-bottom:4px solid ${C.ink};border-radius:22px 22px 0 0;background:${C.apricot};font:600 30px/66px var(--sans);letter-spacing:-0.01em;padding-left:40px">src/cart/price.ts</div><div class="src" style="margin-top:50px;position:relative"></div>`;
    const src = paper.querySelector(".src");
    const mark = el(src, "abs", {
      left: 60,
      top: 212,
      height: 66,
      borderRadius: "10px",
      background: C.coral,
      opacity: 0.32
    });
    const lines = CODE.map((html) => {
      const row = el(src, "", { height: 70, position: "relative", transformOrigin: "0 50%" }, html);
      return row;
    });
    const strike = el(src, "abs", {
      left: 60,
      top: 240,
      height: 8,
      borderRadius: "4px",
      background: C.coral
    });
    const newCode = `  return euro.format(cents / 100);`;
    const fresh = el(src, "abs", { left: 0, top: 140, height: 70, fontWeight: "700" });
    const why = el(
      stage,
      "card mid",
      {
        left: 160,
        top: 1112,
        width: 690,
        height: 122,
        borderRadius: "24px",
        background: C.coral,
        color: "#fff",
        font: "600 40px/1.15 var(--sans)",
        letterSpacing: "-0.015em"
      },
      "Older iPhones can’t read this line."
    );
    why.style.color = C.ink;
    why.dataset.safe = "why";

    const g1 = ground(stage, "apricot");
    const checks = headline(stage, ["Then it *checks.*"], { size: 124, y: 300 });
    const board = el(stage, "card", { left: 60, top: 470, width: 828, height: 168 });
    board.dataset.safe = "tests";
    board.innerHTML = `<div class="abs" style="left:36px;top:26px;font:500 36px/1 var(--mono);letter-spacing:-0.03em">npm test -- price</div><div class="abs n" style="right:36px;top:24px;font:600 38px/1 var(--sans);letter-spacing:-0.015em"></div>${TESTS.map((_, i) => `<div class="abs t" style="left:${36 + i * 85}px;top:84px;width:72px;height:48px;border:4px solid ${C.ink};border-radius:12px;display:grid;place-items:center"><svg width="34" height="26" viewBox="0 0 34 26" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13l9 9L30 4"/></svg></div>`).join("")}`;
    const ticks = [...board.querySelectorAll(".t")];
    const count = board.querySelector(".n");

    const { node: device, pay } = phone(stage);
    const rings = el(stage, "fill");
    const finger = el(stage, "abs", { left: -30, top: -8, width: 120, height: 150 });
    finger.innerHTML = `<svg width="120" height="150" viewBox="0 0 120 150" style="overflow:visible"><path id="f" d="M30 8 q13 -10 24 3 l2 58 q8 -8 18 -2 q9 -6 18 2 q12 -4 18 9 q6 40 -12 66 h-52 q-24 -26 -40 -50 q2 -16 24 -4z" fill="#fff" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"/></svg>`;
    const rnd = seeded(9);
    const confetti = Array.from({ length: 26 }, (_, i) => ({
      node: el(stage, "abs", {
        left: -11,
        top: -11,
        width: 22 + (i % 3) * 8,
        height: 22,
        borderRadius: i % 2 ? "50%" : "4px",
        background: [C.coral, "#fff", C.ink][i % 3],
        border: `4px solid ${C.ink}`
      }),
      a: rnd() * Math.PI * 2,
      v: 260 + rnd() * 420,
      r: rnd() * 700
    }));
    const drawCup = cup(stage);

    const g2 = ground(stage, "paper");
    const done = headline(stage, ["*Then* it says", "done."], {
      size: 156,
      y: 296,
      stroke: "none"
    });
    const m = marks.code;
    const app = screen(stage, "code", {
      x: 60,
      y: 660,
      w: 860,
      h: 860,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [
        [23, 470, 1.0],
        [24.2, 640, 1.2, 241]
      ]
    });
    const line = underline(app.marks, [m.passed[0], m.passed[1], m.passed[2], m.passed[3]], 8);
    const line2 = underline(app.marks, [m.opened[0], m.opened[1], m.opened[2], m.opened[3]], 8);
    const stamp = el(
      stage,
      "abs mid",
      {
        left: 560,
        top: 1010,
        width: 320,
        height: 150,
        border: `10px solid ${C.coral}`,
        borderRadius: "24px",
        font: "700 84px/1 var(--sans)",
        letterSpacing: "0.02em",
        color: C.coral,
        background: "rgba(255,255,255,0.86)"
      },
      "DONE"
    );

    const g3 = ground(stage, "apricot");
    const drawEnd = cup(stage);
    const end = endCard(stage);

    return (b) => {
      const w = wrap(b, 30);
      show(g0.node, b < 17.6 || b >= 30);
      if (b >= 30) g0.open(540, 960, P(b, 30.0, 0.9, E.inOut));
      else g0.node.style.clipPath = "none";
      works(w, -1.15, 3.6);
      reads(b, 4.3, 11.6);
      fixes(b, 12.0, 16.0);

      // ---- the phone: taps and nothing happens; later the same tap works
      const second = b > 16 && b < 23.5;
      const tapAt = second ? [21] : TAPS;
      const press = tapAt.reduce((sum, at) => sum + clamp(1 - Math.abs(b - at) / 0.13), 0);
      const works2 = b > 21.1 && second;
      const phoneIn = second ? P(b, 16.9, 0.9, E.expo) : b >= 30 ? P(b, 30.7, 1.1, E.expo) : 1;
      const phoneOut = second ? P(b, 22.4, 0.6, E.in) : b < 30 ? P(b, 3.7, 0.7, E.in) : 0;
      const shake = second ? 0 : TAPS.reduce((sum, at) => sum + knock(b, at + 0.05, 5, 5), 0);
      const px = second ? 400 : 440 + shake * 16;
      const py = second ? 1120 : 1130;
      put(device, {
        x: px - phoneOut * (second ? 0 : 900),
        y: py + (1 - phoneIn) * 1300 + (second ? phoneOut * 1400 : 0),
        r: (second ? 0 : -3) - (1 - phoneIn) * 8 - (second ? 0 : phoneOut * 20),
        s: second ? 1.02 : 1.14,
        o: phoneOut < 1 && (b < 5 || second || b > 30.6) ? 1 : 0
      });
      pay.textContent = works2 ? "Paid ✓" : "Pay €48.00";
      pay.style.background = works2 ? C.apricot : C.ink;
      pay.style.color = works2 ? C.ink : "#fff";
      pay.style.transform = `scale(${1 - press * 0.05 + (works2 ? knock(b, 21.1, 1.6, 4) * 0.14 : 0)})`;
      const scale = second ? 1.02 : 1.14;
      const buttonY = py + 295 * scale;
      put(finger, {
        x:
          px +
          70 +
          (1 - press) * 26 +
          (second
            ? (1 - P(b, 20.0, 0.8, E.out)) * 600
            : phoneOut * -900 + (b > 30 ? (1 - P(b, 31, 0.9, E.out)) * 700 : 0)),
        y: buttonY + (1 - press) * 34 + (second ? phoneOut * 1400 : 0),
        s: 1.25 - press * 0.1,
        r: -14,
        o: (second ? b > 20 : b < 4.6 || b > 31) && phoneOut < 1 ? 1 : 0
      });
      show(rings, b < 3.8 || (second && b < 22.4));
      rings.innerHTML = `<svg width="1080" height="1920" style="position:absolute;overflow:visible">${tapAt
        .map((at) => {
          const p = clamp((b - at) / 0.6);
          if (p <= 0 || p >= 1) return "";
          return `<circle cx="${px + 60}" cy="${buttonY}" r="${30 + E.out(p) * (second ? 420 : 120)}" fill="none" stroke="${second ? C.ink : C.coral}" stroke-width="${10 * (1 - p)}"/>`;
        })
        .join("")}</svg>`;
      confetti.forEach(({ node, a, v, r }) => {
        const t = b - 21.1;
        const p = clamp(t / 1.5);
        const d = E.out(p) * v;
        put(node, {
          x: px + Math.cos(a) * d,
          y: buttonY - 120 + Math.sin(a) * d - 180 * p + 760 * p * p,
          r: r * p,
          s: 1 - P(b, 22.1, 0.5),
          o: t > 0 && p < 1 ? 1 : 0
        });
      });

      // ---- the code: the cup reads down to the line, and swaps it
      const codeIn = P(b, 4.5, 0.9, E.expo);
      const codeOut = P(b, 16.1, 0.6, E.in);
      put(paper, {
        y: (1 - codeIn) * 1400 - codeOut * 0,
        x: -codeOut * 1200,
        r: (1 - codeIn) * 4,
        o: b > 4.5 && codeOut < 1 ? 1 : 0
      });
      offset(paper, P(b, 4.9, 0.7, E.expo));
      const reading = key(b, [
        [5.6, 0],
        [6.3, 0.9],
        [6.8, 1.0],
        [7.6, 3, E.inOut]
      ]);
      lines.forEach((row, i) => {
        const cut = i >= 2 && i <= 5;
        const lit = b < 5.6 || Math.abs(reading - i) < 0.6 || (b > 8.2 && i === 3) || b > 11.6;
        const fall = cut ? P(b, 13.0 + (i - 2) * 0.07, 0.5, E.in) : 0;
        row.style.opacity = String((lit ? 1 : 0.34) * (1 - fall));
        row.style.transform = `translate(${fall * 60}px, ${fall * 420 + (i === 6 ? -210 * P(b, 13.4, 0.5, E.expo) : 0)}px) rotate(${fall * (i % 2 ? 9 : -7)}deg)`;
      });
      const found = P(b, 7.7, 0.45, E.out);
      mark.style.width = `${found * 610}px`;
      show(mark, found > 0 && b < 13.05);
      strike.style.width = `${P(b, 12.5, 0.35, E.out) * 610}px`;
      show(strike, b > 12.5 && b < 13.05);
      const typedN = Math.floor(clamp((b - 13.4) / 1.8) * newCode.length);
      fresh.innerHTML =
        b > 13.4
          ? newCode
              .slice(0, typedN)
              .replace(
                "euro.format",
                `<span style="background:${C.apricot};border-radius:8px;box-shadow:0 0 0 6px ${C.apricot}">euro.format</span>`
              )
          : "";
      put(why, {
        s: spring(b, 9.4),
        r: -2 + knock(b, 9.5, 1, 2) * 3,
        y: P(b, 11.7, 0.45, E.in) * 900,
        o: b > 9.4 && b < 12.2 ? 1 : 0
      });
      offset(why, P(b, 9.7, 0.5, E.expo));
      const walk = P(b, 5.0, 0.9, E.expo);
      const leaveCode = P(b, 16.1, 0.6, E.in);
      const toCheck = b > 16.9 ? P(b, 17.1, 0.9, E.expo) : 0;
      drawCup({
        x: b < 16.9 ? 800 + (1 - walk) * 600 + leaveCode * 700 : 800 + (1 - toCheck) * 600,
        y: b < 16.9 ? 1640 : 1560 + phoneOut * 1400,
        size: b < 16.9 ? 6 : 5.4,
        lean:
          b < 16.9
            ? key(b, [
                [5.8, 0],
                [6.2, -9],
                [8, -9],
                [8.4, 3],
                [9, 0]
              ])
            : works2
              ? knock(b, 21.2, 0.8, 1) * 7
              : -4,
        look:
          b < 16.9
            ? [
                key(b, [
                  [5.4, 0],
                  [5.8, -3],
                  [6.4, 1],
                  [6.9, -3],
                  [7.4, 1],
                  [8, -3],
                  [15.5, -3],
                  [15.8, 0]
                ]),
                key(b, [
                  [5.6, -3.4],
                  [7.6, -2.2],
                  [12, -2],
                  [16, 0]
                ])
              ]
            : [-3, 0],
        squash:
          knock(b, 7.75, 1.5, 4) * -0.14 +
          knock(b, 15.4, 1.4, 3) * 0.14 +
          (works2 ? knock(b, 21.15, 1.2, 2) * -0.16 : 0) +
          TESTS.reduce((s, at) => s + (b < 21 ? knock(b, at, 2, 7) : 0), 0) * 0.05,
        blink: blinks(b, [7.72, 10.6, 12.6, 15.4, 18.9, 21.3]),
        time: b,
        heart: works2 ? spring(b, 21.3) : 0,
        steam: b < 16.9 ? 1 - P(b, 9.0, 0.4) + P(b, 12.2, 0.6) : 1,
        print: b < 16.9 ? C.apricot : C.white,
        o: b > 5 && b < 23.4 ? 1 : 0
      });

      // ---- the checks
      g1.open(800, 1400, b < 23.6 ? P(b, 16.5, 0.9, E.inOut) : 0);
      show(g1.node, b > 16.5 && b < 23.6);
      checks(b, 17.1, 22.2);
      const boardIn = P(b, 17.3, 0.8, E.expo);
      const boardOut = P(b, 22.3, 0.5, E.in);
      put(board, {
        y: (1 - boardIn) * -800 - boardOut * 1000,
        o: b > 17.3 && boardOut < 1 ? 1 : 0
      });
      const passed = TESTS.filter((at) => b >= at).length;
      count.textContent = passed > 0 ? `${passed} passed` : "";
      ticks.forEach((t, i) => {
        const on = b >= TESTS[i];
        t.style.background = on ? C.ink : "#fff";
        t.style.transform = `scale(${on ? 1 + knock(b, TESTS[i], 1.8, 5) * 0.35 : 1})`;
        t.firstChild.style.opacity = on ? "1" : "0";
      });

      // ---- and only then the word
      g2.lift(b < 27.8 ? P(b, 22.6, 0.8, E.inOut) : 0);
      show(g2.node, b > 22.6 && b < 27.8);
      done(b, 23.1, 26.3);
      const rise = P(b, 23.2, 0.8, E.expo);
      const drop = P(b, 26.35, 0.6, E.in);
      put(app.node, {
        y: (1 - rise) * 1300 + drop * 1500,
        r: (1 - rise) * 5,
        o: b > 23.2 && drop < 1 ? 1 : 0
      });
      offset(app.node, P(b, 23.6, 0.7, E.expo));
      app.draw(b);
      line(P(b, 24.3, 0.4, E.out));
      line2(P(b, 24.6, 0.4, E.out));
      const hit = P(b, 24.7, 0.3, E.in);
      put(stamp, {
        s: 2.6 - 1.6 * hit,
        r: -9,
        y: drop * 1500,
        o: b > 24.7 && drop < 1 ? Math.min(1, hit * 2) : 0
      });

      g3.open(540, 1300, b < 30.95 ? P(b, 26.6, 0.9, E.inOut) : 0);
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
        time: b,
        heart: spring(b, 28.2),
        steam: P(b, 27.8, 0.8),
        print: C.white,
        o: b > 26.8 && leave < 1 ? 1 : 0
      });
      end(b, 27.2, 30.0);
      // The night ground has to print over the end card, so it changes places for the last beats.
      g0.node.style.zIndex = b >= 30 ? "1" : "";
      for (const n of [works.node, device, finger, rings]) n.style.zIndex = b >= 30 ? "2" : "";
    };
  }
};
