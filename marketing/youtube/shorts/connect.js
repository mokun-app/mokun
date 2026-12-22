// The list is in some app or other: tie the apps to one cup, then ask once.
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
  lerp,
  offset,
  put,
  screen,
  show,
  spring,
  wrap
} from "../kit/kit.js";
import { ask, askCues, hop, opening, pointer } from "../kit/props.js";

// Eight services of the app's connector catalog: name, where its card hangs, its turn.
const APPS = [
  ["Notion", 210, 880, -5],
  ["Dropbox", 560, 840, 4],
  ["Trello", 880, 930, -3],
  ["Canva", 330, 1100, 6],
  ["Todoist", 730, 1140, -6],
  ["Miro", 160, 1340, 3],
  ["Airtable", 520, 1380, -4],
  ["Typeform", 890, 1380, 5]
];
// The cup looks on one card per beat and finds nothing.
const SEARCH = [
  [-1, 160, 1340],
  [0, 560, 840],
  [1, 330, 1100],
  [2, 880, 930],
  [3, 520, 1380],
  [4, 210, 880],
  [5, 730, 1140],
  [6, 520, 1380]
];
const CLICKS = [11.4, 12.4, 13.4, 14.4];
const WISH = "What is due this week?";
const ASK = { at: 17.6, type: 18, rate: 16, send: 19.8, out: 26.2 };
const FOUND = [
  [20.8, "Print the flyer", "Todoist"],
  [21.4, "Book the hall", "Notion"],
  [22, "Send the photos", "Dropbox"]
];

export default {
  id: "connect",
  cues: [
    ...SEARCH.filter(([b]) => b >= 0).map(([b]) => ({ b, kind: "tap" })),
    { b: 35, kind: "tap" },
    { b: 7.4, kind: "whoosh" },
    ...CLICKS.flatMap((b, n) => [
      { b, kind: "plug" },
      { b: b + 0.45, kind: "tick", n }
    ]),
    { b: 16.6, kind: "whoosh" },
    ...askCues(ASK, WISH),
    ...FOUND.map(([b], n) => ({ b, kind: "pop", n })),
    { b: 23, kind: "ding" }
  ],
  build(stage, marks) {
    const first = opening(stage, "ink", [540, 1400]);
    const where = headline(first.layer, ["Which app was", "that list *in?*"], {
      size: 126,
      y: 296,
      color: C.cream,
      stroke: C.apricot
    });
    const tags = APPS.map(([name]) => {
      const node = el(first.layer, "abs", { left: 0, top: 0, width: 0, height: 0 });
      const card = el(
        node,
        "card mid",
        {
          left: -150,
          top: -72,
          width: 300,
          height: 144,
          font: "600 52px/1 var(--sans)",
          letterSpacing: "-0.025em"
        },
        name
      );
      card.style.setProperty("--print", C.apricot);
      return node;
    });
    const drawFirst = cup(first.layer);

    const g1 = ground(stage, "apricot");
    const once = headline(stage, ["Connect your", "apps *once.*"], { size: 142, y: 296 });
    const strings = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    strings.setAttribute("class", "abs");
    strings.style.cssText = "left:0;top:0;width:1080px;height:1920px;overflow:visible";
    stage.append(strings);
    const m = marks.connectors;
    const scale = 900 / m.size[0];
    const app = screen(stage, "connectors", {
      x: 60,
      y: 700,
      w: 900,
      h: m.size[1] * scale,
      natural: { w: m.size[0], h: m.size[1] },
      keys: [[0, 0, 1]]
    });
    app.node.style.setProperty("--print", C.ink);
    const done = m.spots.map(([x, y]) => {
      const node = el(app.marks, "abs", { left: x, top: y, width: 0, height: 0 });
      el(
        node,
        "mid",
        {
          position: "absolute",
          left: -46,
          top: -17,
          width: 104,
          height: 34,
          borderRadius: "11px",
          background: C.ink,
          color: "#fff",
          font: "600 15px/1 var(--sans)"
        },
        "Connected"
      );
      return node;
    });
    const threads = m.spots.map(() => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", C.ink);
      path.setAttribute("stroke-width", "6");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("pathLength", "1");
      strings.append(path);
      return path;
    });
    const drawSecond = cup(stage);
    const arrow = pointer(stage);

    const g2 = ground(stage, "paper");
    const all = headline(stage, ["Then ask them", "*all* at once."], {
      size: 126,
      y: 296,
      stroke: C.apricot
    });
    const wish = ask(stage, WISH, { y: 650, h: 160, size: 52 });
    const rows = FOUND.map(([, what, app], i) => {
      const node = el(stage, "abs", {
        left: 60,
        top: 852 + i * 134,
        transformOrigin: "414px 56px"
      });
      const card = el(node, "card", {
        left: 0,
        top: 0,
        width: 828,
        height: 112,
        padding: "0 26px 0 36px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        font: "600 48px/1 var(--sans)",
        letterSpacing: "-0.025em"
      });
      card.dataset.safe = what;
      card.style.setProperty("--print", C.apricot);
      card.innerHTML = `<span>${what}</span><span style="font-size:34px;padding:14px 22px;border-radius:16px;background:${C.apricot};border:3px solid ${C.ink}">${app}</span>`;
      return node;
    });
    const drawThird = cup(stage);

    const end = endCard(stage, { exit: "hold" });

    return (b) => {
      const w = wrap(b);
      // ---- one hop per beat, and it is never in there
      first.draw(b, 9);
      where(w, -1.2, 7);
      const at = hop(w, SEARCH, 190);
      const out = P(w, 7, 0.6, E.in);
      tags.forEach((node, i) => {
        const [, x, y, turn] = APPS[i];
        const inn = P(w, -1.7 + i * 0.07, 0.8, E.expo);
        const hit = SEARCH.reduce(
          (sum, [beat, sx, sy]) => sum + (sx === x && sy === y ? knock(w, beat, 1.4, 3) : 0),
          0
        );
        put(node, {
          x,
          y: y + 40 + (1 - inn) * 1500 + out * (1500 + i * 60) + hit * 26,
          r: turn + hit * 9 + Math.sin(w * 0.8 + i) * 1.2,
          o: inn > 0 && out < 1 ? 1 : 0
        });
      });
      const inn = P(w, -1.4, 0.8, E.expo);
      drawFirst({
        x: at.x,
        y: at.y - 26 + (1 - inn) * -1500 + out * 1700,
        size: 3.3,
        squash: at.squash,
        look: [Math.sin(w * 3.1) * 2.4, 2.4],
        blink: blinks(b, [1.5, 4.5]),
        steam: 0,
        heart: 0,
        time: b,
        o: inn > 0 && out < 1 ? 1 : 0
      });

      // ---- every click ties one app to the cup
      g1.open(540, 1300, b < 18.2 ? P(b, 7.5, 0.9, E.inOut) : 0);
      const second = b > 7.8 && b < 18;
      once(b, 8.1, 16.4);
      const fall = P(b, 16.5, 0.6, E.in);
      const rise = P(b, 8.4, 0.9, E.expo);
      const top = (1 - rise) * 1500 + fall * 1500;
      put(app.node, { y: top, o: second && fall < 1 ? 1 : 0 });
      offset(app.node, P(b, 9, 0.6, E.expo));
      app.draw(b);
      const tug = CLICKS.reduce((sum, t) => sum + knock(b, t + 0.45, 1.8, 4.5), 0);
      const foot = { x: 500, y: 1820 + (1 - P(b, 8.7, 0.8, E.expo)) * 700 + fall * 700 };
      show(strings, second && fall < 1);
      threads.forEach((path, i) => {
        const [x, y] = m.spots[i];
        const p = P(b, CLICKS[i] + 0.05, 0.4, E.out);
        const x0 = 60 + x * scale;
        const y0 = 700 + y * scale + top;
        const hum = knock(b, CLICKS[i] + 0.45, 2.4, 2.6) * 60 + knock(b, 15.5, 2.4, 2) * 40;
        const x1 = foot.x - 84 + [0, 2, 1, 3][i] * 56;
        const y1 = foot.y - 285;
        path.setAttribute(
          "d",
          `M${x0} ${y0} Q${(x0 + x1) / 2 + hum} ${Math.max(y0, y1) - 40 + Math.abs(hum) * 0.3} ${x1} ${y1}`
        );
        path.style.strokeDasharray = `${p} 1`;
        show(path, p > 0);
        put(done[i], { s: spring(b, CLICKS[i] + 0.1, 1.4, 5), o: b > CLICKS[i] + 0.1 ? 1 : 0 });
      });
      drawSecond({
        ...foot,
        size: 5.4,
        squash: tug * 0.2,
        lean: tug * 6,
        look: [0, -3],
        blink: blinks(b, [9.8, 12, 15.6]),
        time: b,
        heart: spring(b, 15.4),
        steam: 0.8 * P(b, 15.2, 0.6),
        print: C.white,
        o: second ? 1 : 0
      });
      const stops = [[CLICKS[0] - 0.9, 760, 700], ...CLICKS.map((t, i) => [t, ...m.spots[i]])];
      let k = stops.length - 1;
      while (k > 0 && b < stops[k][0] - 0.65) k--;
      const go = k === 0 ? 1 : P(b, stops[k][0] - 0.65, 0.55, E.inOut);
      const from = stops[Math.max(0, k - 1)];
      const press = CLICKS.reduce((sum, t) => sum + knock(b, t - 0.06, 1.8, 6), 0);
      put(arrow, {
        x: 60 + lerp(from[1], stops[k][1], go) * scale + P(b, 15, 0.7, E.inOut) * 260,
        y: 700 + lerp(from[2], stops[k][2], go) * scale + top + P(b, 15, 0.7, E.inOut) * 300,
        s: 1.25 - press * 0.3,
        o: b > 10 && fall < 1 && b < 18 ? 1 : 0
      });

      // ---- one question, three apps
      g2.lift(b < 27.6 ? P(b, 16.7, 0.8, E.inOut) : 0);
      show(g2.node, b > 16.7 && b < 27.6);
      all(b, 17.1, 26.1);
      wish(b, ASK);
      const drop = P(b, 26.2, 0.6, E.in);
      rows.forEach((node, i) => {
        const [t] = FOUND[i];
        const p = P(b, t - 0.45, 0.45, E.out);
        // Each line jumps out of the cup into its place in the list.
        put(node, {
          x: (1 - p) * 160,
          y: (1 - p) * (760 - i * 134) - Math.sin(p * Math.PI) * 150 + drop * 1500,
          r: (1 - p) * 24 + knock(b, t, 1.4, 4) * 2,
          s: 0.25 + 0.75 * p,
          o: p > 0 && drop < 1 ? 1 : 0
        });
      });
      const spit = FOUND.reduce((sum, [t]) => sum + knock(b, t - 0.5, 1.6, 4), 0);
      drawThird({
        x: 640,
        y: 1720 + (1 - P(b, 17.8, 0.8, E.expo)) * 900 + drop * 900,
        size: 5.6,
        squash: spit * 0.24 + knock(b, ASK.send, 1.5, 4) * 0.14,
        look: [-0.8, -3],
        blink: blinks(b, [18.7, 21, 24]),
        time: b,
        heart: spring(b, 23),
        o: b > 17.6 && drop < 1 ? 1 : 0
      });
      end(b);
    };
  }
};
