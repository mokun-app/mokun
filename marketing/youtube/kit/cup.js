// The Mokun cup as a figure that moves. It reads the brand drawing (brand/cup.svg) and bends
// its own outline points, so the ink line stays the hand-drawn one in every pose: squash,
// lean, a glance, a blink, steam that sways, a heart that beats.
import { C, el, show } from "./kit.js";

/** The drawing's own coordinates: where the cup stands and where its coffee is. */
export const BASE = { x: 48, y: 91 };
export const COFFEE = { x: 46.6, y: 39, rx: 19.2, ry: 2.4 };
/** The dark line on the coffee: what fills the picture when the camera dives into the cup. */
export const COFFEE_LINE = { x: 46.6, y: 37.9 };

const PARTS = [
  "bodyPrint",
  "handlePrint",
  "body",
  "coffee",
  "heart",
  "outline",
  "rim",
  "handle",
  "eye",
  "mouth",
  "steamL",
  "steamR"
];
const NUMBER = /-?\d*\.?\d+/g;

let drawing;
export async function loadCup() {
  const text = await (await fetch("/marketing/promo-video/brand/cup.svg")).text();
  const svg = new DOMParser().parseFromString(text, "image/svg+xml");
  const paths = [...svg.querySelectorAll("path")];
  if (paths.length !== PARTS.length) throw new Error("cup.svg changed: check PARTS in cup.js");
  drawing = {
    paths: Object.fromEntries(
      PARTS.map((name, i) => {
        const d = paths[i].getAttribute("d");
        return [
          name,
          { d, fill: paths[i].style.fill, nums: d.match(NUMBER).map(Number), gaps: d.split(NUMBER) }
        ];
      })
    ),
    cheeks: [...svg.querySelectorAll("ellipse")].map((e) =>
      [e.cx, e.cy, e.rx, e.ry].map((v) => v.baseVal.value)
    ),
    specks: [...svg.querySelectorAll("circle")].map((e) =>
      [e.cx, e.cy, e.r].map((v) => v.baseVal.value)
    )
  };
}

/** Rebuilds a path with every point moved by `move(x, y)`. */
function bend({ nums, gaps }, move) {
  let out = gaps[0];
  for (let i = 0; i < nums.length; i += 2) {
    const [x, y] = move(nums[i], nums[i + 1]);
    out += `${x.toFixed(2)}${gaps[i + 1]}${y.toFixed(2)}${gaps[i + 2]}`;
  }
  return out;
}

const NS = "http://www.w3.org/2000/svg";
const middle = (nums, axis) => {
  const v = nums.filter((_, i) => i % 2 === axis);
  return (Math.min(...v) + Math.max(...v)) / 2;
};

/**
 * @returns draw(pose): x, y = where it stands (stage px), size = px per drawing unit,
 *   squash (0 = at rest, + = pressed flat), lean (degrees), look [x, y] in units, blink 0..1,
 *   steam 0..1, time (beats, for the sway), heart 0..1.., print = colour of its offset print.
 */
export function cup(parent) {
  const holder = el(parent, "abs", { left: 0, top: 0 });
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "cup");
  holder.append(svg);
  const node = {};
  const add = (name, tag, fill) => {
    node[name] = document.createElementNS(NS, tag);
    node[name].style.fill = fill;
    svg.append(node[name]);
  };
  for (const name of ["bodyPrint", "handlePrint", "body", "coffee"])
    add(name, "path", drawing.paths[name].fill);
  drawing.cheeks.forEach((_, i) => add(`cheek${i}`, "ellipse", "#f29989"));
  drawing.specks.forEach((_, i) => add(`speck${i}`, "circle", C.white));
  for (const name of ["outline", "rim", "handle", "eye", "mouth", "steamL", "steamR", "heart"])
    add(name, "path", drawing.paths[name].fill);
  node.heart.setAttribute("d", drawing.paths.heart.d);
  const eye = [middle(drawing.paths.eye.nums, 0), middle(drawing.paths.eye.nums, 1)];
  const mouth = [middle(drawing.paths.mouth.nums, 0), middle(drawing.paths.mouth.nums, 1)];

  const draw = function ({
    x,
    y,
    size,
    squash = 0,
    lean = 0,
    look = [0, 0],
    blink = 0,
    steam = 1,
    time = 0,
    heart = 1,
    print = C.apricot,
    o = 1,
    r = 0
  }) {
    show(holder, o > 0 && size > 0);
    if (o <= 0 || size <= 0) return;
    holder.style.opacity = String(o);
    svg.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg) scale(${size})`;
    const sy = 1 - squash;
    const sx = 1 + squash * 0.72;
    const tan = Math.tan((lean * Math.PI) / 180);
    // Height bends more than the foot, so a lean reads as weight and not as a tilted picture.
    const move = (px, py) => {
      const up = (BASE.y - py) * sy;
      const bulge = 1 + squash * 0.5 * Math.sin(Math.min(1, Math.max(0, (py - 38) / 53)) * Math.PI);
      return [(px - BASE.x) * sx * bulge + tan * up * (0.55 + up / 118), -up];
    };
    const set = (name, how) => node[name].setAttribute("d", bend(drawing.paths[name], how));
    for (const name of ["body", "coffee", "outline", "rim", "handle"]) set(name, move);
    for (const name of ["bodyPrint", "handlePrint"]) {
      set(name, move);
      node[name].style.fill = print;
    }
    const [lx, ly] = look;
    const open = Math.max(0.1, 1 - blink);
    set("eye", (px, py) => move(px + lx, eye[1] + (py - eye[1]) * open + ly));
    set("mouth", (px, py) => move(mouth[0] + (px - mouth[0]) * (1 + blink * 0.15) + lx, py + ly));
    for (const [name, phase] of [
      ["steamL", 0],
      ["steamR", 1.7]
    ]) {
      show(node[name], steam > 0.02);
      node[name].style.opacity = String(Math.min(1, steam));
      set(name, (px, py) => {
        const up = Math.max(0, 37 - py);
        const sway = Math.sin(time * 1.35 + phase - up * 0.24) * up * 0.09;
        return move(px + sway - lean * up * 0.03, 37 - up * (0.5 + 0.5 * Math.min(1.4, steam)));
      });
    }
    drawing.cheeks.forEach(([cx, cy, rx, ry], i) => {
      const [mx, my] = move(cx + lx * 0.8, cy + ly * 0.8);
      const n = node[`cheek${i}`];
      n.setAttribute("cx", mx);
      n.setAttribute("cy", my);
      n.setAttribute("rx", rx * sx);
      n.setAttribute("ry", ry * sy);
    });
    drawing.specks.forEach(([cx, cy, cr], i) => {
      const [mx, my] = move(cx, cy);
      node[`speck${i}`].setAttribute("cx", mx);
      node[`speck${i}`].setAttribute("cy", my);
      node[`speck${i}`].setAttribute("r", cr);
    });
    const [hx, hy] = move(79, 27 - Math.sin(time * 0.8) * 0.8);
    show(node.heart, heart > 0.02);
    // The heart's own path is drawn around (70, 26).
    node.heart.setAttribute(
      "transform",
      `translate(${hx} ${hy}) scale(${heart}) translate(-70 -26)`
    );
  };
  draw.node = holder;
  return draw;
}

/** A blink every few beats; pass the beats it happens on. */
export const blinks = (b, at) =>
  at.reduce((most, t) => Math.max(most, 1 - Math.min(1, Math.abs(b - t) / 0.16)), 0);
