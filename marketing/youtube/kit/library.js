// The drawn things of the browser Short: library books, a browser window, the page of the
// extension that asks for a tab, and an open book.
import { C, el } from "./kit.js";

export const BOOKS = [
  "Bread for Beginners",
  "The Night Ferry",
  "Knots and Sails",
  "My First Telescope",
  "Soup, Mostly"
];
const COVERS = ["#fff", C.coral, C.cream, C.ink, C.apricot];

/** A closed book lying down, its spine to us; 700 × 118 around its bottom middle. */
export function spine(parent, i, print) {
  const dark = COVERS[i] === C.ink;
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  const face = el(
    node,
    "card",
    {
      left: -350 + (i % 3) * 14,
      top: -118,
      width: 700 - (i % 3) * 42,
      height: 118,
      borderRadius: "16px",
      background: COVERS[i],
      color: dark ? C.cream : C.ink,
      font: "400 60px/106px var(--serif)",
      letterSpacing: "-0.02em",
      textAlign: "center",
      whiteSpace: "nowrap"
    },
    BOOKS[i]
  );
  face.style.setProperty("--print", print);
  for (const side of ["left", "right"])
    el(face, "abs", {
      [side]: 26,
      top: 0,
      width: 12,
      height: 110,
      background: dark ? C.apricot : C.ink
    });
  return node;
}

/** A browser window, 828 wide, on the library's page. `row(i, p)`: book i is renewed, p 0..1. */
export function libraryWindow(parent, print) {
  const node = el(parent, "card", {
    left: 0,
    top: 0,
    width: 828,
    height: 640,
    borderRadius: "28px",
    background: "#fff",
    letterSpacing: "-0.025em",
    whiteSpace: "nowrap",
    overflow: "visible"
  });
  node.style.setProperty("--print", print);
  node.innerHTML = `<div class="abs" style="left:0;top:0;width:820px;height:104px;background:${C.rule};border-bottom:4px solid ${C.ink};border-radius:24px 24px 0 0"></div>
    <div class="abs" style="left:26px;top:24px;height:58px;padding:0 22px;border-radius:14px;background:${C.apricot};border:4px solid ${C.ink};font:700 38px/48px var(--sans)">Mokun</div>
    <div class="abs" style="left:200px;top:20px;width:360px;height:88px;background:#fff;border:4px solid ${C.ink};border-bottom:0;border-radius:18px 18px 0 0;padding-left:28px;font:600 40px/76px var(--sans)">City Library</div>`;
  const rows = BOOKS.map((name, i) => {
    const row = el(node, "abs", {
      left: 0,
      top: 108 + i * 104,
      width: 820,
      height: 104,
      borderTop: i ? `3px solid ${C.rule}` : "0",
      font: "600 43px/100px var(--sans)"
    });
    el(row, "abs", { left: 32, top: 0 }, name);
    const button = el(
      row,
      "abs",
      {
        right: 28,
        top: 16,
        width: 196,
        height: 72,
        border: `4px solid ${C.ink}`,
        borderRadius: "18px",
        background: C.apricot,
        font: "700 40px/62px var(--sans)",
        textAlign: "center"
      },
      "Renew"
    );
    const done = el(
      row,
      "abs",
      { right: 34, top: 0, color: "#2f7d4f", fontWeight: "700" },
      "✓ 15 Jan"
    );
    return { button, done };
  });
  return Object.assign(node, {
    row(i, p) {
      const { button, done } = rows[i];
      button.style.opacity = String(p > 0 ? 0 : 1);
      done.style.opacity = String(p);
      done.style.transform = `translateX(${(1 - p) * 24}px)`;
    }
  });
}

/** The extension's page: tabs to tick and the button that allows it. */
export function connectPage(parent, print) {
  const node = el(parent, "card", {
    left: 0,
    top: 0,
    width: 828,
    height: 470,
    borderRadius: "30px",
    background: "#fff",
    font: "600 48px/1 var(--sans)",
    letterSpacing: "-0.025em",
    whiteSpace: "nowrap"
  });
  node.style.setProperty("--print", print);
  el(node, "abs", { left: 40, top: 36, font: "700 44px/1 var(--sans)" }, "Mokun wants to connect.");
  const ticks = ["City Library", "Weather", "Recipes"].map((name, i) => {
    const row = el(node, "abs", { left: 40, top: 112 + i * 76, height: 76, width: 460 });
    const box = el(row, "abs", {
      left: 0,
      top: 10,
      width: 52,
      height: 52,
      border: `5px solid ${C.ink}`,
      borderRadius: "14px"
    });
    box.innerHTML = `<svg width="42" height="42" viewBox="0 0 42 42" style="opacity:0"><path d="M9 22 L18 31 L33 11" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    el(row, "abs", { left: 80, top: 13 }, name);
    return box;
  });
  const allow = el(
    node,
    "abs",
    {
      right: 40,
      top: 346,
      width: 250,
      height: 88,
      border: `4px solid ${C.ink}`,
      borderRadius: "22px",
      background: C.apricot,
      font: "700 48px/78px var(--sans)",
      textAlign: "center"
    },
    "Allow"
  );
  return Object.assign(node, {
    tick(on) {
      ticks[0].style.background = on ? C.apricot : "#fff";
      ticks[0].firstElementChild.style.opacity = on ? "1" : "0";
    },
    press(p) {
      allow.style.transform = `scale(${1 - p * 0.12})`;
    }
  });
}

/** An open book held up in front of somebody, 520 wide, around its bottom middle. */
export function openBook(parent, print) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  const cover =
    "M0 0 Q-120 -44 -270 -14 V-250 Q-120 -280 0 -236 Q120 -280 270 -250 V-14 Q120 -44 0 0 Z";
  node.innerHTML = `<svg width="1" height="1" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"><path d="${cover}" transform="translate(14 14)" fill="${print}"/><path d="${cover}" fill="${C.coral}"/><path d="M0 0 V-236" /><path d="M-216 -196 Q-130 -214 -54 -190 M-216 -150 Q-160 -162 -110 -154" fill="none" stroke="${C.cream}" stroke-width="12"/><path d="M54 -190 Q130 -214 216 -196" fill="none" stroke="${C.cream}" stroke-width="12"/></svg>`;
  return node;
}
