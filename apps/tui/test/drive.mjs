// Runs the built TUI in a real pseudo-terminal and prints the screen at each "shot".
//   node test/drive.mjs <cols> <rows> <steps.json> [options of the client]
import { readFileSync } from "node:fs";
import pty from "node-pty";
import xterm from "@xterm/headless";
import unicode11 from "@xterm/addon-unicode11";
import { THEME, shoot } from "./shot.mjs";

const [cols, rows, file, ...options] = process.argv.slice(2);
const steps = JSON.parse(readFileSync(file, "utf8"));
const term = new xterm.Terminal({ cols: +cols, rows: +rows, allowProposedApi: true });
term.loadAddon(new unicode11.Unicode11Addon());
term.unicode.activeVersion = "11";
const main = new URL("../dist/main.mjs", import.meta.url).pathname;
const child = pty.spawn(process.execPath, ["--no-warnings", main, ...options], {
  cols: +cols,
  rows: +rows,
  env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" }
});
let raw = "";
child.onData((data) => {
  raw += data;
  term.write(data);
});
term.onData((data) => child.write(data));
// The client asks the terminal for its text and ground colour and works its own colours out from them.
for (const [code, color] of [
  [10, THEME.text],
  [11, THEME.ground]
]) {
  term.parser.registerOscHandler(code, (data) => {
    if (data !== "?") return false;
    child.write(`\x1b]${code};rgb:${color.slice(1).match(/../g).join("/")}\x1b\\`);
    return true;
  });
}
let exited = null;
child.onExit(({ exitCode }) => (exited = exitCode));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const screen = () =>
  Array.from(
    { length: +rows },
    (_, i) =>
      term.buffer.active.getLine(term.buffer.active.viewportY + i)?.translateToString(true) ?? ""
  ).join("\n");
const KEYS = {
  enter: "\r",
  esc: "\x1b",
  up: "\x1b[A",
  down: "\x1b[B",
  ctrlc: "\x03",
  ctrlp: "\x10",
  ctrlo: "\x0f",
  ctrlb: "\x02",
  shifttab: "\x1b[Z",
  tab: "\t"
};

for (const step of steps) {
  if (step.type !== undefined) child.write(step.type);
  if (step.key) child.write(KEYS[step.key]);
  if (step.resize) {
    term.resize(...step.resize);
    child.resize(...step.resize);
  }
  if (step.until) {
    const end = Date.now() + (step.timeout ?? 30000);
    while (!screen().includes(step.until) && Date.now() < end && exited === null) await sleep(100);
    if (!screen().includes(step.until)) console.log(`!! never saw ${step.until}`);
  }
  await sleep(step.wait ?? 400);
  if (step.shot) {
    if (process.env.SHOTS) shoot(term, `${process.env.SHOTS}/${step.shot}.png`);
    else console.log(`===== ${step.shot} =====\n${screen()}`);
  }
}
if (exited === null) child.kill();
else console.log(`exit ${exited}`);
if (exited !== null && exited !== 0) console.log(raw.slice(-2000));
process.exit(0);
