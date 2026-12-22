// One still per Short that says what you get from it: a few big words and the result as a picture.
// Everything stays between y 285 and 1635, the 4:5 middle that is left when a preview is cut.
import { cup, loadCup } from "./kit/cup.js";
import { C, el, grain, ground, headline, put, receipt, screen, show } from "./kit/kit.js";
import { answer, cat, handset, said, step } from "./kit/phone.js";
import { quiz } from "./shorts/build.js";
import { CREW, HAND } from "./shorts/crew.js";
import { slide } from "./shorts/design.js";
import { laptopSvg } from "./shorts/local.js";
import { flap } from "./shorts/monday.js";
import { ROWS, SHOPS } from "./shorts/receipts.js";
import { DOUGH, glove } from "./shorts/talk.js";

const stage = document.getElementById("stage");
const LATE = 99; // a beat after every entrance

const title = (lines, size, dark = false) =>
  headline(stage, lines, {
    size,
    x: 66,
    y: 318,
    color: dark ? C.cream : C.ink,
    stroke: dark ? C.apricot : C.ink
  })(LATE, 0);
const mokun = (x, y, size, more = {}) => cup(stage)({ x, y, size, print: C.white, ...more });
const at = (x, y, r = 0, s = 1) => {
  const node = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 });
  put(node, { x, y, r, s });
  return node;
};
/** A card with text, `print` its second colour. */
function card(parent, css, html, print = C.ink) {
  const node = el(
    parent,
    "card",
    {
      display: "flex",
      alignItems: "center",
      letterSpacing: "-0.025em",
      whiteSpace: "nowrap",
      ...css
    },
    html
  );
  node.style.setProperty("--print", print);
  return node;
}
const tick = (size = 84) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 84 84" style="flex:none"><circle cx="42" cy="42" r="38" fill="${C.apricot}" stroke="${C.ink}" stroke-width="6"/><path d="M25 44 L38 56 L60 30" fill="none" stroke="${C.ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const THUMBS = {
  design() {
    ground(stage, "paper");
    title(["Ugly slides,", "*fixed.*"], 182);
    const plain = slide(at(70, 770, -7, 0.8), 0);
    const nice = slide(at(48, 1010, 2, 1.12), 0);
    for (const part of ["ground", "picture", "words", "letters"]) show(plain.piece(part), false);
    show(nice.piece("plain"), false);
    nice.piece("words").style.color = "transparent";
    nice.piece("words").lastElementChild.style.color = "#f3ead7";
    nice.style.setProperty("--print", C.apricot);
    mokun(880, 1000, 3.7, { print: C.apricot });
  },
  talk() {
    ground(stage, "apricot");
    title(["Ask it", "*out loud.*"], 206);
    el(stage, "abs", {
      left: -20,
      top: 1500,
      width: 1120,
      height: 440,
      background: C.cream,
      borderTop: `8px solid ${C.ink}`
    });
    const say = { font: "600 62px/1.14 var(--sans)", padding: "0 44px" };
    card(
      stage,
      { ...say, left: 60, top: 780, width: 700, height: 196 },
      "How long does<br>the dough rest?"
    );
    card(
      stage,
      { ...say, left: 330, top: 1006, width: 540, height: 130, background: C.ink, color: C.cream },
      "About an hour.",
      C.white
    );
    at(540, 1590).innerHTML = DOUGH;
    for (const side of [-1, 1])
      at(540 + side * 190, side < 0 ? 1440 : 1390, side * 52).innerHTML =
        `<div style="transform:scaleX(${side})">${glove(C.white)}</div>`;
  },
  whiteboard(marks) {
    ground(stage, "ink");
    title(["Plan a party", "*on a board.*"], 166, true);
    const [w, h] = marks.board.size;
    const view = screen(stage, "board", {
      x: 60,
      y: 830,
      w: 950,
      h: 790,
      natural: { w, h },
      keys: [[0, 760, 1.22, 850]]
    });
    view.draw(0);
    view.node.style.setProperty("--print", C.apricot);
    mokun(905, 840, 2.7, { print: C.apricot, steam: 0 });
  },
  receipts() {
    ground(stage, "paper");
    title(["52 receipts,", "*one sheet.*"], 178);
    SHOPS.slice(0, 5).forEach(([shop, sum], i) => {
      const node = at(150 + i * 118, 900 + Math.abs(i - 2) * 26, (i - 2) * 11);
      receipt(node, { shop, sum, w: 220, h: 330, seed: i + 3 });
    });
    const rows = ROWS.map(
      ([name, , sum]) =>
        `<div style="display:flex;justify-content:space-between;font:500 50px/82px var(--sans);border-bottom:4px solid ${C.rule}"><span>${name}</span><span>${sum}</span></div>`
    ).join("");
    const sheet = card(
      stage,
      { left: 60, top: 1030, width: 950, height: 580, padding: "0 48px" },
      "",
      C.apricot
    );
    sheet.innerHTML = `<div style="width:100%">${rows}<div style="display:flex;justify-content:space-between;align-items:center;font:700 80px/136px var(--sans);letter-spacing:-0.035em"><span>Total</span><span>€2,252.35</span></div></div>`;
    mokun(850, 1040, 3.9, { print: C.apricot });
  },
  build() {
    ground(stage, "apricot");
    title(["Make an app,", "*no code.*"], 160);
    const app = quiz(at(60, 990, 0, 1.15));
    app.window.style.setProperty("--print", C.ink);
    app.answers[2].style.background = C.apricot;
    app.answers[2].textContent = "Saturn ✓";
    app.face.textContent = "20";
    mokun(850, 1000, 3.9);
  },
  connect() {
    ground(stage, "ink");
    title(["Search all", "*your apps.*"], 192, true);
    const apps = [
      ["Notion", 214, 1130, -4],
      ["Dropbox", 542, 1110, 2],
      ["Todoist", 868, 1134, 4],
      ["Trello", 214, 1306, 3],
      ["Canva", 868, 1310, -3]
    ];
    const lines = apps
      .map(([, x, y]) => `<path d="M540 860 Q${(540 + x) / 2} ${y - 60} ${x} ${y}"/>`)
      .join("");
    el(
      stage,
      "fill",
      {},
      `<svg width="1080" height="1920" fill="none" stroke="${C.apricot}" stroke-width="9">${lines}</svg>`
    );
    card(
      stage,
      {
        left: 60,
        top: 800,
        width: 950,
        height: 160,
        borderRadius: "80px",
        gap: 34,
        padding: "0 50px",
        font: "600 66px/1 var(--sans)"
      },
      `<svg width="86" height="86" viewBox="0 0 86 86" fill="none" stroke="${C.ink}" stroke-width="11" stroke-linecap="round"><circle cx="35" cy="35" r="26"/><path d="M55 55 L78 78"/></svg>What is due this week?`,
      C.apricot
    );
    for (const [name, x, y, r] of apps)
      card(
        at(x, y, r),
        {
          left: -150,
          top: -68,
          width: 300,
          height: 136,
          justifyContent: "center",
          font: "650 60px/1 var(--sans)"
        },
        name,
        C.apricot
      );
    mokun(520, 1625, 5, { print: C.apricot });
  },
  skills() {
    ground(stage, "apricot");
    title(["Teach your", "AI *once.*"], 194);
    const recipe = at(60, 800, -2);
    card(
      recipe,
      {
        left: 0,
        top: 0,
        width: 950,
        height: 500,
        display: "block",
        padding: "40px 54px",
        font: "500 66px/104px var(--sans)"
      },
      `<div style="font:400 88px/1 var(--serif);padding-bottom:26px;border-bottom:6px solid ${C.ink};margin-bottom:14px">Our newsletter</div>Keep it short.<br>No jargon.<br>`
    );
    el(
      recipe,
      "abs mid",
      {
        left: 470,
        top: 356,
        width: 450,
        height: 156,
        transform: "rotate(-7deg)",
        border: `11px solid ${C.coral}`,
        borderRadius: "26px",
        background: C.white,
        color: C.coral,
        font: "700 72px/1 var(--sans)"
      },
      "NEW SKILL"
    );
    card(
      stage,
      {
        left: 60,
        top: 1420,
        width: 560,
        height: 150,
        borderRadius: "40px",
        justifyContent: "center",
        background: C.ink,
        color: C.cream,
        font: "600 80px/1 var(--sans)"
      },
      "/newsletter",
      C.white
    );
    mokun(830, 1625, 4.4, { steam: 0 });
  },
  monday() {
    ground(stage, "ink");
    title(["Done while", "*you sleep.*"], 190, true);
    const clock = at(74, 800, 0, 1.2);
    for (const [x, digit] of [
      [0, "8"],
      [330, "0"],
      [548, "0"]
    ])
      flap(clock, x, digit, digit)(LATE, 0);
    el(
      clock,
      "abs",
      {
        left: 220,
        top: 0,
        width: 98,
        height: 280,
        font: "400 250px/230px var(--serif)",
        textAlign: "center",
        color: C.cream
      },
      ":"
    );
    const row = {
      left: 60,
      width: 590,
      height: 150,
      padding: "0 34px",
      gap: 24,
      font: "600 54px/1 var(--sans)"
    };
    card(stage, { ...row, top: 1212 }, `${tick()}Orders checked`, C.apricot);
    card(stage, { ...row, top: 1412 }, `${tick()}Stock counted`, C.apricot);
    mokun(850, 1590, 4.6, { print: C.apricot });
  },
  crew() {
    ground(stage, "paper");
    title(["4 agents,", "*1 job.*"], 204);
    CREW.forEach(([id, , job], i) => {
      const [first, ...rest] = job.split(" ");
      const dark = i % 3 ? C.apricot : C.white;
      card(
        stage,
        {
          left: 60 + (i % 2) * 486,
          top: 810 + Math.floor(i / 2) * 408,
          width: 462,
          height: 384,
          display: "block",
          background: dark
        },
        `<img class="abs" src="${HAND}${id}.svg" width="330" height="330" style="left:66px;top:-46px"><div class="abs" style="left:0;right:0;bottom:30px;text-align:center;font:650 50px/1 var(--sans)">${first} ${rest.join(" ")}</div>`,
        i % 3 ? C.ink : C.apricot
      );
    });
    mokun(870, 820, 3.7, { print: C.apricot });
  },
  local() {
    ground(stage, "apricot");
    title(["Your local AI", "*gets to work.*"], 170);
    at(74, 800, 0, 1.32).innerHTML = laptopSvg(C.ink);
    mokun(520, 1326, 5.6, { print: C.apricot });
    ["LM Studio", "Ollama", "llama.cpp"].forEach((name, i) =>
      card(
        stage,
        {
          left: [60, 400, 704][i],
          top: 1496,
          width: [318, 282, 318][i],
          height: 122,
          justifyContent: "center",
          font: "650 56px/1 var(--sans)"
        },
        name
      )
    );
  },
  code() {
    ground(stage, "ink");
    title(["Finds the bug,", "*fixes it.*"], 152, true);
    const line = (sign, text, color, more = "") =>
      `<div style="margin:0 -44px;padding:0 44px;background:${color};${more}"><b style="display:inline-block;width:64px">${sign}</b>${text}</div>`;
    const file = card(
      stage,
      {
        left: 60,
        top: 820,
        width: 950,
        height: 470,
        display: "block",
        overflow: "hidden",
        padding: "0 44px",
        font: "500 50px/104px var(--mono)",
        letterSpacing: "-0.05em",
        whiteSpace: "pre"
      },
      "",
      C.apricot
    );
    file.innerHTML = `<div style="margin:0 -44px;height:84px;padding-left:44px;background:${C.apricot};border-bottom:5px solid ${C.ink};font:650 44px/80px var(--sans);letter-spacing:-0.02em">Checkout</div><div style="height:22px"></div>${line(" ", "formatPrice(cents) {", "none")}${line("−", "n.replace(/(?&lt;=\\d)/g)", "#f6b9ac", "text-decoration:line-through;text-decoration-thickness:7px")}${line("+", "euro.format(cents)", "#c9e6d3")}`;
    card(
      stage,
      {
        left: 60,
        top: 1400,
        width: 560,
        height: 170,
        padding: "0 40px",
        gap: 32,
        font: "650 62px/1 var(--sans)"
      },
      `${tick(100)}9 tests pass`,
      C.apricot
    );
    mokun(840, 1625, 4.6, { print: C.apricot, steam: 0, heart: 0 });
  },
  phone() {
    ground(stage, "apricot");
    title(["Your AI,", "*on your phone.*"], 164);
    const phone = handset(stage, C.ink);
    put(phone.node, { x: 82, y: 740, s: 1.06 });
    said(phone.view, "Sort my Downloads folder.<br>It’s chaos.");
    step(phone.view, "✓", "Worked 48s");
    answer(phone.view, 336, "Done. All 214 files are sorted.").style.fontSize = "66px";
    const sleeper = cat(stage, C.white);
    put(sleeper, { x: 560, y: 1610, s: 1.08 });
    mokun(815, 1306, 3.1, { steam: 0 });
  }
};

await loadCup();
await document.fonts.ready;
const root = document.documentElement.style;
root.setProperty("--grain-ink", grain("31, 20, 16", 3400, 7));
root.setProperty("--grain-paper", grain("255, 255, 255", 5200, 11));
const marks = await (await fetch("captures/marks.json")).json();
THUMBS[new URLSearchParams(location.search).get("id")](marks);
await Promise.all([...document.images].map((n) => n.decode()));
document.body.dataset.ready = "";
