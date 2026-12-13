// The motions the declarative attributes in engine.js do not cover: the mode switch, the
// hand-made "boil" of printed things, and the paper grain. Then the timeline starts.
(() => {
  const { ease, prog, lerp, stepped, custom, event, start } = window.Promo;

  // ---------- paper grain ----------
  // Riso paper: sparse specks, printed once from a seeded generator (no per-frame noise, so
  // the grain holds still like paper does and compresses well). Ink specks on paper, paper
  // pinholes on apricot and ink.
  function specks(rgb, count, seed) {
    const size = 900;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const r = rnd() < 0.92 ? 0.45 + rnd() * 0.5 : 0.9 + rnd() * 0.9;
      ctx.fillStyle = `rgba(${rgb}, ${0.1 + rnd() * 0.26})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * size, rnd() * size, r, r * (0.6 + rnd() * 0.5), rnd() * 3, 0, 7);
      ctx.fill();
    }
    return `url(${canvas.toDataURL("image/png")})`;
  }
  const root = document.documentElement.style;
  root.setProperty("--grain-ink", specks("31, 20, 16", 3000, 7));
  root.setProperty("--grain-paper", specks("255, 255, 255", 4200, 11));

  // ---------- the mode switch ----------
  // Chat first (the everyday job), then Code, then Design; the indicator slides between them.
  const ind = document.getElementById("modeInd");
  const segs = Object.fromEntries(
    [...document.querySelectorAll(".modes__seg")].map((el) => [el.dataset.mode, el])
  );
  const STOPS = [
    [8.4, "chat"],
    [14.4, "code"],
    [20.4, "design"]
  ];
  custom("modes", (t) => {
    const box = (mode) => ({ x: segs[mode].offsetLeft, w: segs[mode].offsetWidth });
    let at = box(STOPS[0][1]);
    let active = STOPS[0][1];
    for (let i = 1; i < STOPS.length; i++) {
      const [when, mode] = STOPS[i];
      const p = ease.expo(prog(t, when + 0.02, 0.45));
      if (p > 0) {
        const from = box(STOPS[i - 1][1]);
        const to = box(mode);
        at = { x: lerp(from.x, to.x, p), w: lerp(from.w, to.w, p) };
        if (p > 0.5) active = mode;
      }
    }
    ind.style.transform = `translateX(${at.x}px)`;
    ind.style.width = `${at.w}px`;
    for (const [mode, el] of Object.entries(segs)) el.classList.toggle("on", mode === active);
  });

  // ---------- the pile: sounds where paper lands ----------
  for (const sheet of document.querySelectorAll("#pile .sheet")) {
    event("paper", Number(sheet.dataset.in) + Number(sheet.dataset.dur) * 0.62);
  }
  for (const el of document.querySelectorAll('[data-anim="print"]')) {
    event("print", Number(el.dataset.in) + Number(el.dataset.dur ?? 0.6) * 0.4);
  }

  // ---------- the cup on the end card ----------
  // A hand-drawn cup should not sit still like a vector: it "boils" on twos — a tiny tilt and
  // squash that changes every other frame, the way a redrawn cel does.
  const cup = document.getElementById("endCup");
  custom("end", (t) => {
    const s = stepped(t);
    const k = Math.floor(s * 12) % 4;
    const tilt = [-0.8, 0.5, -0.3, 0.9][k];
    const squash = [1, 1.008, 0.995, 1.004][k];
    const base = cup.style.transform;
    cup.style.transform = `${base} rotate(${tilt}deg) scaleY(${squash})`;
  });

  start();
})();
