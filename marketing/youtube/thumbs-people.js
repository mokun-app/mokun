// The thumbnails from number 12 on; thumbs.js holds the ones before.
import { C, ground, put } from "./kit/kit.js";
import { bill, lens, stamp } from "./kit/guard.js";
import { answer, cat, handset, said, step } from "./kit/phone.js";
import { libraryWindow } from "./kit/library.js";
import { modelBox } from "./kit/models.js";
import { pointer } from "./kit/props.js";
import { trainWindow } from "./kit/train-window.js";
import { laptopSvg } from "./shorts/local.js";
import { FACTS, folder, grandma, note } from "./shorts/memory.js";
import { at, card, mokun, stage, tick, title } from "./thumb-kit.js";

export const PEOPLE = {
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
  },
  memory() {
    ground(stage, "paper");
    title(["An AI that", "*remembers.*"], 180);
    const trip = folder(stage, "Family trip", 500, C.ink);
    put(trip, { x: 112, y: 780, s: 1.12 });
    FACTS.slice(0, 2).forEach((text, i) => {
      note(trip, text, 170 + i * 142).style.fontSize = "56px";
    });
    const granny = grandma(stage, C.apricot);
    granny.face(1);
    put(granny, { x: 270, y: 1630, s: 0.94 });
    mokun(720, 1625, 4.4, { print: C.apricot, steam: 0 });
  },
  train() {
    ground(stage, "ink");
    title(["Code from", "*your phone.*"], 184, true);
    trainWindow(stage, { x: 40, y: 790, w: 1000, h: 840 }).roll(5.2);
    const phone = handset(stage, C.apricot);
    put(phone.node, { x: 90, y: 750, s: 0.98 });
    said(phone.view, "The form takes 31 February.<br>Fix it and test it.");
    answer(phone.view, 284, "Fixed. 31 February is refused now.").style.fontSize = "66px";
    card(
      stage,
      {
        left: 150,
        top: 1400,
        width: 540,
        height: 150,
        padding: "0 34px",
        gap: 26,
        font: "650 60px/1 var(--sans)"
      },
      `${tick(90)}12 tests pass`
    );
    mokun(880, 1625, 4, { print: C.apricot, steam: 0 });
  },
  security() {
    ground(stage, "ink");
    title(["Hidden orders", "*for your AI.*"], 152, true);
    put(bill(stage, 800, C.apricot), { x: 90, y: 780, r: -3 });
    put(lens(stage, 268, C.apricot), { x: 610, y: 1180 });
    put(stamp(stage, "BLOCKED", 600, 108), { x: 400, y: 1520, r: -7 });
    mokun(890, 1625, 3.7, { print: C.apricot, steam: 0, heart: 0 });
  },
  browser() {
    ground(stage, "apricot");
    title(["It uses", "*your browser.*"], 170);
    const page = libraryWindow(stage, C.ink);
    put(page, { x: 96, y: 780, s: 1.07 });
    page.style.transformOrigin = "0 0";
    [1, 1, 1, 0, 0].forEach((done, i) => page.row(i, done));
    put(pointer(stage), { x: 800, y: 1330, s: 1.5 });
    mokun(250, 1632, 2.8, { print: C.white, steam: 0, heart: 0 });
  },
  engine() {
    ground(stage, "ink");
    title(["Local AI,", "*built in.*"], 196, true);
    const lid = at(60, 800, 0, 1.36);
    lid.innerHTML = laptopSvg(C.apricot);
    const box = modelBox(stage, {
      w: 560,
      h: 290,
      size: "14 GB",
      note: "Fits well",
      fill: C.apricot,
      print: C.ink
    });
    put(box, { x: 536, y: 1270, r: -4 });
    mokun(880, 1625, 4, { print: C.apricot, steam: 0 });
  }
};
