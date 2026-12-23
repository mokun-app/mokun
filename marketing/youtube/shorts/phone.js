// A cat asleep on your lap: ask from the phone, say yes once, and the computer does the work.
import { blinks, cup } from "../kit/cup.js";
import { endCard } from "../kit/end.js";
import {
  C,
  E,
  P,
  clamp,
  el,
  ground,
  headline,
  knock,
  lerp,
  offset,
  put,
  seeded,
  show,
  spring,
  typed,
  wrap
} from "../kit/kit.js";
import { answer, approval, cat, handset, keyboard, said, step } from "../kit/phone.js";
import { opening } from "../kit/props.js";
import { laptopSvg } from "./local.js";

const ASK = "Sort my Downloads folder.\nIt’s chaos.";
const TYPE = { at: 8.9, rate: 17 };
const SEND = 11.5;
const CARD = 12.7;
const TAP = 15.4;
const FOLDERS = [
  ["Photos", 121],
  ["Bills", 48],
  ["Music", 45]
];
const FILES = Array.from({ length: 15 }, (_, i) => ({ at: 18.1 + i * 0.22, to: i % 3 }));

const folderSvg = `<svg width="190" height="140" viewBox="0 0 190 140" style="position:absolute;left:-95px;top:-70px;overflow:visible" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"><path d="M4 132 V8 H70 L86 26 H186 V132 Z" fill="${C.apricot}"/><path d="M4 132 V50 H186 V132 Z" fill="#f4bd92"/></svg>`;

export default {
  id: "phone",
  cues: [
    { b: 5.6, kind: "dull" },
    { b: 6, kind: "dull" },
    { b: 7.3, kind: "whoosh" },
    ...Array.from({ length: 13 }, (_, i) => ({ b: TYPE.at + (i * 3) / TYPE.rate, kind: "key" })),
    { b: SEND, kind: "tap" },
    { b: SEND + 0.2, kind: "pop" },
    { b: CARD, kind: "ding" },
    { b: TAP, kind: "tap" },
    { b: TAP + 0.1, kind: "pop", n: 3 },
    { b: 16.3, kind: "whoosh" },
    ...FILES.map(({ at }, n) => ({ b: at + 0.5, kind: n % 2 ? "paper" : "tick", n: n % 5 })),
    { b: 22, kind: "whoosh" },
    { b: 23.2, kind: "ding" },
    { b: 24.3, kind: "stroke" }
  ],
  build(stage) {
    // ---- the sofa
    const first = opening(stage, "apricot", [540, 1300]);
    const stuck = headline(first.layer, ["You can’t", "*get up.*"], { size: 178, y: 296 });
    const sofa = el(first.layer, "abs", { left: 0, top: 0, width: 1080, height: 1920 });
    const arm = (x) =>
      `<path d="M${x - 130} 2000 V1430 Q${x - 130} 1310 ${x} 1310 Q${x + 130} 1310 ${x + 130} 1430 V2000 Z" fill="${C.white}"/>`;
    const knee = (x) =>
      `<path d="M${x - 200} 2000 V1560 Q${x - 200} 1380 ${x} 1380 Q${x + 200} 1380 ${x + 200} 1560 V2000 Z" fill="${C.coral}"/>`;
    sofa.innerHTML = `<svg width="1080" height="2000" style="overflow:visible" stroke="${C.ink}" stroke-width="8" stroke-linejoin="round"><path d="M70 2000 V1010 Q70 880 200 880 H880 Q1010 880 1010 1010 V2000 Z" fill="${C.cream}"/>${knee(336)}${knee(744)}${arm(50)}${arm(1030)}</svg>`;
    const napper = cat(first.layer, C.white);
    const snores = [0, 1, 2].map((i) =>
      el(
        first.layer,
        "abs",
        { left: 0, top: 0, font: `italic 400 ${84 + i * 26}px/1 var(--serif)`, color: C.ink },
        "z"
      )
    );
    const near = el(first.layer, "card", {
      left: -55,
      top: -100,
      width: 110,
      height: 200,
      borderWidth: "8px",
      borderRadius: "24px",
      background: C.white
    });

    // ---- the phone
    const g1 = ground(stage, "paper");
    const lines = { size: 138, y: 290, stroke: C.apricot };
    const askIt = headline(stage, ["Ask from", "*your phone.*"], lines);
    const asksFirst = headline(stage, ["It asks", "*first.*"], lines);
    const phone = handset(stage, C.apricot);
    const bubble = said(phone.view, ASK.replaceAll("\n", "<br>"));
    const looking = step(
      phone.view,
      `<b style="color:${C.apricot}">●</b>`,
      "Looking through Downloads"
    );
    const { card, allow } = approval(phone.view);
    card.dataset.safe = "approval card";
    const { board, keys } = keyboard(phone.view);
    const field = el(phone.view, "abs", {
      left: 24,
      top: 380,
      width: 628,
      height: 138,
      border: `4px solid ${C.ink}`,
      borderRadius: "40px",
      background: "#fff",
      padding: "14px 30px",
      font: "500 40px/1.28 var(--sans)",
      letterSpacing: "-0.02em",
      whiteSpace: "nowrap"
    });
    field.dataset.safe = "message field";
    const type = typed(el(field, ""), ASK);
    const send = el(field, "abs mid", {
      right: 20,
      bottom: 20,
      width: 76,
      height: 76,
      borderRadius: "50%",
      background: C.apricot
    });
    send.innerHTML = `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 38 V8 M8 21 L22 7 L36 21"/></svg>`;
    const lapCat = cat(stage, C.apricot);
    const touch = el(stage, "abs", {
      left: -70,
      top: -70,
      width: 140,
      height: 140,
      borderRadius: "50%",
      border: `9px solid ${C.ink}`
    });

    // ---- the computer
    const g2 = ground(stage, "ink");
    const works = headline(stage, ["Your computer", "does the *work.*"], {
      size: 129,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const desk = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 });
    el(
      desk,
      "abs",
      { left: 0, top: 0, transform: "scale(1.3)", transformOrigin: "0 0" },
      laptopSvg(C.apricot)
    );
    const folders = FOLDERS.map(([name], i) => {
      const node = el(desk, "abs", { left: 0, top: 0, width: 0, height: 0 }, folderSvg);
      const label = el(node, "abs", {
        left: -110,
        top: 76,
        width: 220,
        textAlign: "center",
        font: "600 38px/1.1 var(--sans)",
        letterSpacing: "-0.02em"
      });
      label.dataset.safe = name;
      label.innerHTML = `${name}<br><span style="color:${C.ink2};font-weight:500"></span>`;
      return { node, count: label.querySelector("span"), x: 235 + i * 220, y: 338 };
    });
    const rnd = seeded(21);
    const files = FILES.map(({ to }) => ({
      x: 170 + rnd() * 560,
      y: 96 + rnd() * 110,
      r: (rnd() - 0.5) * 70,
      node: el(
        desk,
        "abs",
        { left: 0, top: 0, width: 0, height: 0 },
        `<svg width="84" height="104" viewBox="0 0 84 104" style="position:absolute;left:-42px;top:-52px" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"><path d="M4 4 H56 L80 28 V100 H4 Z" fill="${[C.white, C.cream, C.coral][to]}"/><path d="M20 46 H62 M20 64 H62 M20 82 H46" fill="none"/></svg>`
      )
    }));
    const drawCup = cup(stage);

    // ---- done, and the cat still sleeps
    const g3 = ground(stage, "paper");
    const never = headline(stage, ["The cat never", "*noticed.*"], lines);
    const back = handset(stage, C.apricot);
    said(back.view, ASK.replaceAll("\n", "<br>"));
    step(back.view, "✓", "Worked 48s");
    const done = answer(
      back.view,
      340,
      "Done. All 214 files are now in Photos, Bills and Music. Nothing was deleted."
    );
    done.dataset.safe = "answer";
    const sleeper = cat(stage, C.apricot);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- stuck under a cat
      first.draw(b, 8.5);
      stuck(w, -1.3, 6.9);
      const inn = P(w, -1.6, 0.9, E.expo);
      put(sofa, { y: (1 - inn) * 1200 });
      // Two tries to get up; the cat does not care.
      const budge = knock(w, 5.5, 1.1, 3) * 20 + knock(w, 5.95, 1.1, 3) * 26;
      const drop = P(w, -1.2, 0.7, E.in2);
      put(napper, {
        x: 540,
        y: 1452 - budge - (1 - drop) * 1500,
        sy: 1 - knock(w, -0.5, 1.4, 4) * 0.12,
        o: drop > 0 ? 1 : 0
      });
      napper.sleep(w);
      snores.forEach((z, i) => {
        const p = ((((w + 2 - i * 1.33) % 4) + 4) % 4) / 4;
        put(z, {
          x: 300 + p * 150 + Math.sin(p * 9 + i) * 20,
          y: 1130 - p * 330,
          s: 0.5 + p * 0.6,
          o: w > -0.4 && w < 7.4 ? Math.sin(p * Math.PI) : 0
        });
      });
      const buzz = w > 4 && w < 4.9 ? Math.sin(w * 60) * 5 : 0;
      put(near, { x: 985 + buzz, y: 1236 + (1 - inn) * 1200, r: 9, o: b < 7.3 || b >= 34 ? 1 : 0 });

      // ---- the ask, and the one question back
      g1.open(985, 1236, b < 17.6 ? P(b, 7.4, 0.9, E.inOut) : 0);
      askIt(b, 7.9, 12.1);
      asksFirst(b, 12.7, 16.2);
      const grow = P(b, 7.3, 1, E.expo);
      const away = P(b, 16.4, 0.6, E.in);
      put(phone.node, {
        x: lerp(635, 110, grow),
        y: lerp(571, 590, grow) + away * 1500,
        r: lerp(9, 0, grow),
        s: lerp(0.157, 1, grow) * (1 + knock(b, TAP, 1.5, 5) * 0.012),
        o: b > 7.3 && away < 1 ? 1 : 0
      });
      offset(phone.node, P(b, 8, 0.6, E.expo));
      const typing = P(b, SEND + 0.1, 0.5, E.in);
      put(board, { y: typing * 800 });
      const pressed = Math.floor((b - TYPE.at) * TYPE.rate);
      keys.forEach((k, i) => {
        const hit = pressed >= 0 && pressed < ASK.length && (pressed * 7) % 26 === i;
        k.style.background = hit ? C.apricot : "#fff";
      });
      put(field, { y: typing * 900, o: typing < 1 ? 1 : 0 });
      type(b, TYPE.at, TYPE.rate);
      put(send, { s: 1 - 0.3 * knock(b, SEND - 0.1, 1.5, 5) });
      put(bubble, { s: spring(b, SEND + 0.15, 1.3, 6), o: b > SEND + 0.15 ? 1 : 0 });
      put(looking, { o: P(b, 12.1, 0.3) });
      put(card, {
        s: 0.7 + 0.3 * spring(b, CARD, 1.4, 6),
        o: b > CARD ? 1 : 0
      });
      put(lapCat, {
        x: 540,
        y: 1740 + (1 - P(b, SEND + 0.4, 0.9, E.expo)) * 900 + away * 900,
        s: 1.12,
        o: b > SEND + 0.4 && away < 1 ? 1 : 0
      });
      lapCat.sleep(b);
      const yes = b > TAP;
      put(allow, { s: 1 - 0.16 * knock(b, TAP - 0.05, 1.4, 5) });
      allow.style.background = yes ? C.ink : C.apricot;
      allow.style.color = yes ? C.cream : C.ink;
      const reach = P(b, TAP - 0.7, 0.7, E.out);
      const ring = P(b, TAP, 0.6, E.out);
      put(touch, {
        x: 588 + (1 - reach) * 160,
        y: 1162 + (1 - reach) * 260,
        s: lerp(1.1, 0.6, reach) + ring * 1.1,
        o: b > TAP - 0.7 ? 1 - ring : 0
      });

      // ---- upstairs
      g2.lift(b < 23.2 ? P(b, 16.5, 0.8, E.inOut) : 0);
      works(b, 17, 21.7);
      const fall = P(b, 21.8, 0.6, E.in);
      const here = b > 16.9 && fall < 1;
      put(desk, {
        x: 30,
        y: 690 + (1 - P(b, 17, 0.9, E.expo)) * 1300 + fall * 1500,
        o: here ? 1 : 0
      });
      const landed = [0, 0, 0];
      const total = [0, 0, 0];
      files.forEach((file, i) => {
        const { at, to } = FILES[i];
        const p = P(b, at, 0.5, E.inOut);
        total[to]++;
        if (p >= 1) landed[to]++;
        const { x, y } = folders[to];
        put(file.node, {
          x: lerp(file.x, x, p),
          y: lerp(file.y, y, p) - Math.sin(p * Math.PI) * 90,
          r: file.r * (1 - p),
          s: 1 - p * 0.45,
          o: p < 1 ? 1 : 0
        });
      });
      const bump = (to) =>
        FILES.reduce((s, f) => s + (f.to === to ? knock(b, f.at + 0.5, 1.8, 6) : 0), 0);
      folders.forEach(({ node, count, x, y }, i) => {
        put(node, { x, y, sx: 1 + bump(i) * 0.1, sy: 1 - bump(i) * 0.12 });
        count.textContent = String(Math.round((FOLDERS[i][1] * landed[i]) / total[i]));
      });
      const busy = clamp(bump(0) + bump(1) + bump(2), -0.6, 0.6);
      drawCup({
        x: 500,
        y: 1730 + (1 - P(b, 17.4, 0.8, E.expo)) * 900 + fall * 900,
        size: 5.2,
        squash: busy * 0.12,
        lean: Math.sin(b * Math.PI) * 3,
        look: [Math.sin(b * 2.4) * 2.4, -3],
        blink: blinks(b, [18.4, 20.4]),
        time: b,
        heart: spring(b, 21.1),
        o: here ? 1 : 0
      });

      // ---- and nobody got up
      g3.lift(b < 27.6 ? P(b, 22, 0.8, E.inOut) : 0);
      never(b, 23.6, 26.3);
      const up = P(b, 22.4, 0.9, E.expo);
      const leave = P(b, 26.4, 0.6, E.in);
      const last = b > 22.4 && leave < 1;
      put(back.node, { x: 110, y: 590 + (1 - up) * 1400 + leave * 1500, o: last ? 1 : 0 });
      put(done, { y: (1 - P(b, 23.1, 0.6, E.out)) * 30, o: P(b, 23.1, 0.4) });
      put(sleeper, {
        x: 540,
        y: 1740 + (1 - P(b, 22.8, 0.9, E.expo)) * 900 + leave * 900,
        s: 1.12,
        o: last ? 1 : 0
      });
      sleeper.sleep(b);
      end(b);
    };
  }
};
