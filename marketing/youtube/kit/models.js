// The drawn things of the engine Short: loose notes, boxes with models in them and the memory
// they have to fit into.
import { C, el } from "./kit.js";

/** A note with a word on it, around its own middle. */
export function scrap(parent, text, w, fill, print) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  const face = el(
    node,
    "card",
    {
      left: -w / 2,
      top: -62,
      width: w,
      height: 124,
      background: fill,
      color: fill === C.ink ? C.cream : C.ink,
      borderRadius: "16px",
      font: "600 54px/112px var(--sans)",
      letterSpacing: "-0.03em",
      textAlign: "center",
      whiteSpace: "nowrap"
    },
    text
  );
  face.style.setProperty("--print", print);
  face.dataset.safe = text;
  return node;
}

/** A model in its box, around its bottom middle. */
export function modelBox(parent, { w, h, size, note, fill, print }) {
  const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
  const face = el(
    node,
    "card mid",
    {
      left: -w / 2,
      top: -h,
      width: w,
      height: h,
      background: fill,
      borderRadius: "18px",
      textAlign: "center",
      whiteSpace: "nowrap"
    },
    `<div><div style="font:400 100px/1 var(--serif);letter-spacing:-0.03em">${size}</div><div style="font:700 46px/1 var(--sans);letter-spacing:-0.02em;margin-top:12px">${note}</div></div>`
  );
  face.style.setProperty("--print", print);
  return node;
}

/** The free memory of a computer: an open crate, 640 wide inside. `front` lies over the boxes. */
export function memory(parent, print) {
  const make = (body) => {
    const node = el(parent, "abs", { left: 0, top: 0, width: 0, height: 0 });
    node.innerHTML = `<svg width="1" height="1" style="position:absolute;overflow:visible" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round">${body}</svg>`;
    return node;
  };
  const back = make(
    `<path d="M-346 14 V-306 H374 V104 H-346 Z" fill="${print}"/><path d="M-360 0 V-320 H360 V0 Z" fill="${C.cream}"/>`
  );
  return {
    back,
    front() {
      const front = make(
        `<path d="M-360 0 V-320 H-316 V-6 H316 V-320 H360 V96 H-360 Z" fill="${C.ink}"/>`
      );
      const label = el(
        front,
        "abs",
        {
          left: -360,
          top: 14,
          width: 720,
          textAlign: "center",
          color: C.cream,
          font: "600 48px/64px var(--sans)",
          letterSpacing: "-0.025em",
          whiteSpace: "nowrap"
        },
        "Your computer’s memory"
      );
      label.dataset.safe = "memory label";
      return front;
    }
  };
}

/** A download card: `draw(p)` fills the bar and counts the gigabytes. */
export function download(parent, total, print) {
  const node = el(parent, "card", {
    left: 60,
    top: 0,
    width: 828,
    height: 268,
    padding: "38px 44px",
    borderRadius: "30px",
    letterSpacing: "-0.025em",
    whiteSpace: "nowrap"
  });
  node.style.setProperty("--print", print);
  node.innerHTML = `<div style="display:flex;justify-content:space-between;font:650 54px/1 var(--sans)"><span></span><span style="font-variant-numeric:tabular-nums"></span></div><div style="margin-top:42px;height:76px;border:5px solid ${C.ink};border-radius:38px;overflow:hidden;background:${C.cream}"><div style="height:100%;background:${C.apricot};border-right:5px solid ${C.ink}"></div></div>`;
  const [state, count] = node.querySelectorAll("span");
  const bar = node.lastElementChild.firstElementChild;
  return Object.assign(node, {
    fill(p) {
      state.textContent = p < 1 ? "Downloading" : "✓ Ready";
      count.textContent = `${(p * total).toFixed(p < 1 ? 1 : 0)} of ${total} GB`;
      bar.style.width = `${p * 100}%`;
    }
  });
}
