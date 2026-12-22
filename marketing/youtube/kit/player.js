// Loads one Short (`?short=<id>`) and draws it: frame by frame for render.mjs (`&render`), or
// live as a loop (space pauses, ← / → step a beat, `&b=12` starts at a beat, `&safe` shows
// the safe area).
import { MUSIC } from "../music.js";
import { loadCup } from "./cup.js";
import { END_CUES } from "./end.js";
import { BEATS, H, SAFE, W, el, grain } from "./kit.js";

const params = new URLSearchParams(location.search);
const { default: short } = await import(`../shorts/${params.get("short") ?? "local"}.js`);
document.documentElement.style.setProperty("--grain-ink", grain("31, 20, 16", 3400, 7));
document.documentElement.style.setProperty("--grain-paper", grain("255, 255, 255", 5200, 11));
await loadCup();
const marks = await (await fetch("captures/marks.json")).json();
await Promise.all(
  ["400 80px Pagella", "italic 400 80px Pagella", "600 40px Geist"].map((f) =>
    document.fonts.load(f)
  )
);

const stage = document.getElementById("stage");
const draw = short.build(stage, marks);
await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));

// Sixty frames a second, at the tempo of the Short's music.
const frames = Math.round((BEATS * 3600) / MUSIC[short.id].bpm);
window.SHORT = { id: short.id, frames, beats: BEATS, cues: [...short.cues, ...END_CUES] };
window.renderBeat = draw;
draw(0);

if (!params.has("render")) {
  const fit = () => {
    const s = Math.min(innerWidth / W, innerHeight / H);
    stage.style.transform = `translate(${(innerWidth - W * s) / 2}px, 0) scale(${s})`;
  };
  fit();
  addEventListener("resize", fit);
  if (params.has("safe")) {
    el(stage, "abs", {
      left: SAFE.left,
      top: SAFE.top,
      width: SAFE.right - SAFE.left,
      height: SAFE.bottom - SAFE.top,
      outline: "4px dashed red",
      zIndex: 99
    });
  }
  const rate = BEATS / (frames / 60);
  let b = Number(params.get("b") ?? 0);
  let playing = !params.has("b");
  let last = performance.now();
  addEventListener("keydown", (e) => {
    if (e.key === " ") playing = !playing;
    if (e.key === "ArrowRight") b += 1;
    if (e.key === "ArrowLeft") b += BEATS - 1;
  });
  const tick = (now) => {
    if (playing) b += ((now - last) / 1000) * rate;
    last = now;
    b %= BEATS;
    draw(b);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
