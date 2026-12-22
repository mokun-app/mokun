// The channel's banner and profile picture. The banner is the coffee shelf: Mokun and its name on
// the middle board, which is all a phone and a browser show, and the 24 sub-agents around it.
import { cup, loadCup } from "./kit/cup.js";
import { C, el, grain } from "./kit/kit.js";

const HAND = "/marketing/mokun_website/assets/img/hand/sub-";
const SHELVES = [
  {
    y: 432,
    x: [140, 390, 650, 900, 1160, 1420, 1670, 1930, 2190, 2430],
    ids: [
      "espresso",
      "mazagran",
      "cappuccino",
      "cortado",
      "latte",
      "freddo",
      "romano",
      "americano",
      "galao",
      "ristretto"
    ]
  },
  { y: 902, x: [130, 356, 2206, 2424], ids: ["lungo", "bombon", "macchiato", "frappe"] },
  {
    y: 1392,
    x: [110, 405, 680, 925, 1235, 1490, 1715, 1965, 2200, 2440],
    ids: [
      "dalgona",
      "breve",
      "espressino",
      "corretto",
      "doppio",
      "marocchino",
      "cafezinho",
      "affogato",
      "cortadito",
      "piccolo"
    ]
  }
];

const query = new URLSearchParams(location.search);
const stage = document.getElementById("stage");
await loadCup();
await document.fonts.ready;
document.documentElement.style.setProperty("--grain-paper", grain("255, 255, 255", 5200, 11));
el(stage, "ground ground--apricot");

if (query.has("avatar")) {
  stage.style.width = stage.style.height = "800px";
  cup(stage)({
    x: 366,
    y: 636,
    size: 8.2,
    time: 0,
    blink: 0,
    steam: 0,
    heart: 0,
    print: C.white,
    look: [0, 0],
    squash: 0,
    lean: 0,
    o: 1
  });
} else {
  for (const { y, x, ids } of SHELVES) {
    el(stage, "shelf", { top: y });
    ids.forEach((id, i) => {
      const n = el(
        stage,
        "abs",
        { left: x[i] - 210, top: y - 420 * 0.815, width: 420, height: 420 },
        `<img src="${HAND}${id}.svg" width="420" height="420">`
      );
      n.dataset.id = id;
    });
  }
  cup(stage)({
    x: 730,
    y: 903,
    size: 4.8,
    time: 0.4,
    blink: 0,
    steam: 1,
    heart: 0,
    print: C.white,
    look: [1.4, 0],
    squash: 0,
    lean: 0,
    o: 1
  });
  el(
    stage,
    "abs",
    { left: 985, top: 566, width: 610 },
    `<img src="/marketing/promo-video/brand/wordmark.svg" style="width:100%;display:block">`
  );
  el(
    stage,
    "line",
    { left: 992, top: 776 },
    `Built for <i>local</i> models. Works with any model.`
  );
}
await Promise.all([...document.images].map((n) => n.decode()));
document.body.dataset.ready = "";
