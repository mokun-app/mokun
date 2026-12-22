// What every thumbnail is made of: the stage, its big words, the cup and a card with text.
import { cup } from "./kit/cup.js";
import { C, el, headline, put } from "./kit/kit.js";

export const stage = document.getElementById("stage");
export const LATE = 99; // a beat after every entrance

export const title = (lines, size, dark = false) =>
  headline(stage, lines, {
    size,
    x: 66,
    y: 318,
    color: dark ? C.cream : C.ink,
    stroke: dark ? C.apricot : C.ink
  })(LATE, 0);
export const mokun = (x, y, size, more = {}) => cup(stage)({ x, y, size, print: C.white, ...more });
export const at = (x, y, r = 0, s = 1) => {
  const node = el(stage, "abs", { left: 0, top: 0, width: 0, height: 0 });
  put(node, { x, y, r, s });
  return node;
};
/** A card with text, `print` its second colour. */
export function card(parent, css, html, print = C.ink) {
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
export const tick = (size = 84) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 84 84" style="flex:none"><circle cx="42" cy="42" r="38" fill="${C.apricot}" stroke="${C.ink}" stroke-width="6"/><path d="M25 44 L38 56 L60 30" fill="none" stroke="${C.ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
