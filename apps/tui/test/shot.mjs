// An xterm buffer as HTML, colours and cell widths included; `node test/shot.mjs <dir>` turns
// the pages into PNGs. Rendering runs apart from the test HOME, with a mock keychain.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Ground and text of the drawn terminal, as in `SHOT_THEME="#fdf6e3,#657b83"`. */
const [BG, FG] = (process.env.SHOT_THEME ?? "#1e1d1c,#ebe9e5").split(",");
export const THEME = { ground: BG, text: FG };
const ANSI = [
  "#000000",
  "#cd3131",
  "#0dbc79",
  "#e5e510",
  "#2472c8",
  "#bc3fbc",
  "#11a8cd",
  "#e5e5e5",
  "#666666",
  "#f14c4c",
  "#23d18b",
  "#f5f543",
  "#3b8eea",
  "#d670d6",
  "#29b8db",
  "#ffffff"
];
const CELL = 8.4;
const LINE = 18;
const PAD = 14;

const hex = (value) => `#${value.toString(16).padStart(6, "0")}`;

function color(cell, side) {
  const fg = side === "Fg";
  if (cell[`is${side}Default`]()) return null;
  const value = cell[`get${side}Color`]();
  if (cell[`is${side}RGB`]()) return hex(value);
  if (value < 16) return ANSI[value];
  if (value >= 232) return hex(0x010101 * (8 + (value - 232) * 10));
  const level = [0, 95, 135, 175, 215, 255];
  const n = value - 16;
  const rgb = [level[Math.floor(n / 36)], level[Math.floor(n / 6) % 6], level[n % 6]];
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}` || (fg ? FG : BG);
}

/** Block elements fill their cell edge to edge in a terminal; a browser's font leaves gaps. */
function block(char, fg) {
  if (!char.trim()) return undefined;
  const area = (x, y, w, h) => `linear-gradient(${fg},${fg}) ${x}% ${y}%/${w}% ${h}% no-repeat`;
  const lower = "▁▂▃▄▅▆▇█".indexOf(char) + 1;
  if (lower) return area(0, 100, 100, lower * 12.5);
  const left = "▉▊▋▌▍▎▏".indexOf(char);
  if (left >= 0) return area(0, 0, (7 - left) * 12.5, 100);
  const quarters = { "▀": ["0 0", "100 0"], "▘": ["0 0"], "▝": ["100 0"], "▖": ["0 100"] };
  Object.assign(quarters, { "▗": ["100 100"], "▚": ["0 0", "100 100"] });
  return quarters[char]?.map((at) => area(...at.split(" "), 50, 50)).join(",");
}

const escape = (text) =>
  text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

function row(line, cols) {
  let html = "";
  for (let x = 0; line && x < cols; x += 1) {
    const cell = line.getCell(x);
    const width = cell.getWidth();
    if (!width) continue;
    let fg = color(cell, "Fg") ?? FG;
    let bg = color(cell, "Bg");
    if (cell.isInverse()) [fg, bg] = [bg ?? BG, fg];
    const style = [`left:${PAD + x * CELL}px`, `width:${width * CELL}px`, `color:${fg}`];
    if (bg) style.push(`background:${bg}`);
    const drawn = block(cell.getChars(), fg);
    if (drawn) style.push(`background:${drawn}${bg ? `,${bg}` : ""}`);
    if (cell.isBold()) style.push("font-weight:700");
    if (cell.isItalic()) style.push("font-style:italic");
    if (cell.isUnderline()) style.push("text-decoration:underline");
    if (cell.isDim()) style.push("opacity:.6");
    html += `<i style="${style.join(";")}">${drawn ? "" : escape(cell.getChars() || " ")}</i>`;
  }
  return html;
}

export function shoot(term, out) {
  const { cols, rows } = term;
  const width = Math.ceil(cols * CELL + PAD * 2);
  const height = rows * LINE + PAD * 2;
  const top = term.buffer.active.viewportY;
  const body = Array.from(
    { length: rows },
    (_, y) =>
      `<div style="top:${PAD + y * LINE}px">${row(term.buffer.active.getLine(top + y), cols)}</div>`
  ).join("");
  const page = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:${BG};width:${width}px;height:${height}px;overflow:hidden}
    div{position:absolute;left:0;height:${LINE}px}
    i{position:absolute;top:0;height:${LINE}px;line-height:${LINE}px;font:normal 14px Menlo,monospace;
      line-height:${LINE}px;font-style:normal;white-space:pre}
  </style>${body}`;
  writeFileSync(out.replace(/\.png$/, ".html"), page);
}

function render(folder) {
  const shell = process.env.HEADLESS_SHELL;
  if (!shell) throw new Error("set HEADLESS_SHELL to a chrome-headless-shell binary");
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".html"))) {
    const html = path.resolve(folder, file);
    const [, width, height] = /width:(\d+)px;height:(\d+)px/.exec(readFileSync(html, "utf8"));
    execFileSync(
      shell,
      [
        "--use-mock-keychain",
        "--password-store=basic",
        "--hide-scrollbars",
        "--force-device-scale-factor=2",
        `--window-size=${width},${height}`,
        `--screenshot=${html.replace(/\.html$/, ".png")}`,
        `file://${html}`
      ],
      { stdio: "ignore", timeout: 60_000 }
    );
    rmSync(html);
  }
}

if (process.argv[1]?.endsWith("shot.mjs")) render(process.argv[2]);
