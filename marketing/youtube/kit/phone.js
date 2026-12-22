// The phone app as a drawing: a handset of no particular make with the app's chat in it, and the
// cat that sleeps in front of it. Both phone apps show the same words, so neither is meant.
import { C, el } from "./kit.js";

const GREY = "#f0eeec"; // the app's own bubble

/** The cat, curled up, standing on its middle; `print` is its second colour. */
const catSvg = (print) => {
  const body =
    "M-356 0 Q-404 -120 -306 -226 Q-190 -336 20 -334 Q246 -332 334 -212 Q404 -110 352 0 Q0 26 -356 0 Z";
  return `<svg width="800" height="400" viewBox="-400 -350 800 400" style="position:absolute;left:-400px;top:-350px;overflow:visible" fill="${C.ink}" stroke-linejoin="round" stroke-linecap="round">
    <path d="${body}" transform="translate(18 18)" fill="${print}"/>
    <g class="breath" style="transform-origin:0 0"><path d="${body}"/><path d="M118 -70 Q112 -204 250 -232" fill="none" stroke="${C.cream}" stroke-width="7"/></g>
    <path d="M326 -74 Q300 -4 130 -18 Q40 -26 -20 -30" fill="none" stroke="${C.cream}" stroke-width="86"/>
    <path d="M340 -90 Q310 -4 130 -18 Q40 -26 -20 -30" fill="none" stroke="${C.ink}" stroke-width="72"/>
    <g class="head" style="transform-origin:-190px 0"><path d="M-326 -92 Q-332 -150 -304 -186 L-318 -268 L-240 -216 Q-190 -230 -140 -216 L-62 -268 L-76 -186 Q-48 -150 -54 -92 Q-66 12 -190 14 Q-314 12 -326 -92 Z" stroke="${C.cream}" stroke-width="7"/>
      <path d="M-298 -206 L-303 -240 L-268 -216 Z M-82 -206 L-77 -240 L-112 -216 Z" fill="${C.coral}"/>
      <g fill="none" stroke="${C.cream}" stroke-width="8"><path d="M-274 -98 q26 24 52 0 M-158 -98 q26 24 52 0"/><path d="M-190 -52 q-14 18 -30 5 M-190 -52 q14 18 30 5 M-318 -58 l-52 -8 M-316 -36 l-50 8 M-62 -58 l52 -8 M-64 -36 l50 8" stroke-width="6"/></g>
      <path d="M-204 -70 h28 l-14 15 z" fill="${C.coral}"/><g fill="#f29989"><ellipse cx="-262" cy="-58" rx="19" ry="11"/><ellipse cx="-118" cy="-58" rx="19" ry="11"/></g></g></svg>`;
};
export function cat(parent, print) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 }, catSvg(print));
  const breath = node.querySelector(".breath");
  const head = node.querySelector(".head");
  return Object.assign(node, {
    sleep(b) {
      const air = Math.sin((b * Math.PI) / 2); // one breath in four beats, so it fits the loop
      breath.style.transform = `scale(1, ${1 + air * 0.028})`;
      head.style.transform = `translateY(${air * -3}px) rotate(${air * 0.7}deg)`;
    }
  });
}

/** A phone of no particular make: 700 × 1330, with the app's bar on top. */
export function handset(parent, print) {
  const node = el(parent, "card", {
    left: 0,
    top: 0,
    width: 700,
    height: 1330,
    borderWidth: "12px",
    borderRadius: "84px",
    background: "#fcfbfa"
  });
  node.style.setProperty("--print", print);
  const view = el(node, "fill", { overflow: "hidden", borderRadius: "70px" });
  const icon = (x, path) =>
    `<svg class="abs" style="left:${x}px;top:24px" width="76" height="76" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><circle cx="38" cy="38" r="35" fill="#fff" stroke="${C.rule}" stroke-width="3"/>${path}</svg>`;
  view.innerHTML =
    icon(30, `<path d="M23 28 H53 M23 38 H53 M23 48 H53"/>`) +
    icon(
      570,
      `<path d="M38 24 H30 Q24 24 24 30 V48 Q24 54 30 54 H46 Q52 54 52 48 V40 M36 41 L52 23"/>`
    );
  return { node, view };
}

/** What you wrote, in the app's bubble. */
export const said = (view, html) =>
  el(
    view,
    "abs",
    {
      right: 30,
      top: 116,
      padding: "20px 30px 22px",
      borderRadius: "34px 34px 8px 34px",
      background: GREY,
      font: "500 42px/1.24 var(--sans)",
      letterSpacing: "-0.02em",
      whiteSpace: "nowrap",
      transformOrigin: "100% 100%"
    },
    html
  );

/** The quiet line that says what the agent is doing or did. */
export const step = (view, mark, text) =>
  el(
    view,
    "abs",
    {
      left: 36,
      top: 270,
      display: "block",
      font: "500 36px/50px var(--sans)",
      letterSpacing: "-0.015em",
      color: C.ink2,
      whiteSpace: "nowrap"
    },
    `<span style="display:inline-block;width:46px">${mark}</span>${text}`
  );

/** The agent's answer, in its serif. */
export const answer = (view, top, html) =>
  el(
    view,
    "abs",
    { left: 36, top, width: 620, font: "400 50px/1.26 var(--serif)", letterSpacing: "-0.012em" },
    html
  );

/** The approval card, worded as the runtime words it for every client. */
export function approval(view) {
  const card = el(view, "abs", {
    left: 24,
    top: 336,
    width: 628,
    height: 282,
    border: `4px solid ${C.ink}`,
    borderRadius: "30px",
    background: "#fff",
    padding: "26px 30px",
    font: "500 38px/1.2 var(--sans)",
    letterSpacing: "-0.02em"
  });
  const button = (css, text) =>
    `<div class="abs mid" style="bottom:26px;height:88px;border-radius:44px;font-weight:650;${css}">${text}</div>`;
  card.innerHTML = `<div style="font-weight:680;font-size:42px">Approval needed</div><div style="margin-top:12px;color:${C.ink2}">Move 214 files into 3 folders</div>${button(`left:30px;width:200px;background:${GREY}`, "Deny")}${button(`right:30px;width:330px;background:${C.apricot}`, "Allow")}`;
  return { card, allow: card.lastElementChild };
}

/** Blank keys: enough to read as a keyboard, and nobody's in particular. */
export function keyboard(view) {
  const board = el(view, "abs", {
    left: 0,
    top: 540,
    width: 676,
    height: 780,
    background: GREY,
    borderTop: `3px solid ${C.rule}`
  });
  const keys = [10, 9, 7].flatMap((n, row) =>
    Array.from({ length: n }, (_, i) =>
      el(board, "abs", {
        left: 338 - n * 33 + i * 66 + 4,
        top: 24 + row * 104,
        width: 58,
        height: 88,
        borderRadius: "13px",
        background: "#fff",
        border: `3px solid ${C.rule}`
      })
    )
  );
  el(board, "abs", {
    left: 150,
    top: 336,
    width: 376,
    height: 88,
    borderRadius: "13px",
    background: "#fff",
    border: `3px solid ${C.rule}`
  });
  return { board, keys };
}
