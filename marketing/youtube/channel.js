// The channel's banner and profile picture. The banner follows the store art: the name and what
// Mokun is on the left, the real app on the right with the cup sitting on its window.
import { cup, loadCup } from "./kit/cup.js";
import { C, el, grain } from "./kit/kit.js";

const HAND = "/marketing/mokun_website/assets/img/hand/";
const APP = "/docs/images/";
const STROKE = `<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5"/></svg>`;

const query = new URLSearchParams(location.search);
const stage = document.getElementById("stage");
await loadCup();
await document.fonts.ready;
document.documentElement.style.setProperty("--grain-paper", grain("255, 255, 255", 5200, 11));
el(stage, "ground ground--apricot");

if (query.has("avatar")) {
  stage.style.width = stage.style.height = "800px";
  cup(stage)({
    x: 372,
    y: 716,
    size: 7.9,
    time: 0,
    blink: 0,
    steam: 1,
    heart: 1,
    print: C.white,
    look: [0, 0],
    squash: 0,
    lean: 0,
    o: 1
  });
} else {
  el(
    stage,
    "abs",
    { left: 564, top: 556 },
    `<img src="${HAND}wordmark.svg" style="height:58px;display:block">`
  );
  el(
    stage,
    "title",
    { left: 560, top: 642 },
    `Your AI<br><span class="mark">workspace${STROKE}</span>`
  );
  // Only a television shows what lies below the middle strip.
  const window_ = (name, at) =>
    el(stage, "window", at, `<img src="${APP}${name}.webp" style="width:100%;display:block">`);
  window_("design-light", { left: 150, top: 1046, width: 960, transform: "rotate(-5deg)" });
  window_("chat-light", { left: 1230, top: 716, width: 1240 });
  el(
    stage,
    "abs",
    { left: 1500, top: 512 },
    `<img src="${HAND}cup.svg" style="width:228px;display:block">`
  );
}
await Promise.all([...document.images].map((n) => n.decode()));
document.body.dataset.ready = "";
