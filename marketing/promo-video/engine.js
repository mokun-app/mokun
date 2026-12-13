// Deterministic timeline engine: every visual is a pure function of the time `t` (seconds),
// so `window.renderAt(t)` can be called in any order — the live preview and the frame-by-frame
// render draw the same picture.
//
// Two formats share one timeline: `?format=wide` (1920×1080, default) and `?format=tall`
// (1080×1920); CSS places things per format (`.wide` / `.tall` on #stage). A cut is a list of
// source ranges played back to back (`window.PROMO_CUTS`); `?cut=short` previews one.
//
// Declarative attributes (times are source seconds):
//   .scene[data-start][data-end]        visible window; scenes cut hard, on the beat
//   .persist[data-start][data-end]      like a scene, but drawn above them (the mode switch)
//   [data-in="t"] [data-dur] [data-anim="up|down|left|right|print|drop|pop|fade"] [data-out="t"]
//   [data-words="t"] [data-gap]         headline: words rise out of a mask one after another
//   [data-type="t,cps"]                 typewriter over the element's text (a caret follows)
//   [data-draw="t,dur"]                 SVG stroke draw (needs pathLength="1")
//   .shot[data-capture] > .cam[data-cam][data-cam-tall]
//                                       camera over a capture: "t:@mark,w" or "t:x,y,w" keys,
//                                       w = share of the capture's width the frame shows
//   .cam [data-at="mark"]               overlay pinned to a mark in the capture (rings, lines)
// Scene-specific motion registers through `Promo.custom(sceneId, fn)`; `Promo.event(kind, t)`
// tells the soundtrack where a sound belongs.
(() => {
  const params = new URLSearchParams(location.search);
  const FORMAT = params.get("format") === "tall" ? "tall" : "wide";
  const SIZE = FORMAT === "tall" ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  const CAPTURE = { w: 1600, h: 1000 };
  const HAND_FPS = 12;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  /** CSS-style cubic-bezier(x1, y1, x2, y2) as a function of progress. */
  const bezier = (x1, y1, x2, y2) => {
    const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    return (p) => {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (at(x1, x2, mid) < p) lo = mid;
        else hi = mid;
      }
      return at(y1, y2, (lo + hi) / 2);
    };
  };
  const ease = {
    out: (p) => 1 - Math.pow(1 - p, 3),
    expo: (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
    in: (p) => p * p * p,
    inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
    // A camera move: a firm start and a long, soft settle.
    cam: bezier(0.5, 0, 0.12, 1),
    back: (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2)
  };
  const prog = (t, at, dur) => clamp((t - at) / dur);
  const nums = (s) => s.split(",").map(Number);
  /** Hand-made motion moves on twos: time snapped to 12 steps a second. */
  const stepped = (t) => Math.floor(t * HAND_FPS) / HAND_FPS;

  const customs = new Map();
  const events = [];
  const stage = document.getElementById("stage");
  stage.classList.add(FORMAT);
  stage.style.width = `${SIZE.w}px`;
  stage.style.height = `${SIZE.h}px`;
  let scenes = [];
  let duration = 0;

  function splitWords(el) {
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          for (const part of child.textContent.split(/(\s+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) {
              frag.append(" ");
              continue;
            }
            const mask = document.createElement("span");
            mask.className = "w-mask";
            const word = document.createElement("span");
            word.className = "w";
            word.textContent = part;
            mask.append(word);
            frag.append(mask);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== "BR") {
          walk(child);
        }
      }
    };
    walk(el);
    return [...el.querySelectorAll(".w")];
  }

  function parseCam(spec) {
    return spec
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((key) => {
        const [time, rest] = key.split(/:(.*)/s);
        return { t: Number(time), spec: rest.trim() };
      });
  }

  /** Resolves "@mark,w[,dx,dy]" or "x,y,w" against the capture's marks. */
  function resolveKey(capture, spec) {
    if (spec.startsWith("@")) {
      const [name, w, dx = 0, dy = 0] = spec.slice(1).split(",");
      const m = window.PROMO_MARKS?.[capture]?.[name];
      if (!m) throw new Error(`no mark ${capture}.${name} — run capture.mjs`);
      return { x: m[0] + m[2] / 2 + Number(dx), y: m[1] + m[3] / 2 + Number(dy), w: Number(w) };
    }
    const [x, y, w] = nums(spec);
    return { x, y, w };
  }

  function camAt(keys, t) {
    if (t <= keys[0].t) return keys[0];
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1];
      const b = keys[i];
      if (t <= b.t) {
        const p = ease.cam(clamp((t - a.t) / (b.t - a.t)));
        // Zoom interpolates in log space so a push-in feels even all the way.
        return {
          x: lerp(a.x, b.x, p),
          y: lerp(a.y, b.y, p),
          w: Math.exp(lerp(Math.log(a.w), Math.log(b.w), p))
        };
      }
    }
    return keys[keys.length - 1];
  }

  function prepareCam(node) {
    const shot = node.closest(".shot");
    const capture = shot.dataset.capture;
    const spec = (FORMAT === "tall" && node.dataset.camTall) || node.dataset.cam;
    const keys = parseCam(spec).map(({ t, spec: s }) => ({ t, ...resolveKey(capture, s) }));
    for (const pin of node.querySelectorAll("[data-at]")) {
      const [name, pad = "0.006", mode = "around"] = pin.dataset.at.split(",");
      const m = window.PROMO_MARKS?.[capture]?.[name];
      if (!m) throw new Error(`no mark ${capture}.${name} — run capture.mjs`);
      const p = Number(pad);
      // "around" rings the text; "under" lays a strip just below its baseline.
      const box =
        mode === "under"
          ? [m[0] - p, m[1] + m[3] * 0.9, m[2] + 2 * p, m[3] * 0.3]
          : [m[0] - p, m[1] - p * 1.6, m[2] + 2 * p, m[3] + 3.2 * p];
      Object.assign(pin.style, {
        left: `${box[0] * 100}%`,
        top: `${box[1] * 100}%`,
        width: `${box[2] * 100}%`,
        height: `${box[3] * 100}%`
      });
    }
    return { node, shot, keys };
  }

  function timed(el) {
    return { start: Number(el.dataset.start), end: Number(el.dataset.end) };
  }

  function prepare() {
    scenes = [...document.querySelectorAll(".scene, .persist")].map((el) => ({
      el,
      id: el.id,
      ...timed(el),
      ins: [...el.querySelectorAll("[data-in]")].map((node) => ({
        node,
        at: Number(node.dataset.in),
        dur: Number(node.dataset.dur ?? 0.6),
        out: node.dataset.out ? Number(node.dataset.out) : null,
        kind: node.dataset.anim ?? "up",
        base: node.dataset.base ?? ""
      })),
      words: [...el.querySelectorAll("[data-words]")].map((node) => ({
        at: Number(node.dataset.words),
        gap: Number(node.dataset.gap ?? 0.09),
        out: node.dataset.out ? Number(node.dataset.out) : null,
        parts: splitWords(node)
      })),
      types: [...el.querySelectorAll("[data-type]")].map((node) => {
        const [at, cps] = nums(node.dataset.type);
        const text = node.textContent.replace(/\s+/g, " ").trim();
        node.textContent = "";
        const typed = document.createElement("span");
        const caret = document.createElement("span");
        caret.className = "caret";
        node.append(typed, caret);
        // A key sound on every other letter: at this speed every letter is a buzz.
        for (let i = 1; i < text.length; i += 2) {
          if (text[i] !== " ") events.push({ kind: "key", t: at + i / cps });
        }
        return { typed, caret, at, cps, text };
      }),
      draws: [...el.querySelectorAll("[data-draw]")].map((node) => {
        const [at, dur] = nums(node.dataset.draw);
        return { node, at, dur };
      }),
      cams: [...el.querySelectorAll(".cam[data-cam]")].map(prepareCam)
    }));
    for (const scene of scenes) {
      if (scene.el.classList.contains("scene"))
        events.push({ kind: "cut", t: scene.start, id: scene.id });
    }
    duration = Math.max(...scenes.map((s) => s.end));
  }

  function applyIn({ node, at, dur, out, kind, base }, t) {
    const p = prog(t, at, dur);
    const e = ease.expo(p);
    const gone = out === null ? 0 : ease.inOut(prog(t, out, 0.35));
    let tf = "";
    let opacity = clamp(p * 4);
    if (kind === "up") tf = `translateY(${(1 - e) * 48}px)`;
    else if (kind === "down") tf = `translateY(${-(1 - e) * 36}px)`;
    else if (kind === "left") tf = `translateX(${(1 - e) * 90}px)`;
    else if (kind === "right") tf = `translateX(${-(1 - e) * 90}px)`;
    else if (kind === "pop") tf = `scale(${0.86 + 0.14 * ease.back(p)})`;
    else if (kind === "fade") opacity = ease.out(p);
    else if (kind === "print") {
      // The ink layer lands first; its offset print slides out from under it a beat later.
      tf = `translateY(${(1 - e) * 60}px)`;
      node.style.setProperty("--o", String(ease.expo(prog(t, at + dur * 0.35, dur * 0.8))));
    } else if (kind === "drop") {
      // Paper falls (accelerating), lands, and the print offset appears on impact.
      const fall = ease.in(clamp(p / 0.62));
      const settle = prog(p, 0.62, 0.38);
      tf = `translateY(${(1 - fall) * -1300}px) rotate(${(1 - fall) * 9 + Math.sin(settle * Math.PI) * -1.4}deg)`;
      opacity = p > 0 ? 1 : 0;
      node.style.setProperty("--o", String(ease.expo(settle)));
    }
    node.style.opacity = String(opacity * (1 - gone));
    node.style.transform = `${base} ${tf}`.trim();
  }

  function applyWords({ at, gap, out, parts }, t) {
    const gone = out === null ? 0 : ease.inOut(prog(t, out, 0.35));
    parts.forEach((word, i) => {
      const p = prog(t, at + i * gap, 0.7);
      word.style.transform = `translateY(${(1 - ease.expo(p)) * 110}%)`;
      word.style.opacity = String(clamp(p * 3) * (1 - gone));
    });
  }

  function applyCam({ node, shot, keys }, t) {
    const { x, y, w } = camAt(keys, t);
    const bw = shot.clientWidth;
    const bh = shot.clientHeight;
    const s = bw / (w * CAPTURE.w);
    const cw = CAPTURE.w * s;
    const ch = CAPTURE.h * s;
    // Keep the focus centred, but never show past the capture's edge.
    const tx = cw <= bw ? (bw - cw) / 2 : clamp(bw / 2 - x * cw, bw - cw, 0);
    const ty = ch <= bh ? (bh - ch) / 2 : clamp(bh / 2 - y * ch, bh - ch, 0);
    node.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  }

  function applyType({ typed, caret, at, cps, text }, t) {
    const n = Math.max(0, Math.floor((t - at) * cps));
    typed.textContent = text.slice(0, n);
    const typing = t >= at && n < text.length;
    // The caret holds solid while keys go down, blinks while it waits.
    caret.style.opacity = typing || Math.floor(t * 2.2) % 2 === 0 ? "1" : "0";
  }

  function renderScene(scene, t) {
    const { el, start, end } = scene;
    const visible = t >= start && t < end;
    el.style.display = visible ? "" : "none";
    if (!visible) return;
    scene.ins.forEach((entry) => applyIn(entry, t));
    scene.words.forEach((entry) => applyWords(entry, t));
    scene.types.forEach((entry) => applyType(entry, t));
    scene.draws.forEach(({ node, at, dur }) => {
      // A round cap draws a dot even at zero length: hide the stroke until it starts.
      node.style.opacity = t > at ? "1" : "0";
      node.style.strokeDasharray = "1";
      node.style.strokeDashoffset = String(1 - ease.out(prog(t, at, dur)));
    });
    scene.cams.forEach((entry) => applyCam(entry, t));
    customs.get(scene.id)?.(t, t - start, scene);
  }

  /** Output time → source time through the cut's ranges. */
  function sourceTime(cut, t) {
    if (!cut) return t;
    let acc = 0;
    for (const [a, b] of cut) {
      if (t < acc + (b - a)) return a + (t - acc);
      acc += b - a;
    }
    const [, lastEnd] = cut[cut.length - 1];
    return lastEnd - 1e-3;
  }

  /** Source time → output time, or null where the cut skips it. */
  function outputTime(cut, s) {
    if (!cut) return s;
    let acc = 0;
    for (const [a, b] of cut) {
      if (s >= a && s < b) return acc + (s - a);
      acc += b - a;
    }
    return null;
  }

  const CUT = window.PROMO_CUTS?.[params.get("cut") ?? "main"] ?? null;

  function renderAt(t) {
    const time = sourceTime(CUT, clamp(t, 0, window.PROMO_DURATION));
    scenes.forEach((scene) => renderScene(scene, time));
    customs.get("*")?.(time);
  }

  function startPreview() {
    const fit = () => {
      const s = Math.min(window.innerWidth / SIZE.w, window.innerHeight / SIZE.h);
      stage.style.transform = `scale(${s})`;
      stage.style.left = `${(window.innerWidth - SIZE.w * s) / 2}px`;
      stage.style.top = `${(window.innerHeight - SIZE.h * s) / 2}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    const total = window.PROMO_DURATION;
    let t = Number(params.get("t") ?? 0);
    let playing = !params.has("paused");
    let last = performance.now();
    window.addEventListener("keydown", (e) => {
      if (e.key === " ") playing = !playing;
      if (e.key === "ArrowRight") t = Math.min(total, t + 2);
      if (e.key === "ArrowLeft") t = Math.max(0, t - 2);
    });
    const tick = (now) => {
      if (playing) t = (t + (now - last) / 1000) % total;
      last = now;
      renderAt(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  window.Promo = {
    FORMAT,
    clamp,
    lerp,
    ease,
    prog,
    stepped,
    custom: (id, fn) => customs.set(id, fn),
    event: (kind, t) => events.push({ kind, t }),
    start() {
      prepare();
      const total = CUT ? CUT.reduce((sum, [a, b]) => sum + (b - a), 0) : duration;
      window.PROMO_DURATION = total;
      // Sound cues in output time; the cuts between ranges of a cut count as cuts too.
      const cues = events
        .map((e) => ({ ...e, t: outputTime(CUT, e.t) }))
        .filter((e) => e.t !== null);
      if (CUT) {
        let acc = 0;
        for (const [a, b] of CUT) {
          const id = scenes.find(
            (s) => s.el.classList.contains("scene") && s.start <= a && a < s.end
          )?.id;
          if (!cues.some((c) => c.kind === "cut" && Math.abs(c.t - acc) < 1e-6))
            cues.push({ kind: "cut", t: acc, id });
          acc += b - a;
        }
      }
      window.PROMO_CUES = cues.sort((a, b) => a.t - b.t);
      window.renderAt = renderAt;
      if (params.has("render")) renderAt(0);
      else startPreview();
    }
  };
})();
