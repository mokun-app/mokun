// A train window with the country sliding by behind it.
import { C, el, seeded } from "./kit.js";

const LAND = 1500; // the landscape repeats after this many pixels
const SPEED = LAND / 12; // pixels a beat: three times round in one Short, so the loop has no seam

let made = 0;

/** The view from the window, wide enough to slide by one repeat. */
function landscape(parent, h) {
  const own = made++; // each window has its own height, so its shapes need their own ids
  const rnd = seeded(5);
  const band = (id, svg) => {
    const node = el(parent, "abs", { left: 0, top: 0, width: LAND * 2, height: h });
    node.innerHTML = `<svg width="${LAND * 2}" height="${h}" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"><defs><g id="${id}${own}">${svg}</g></defs><use href="#${id}${own}"/><use href="#${id}${own}" x="${LAND}"/></svg>`;
    return node;
  };
  const wave = (y, a) =>
    `M0 ${y} Q${LAND / 8} ${y - a} ${LAND / 4} ${y} T${LAND / 2} ${y} T${LAND * 0.75} ${y} T${LAND} ${y}`;
  const tree = (x, y, s) =>
    `<path d="M${x} ${y} v${-40 * s}" stroke-width="9"/><path d="M${x - 34 * s} ${y - 34 * s} L${x} ${y - 150 * s} L${x + 34 * s} ${y - 34 * s} Z" fill="${C.ink}"/>`;
  const trees = Array.from({ length: 9 }, (_, i) =>
    tree(60 + i * 165 + rnd() * 50, h - 92, 0.7 + rnd() * 0.5)
  ).join("");
  const house = (x) =>
    `<path d="M${x} ${h - 86} v-90 h120 v90 z" fill="#fff"/><path d="M${x - 16} ${h - 172} l76 -66 l76 66 z" fill="${C.coral}"/><path d="M${x + 44} ${h - 86} v-50 h34 v50" fill="${C.apricot}"/>`;
  const far = band("far", `<path d="${wave(h * 0.66, 120)} V${h} H0 Z" fill="${C.cream}" />`);
  const mid = band(
    "near",
    `<path d="${wave(h - 110, -50)} V${h + 20} H0 Z" fill="${C.coral}"/>${trees}${house(420)}${house(1130)}`
  );
  const poles = band(
    "poles",
    [0, 750]
      .map(
        (x) =>
          `<path d="M${x + 200} ${h + 10} V60 M${x + 150} 96 h100" stroke-width="16"/><path d="M${x + 156} 96 Q${x + 530} 190 ${x + 906} 96" fill="none" stroke-width="4"/>`
      )
      .join("")
  );
  return (b) => {
    const at = (rate) => -((((b * SPEED * rate) % LAND) + LAND) % LAND);
    far.style.transform = `translateX(${at(1)}px)`;
    mid.style.transform = `translateX(${at(3)}px)`;
    poles.style.transform = `translateX(${at(9)}px)`;
  };
}

/** A train window with the country behind it. */
export function trainWindow(parent, { x, y, w, h }) {
  const frame = el(parent, "abs", {
    left: x,
    top: y,
    width: w,
    height: h,
    border: `8px solid ${C.ink}`,
    borderRadius: "70px",
    background: C.apricot,
    overflow: "hidden",
    boxShadow: `inset 0 0 0 18px ${C.white}, inset 0 0 0 25px ${C.ink}`
  });
  const view = el(frame, "abs", {
    left: 25,
    top: 25,
    right: 25,
    bottom: 25,
    borderRadius: "40px",
    overflow: "hidden"
  });
  el(view, "abs", {
    left: w * 0.6,
    top: h * 0.12,
    width: 170,
    height: 170,
    borderRadius: "50%",
    background: C.paper,
    border: `6px solid ${C.ink}`
  });
  return { frame, roll: landscape(view, h - 66) };
}
