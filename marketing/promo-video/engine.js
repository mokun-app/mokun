// Deterministic timeline engine: every visual is a pure function of the time `t`
// (seconds), so `window.renderAt(t)` can be called in any order — live preview and
// frame-by-frame rendering draw the same picture.
//
// Declarative attributes (times are absolute seconds):
//   .scene[data-start][data-end]       visible window; fades 0.5 s in and out
//   [data-in="t"] [data-dur] [data-anim="up|down|left|right|pop|fade|blur"] [data-out="t"]
//   [data-words="t"]                   headline: words rise one after another
//   [data-type="t,cps"]                typewriter over the element's text
//   [data-count="t,dur,from,to,decimals"]
//   [data-draw="t,dur"]                SVG stroke draw (needs pathLength="1")
//   [data-grow="t,dur"] [data-axis]    scaleX/scaleY from 0
//   .shot [data-cam="t:cx,cy,zoom; …"] camera keyframes over a capture (cx, cy = focus in 0..1)
// Scene-specific motion registers through `Promo.custom(sceneId, fn)`.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = {
    out: (p) => 1 - Math.pow(1 - p, 3),
    outQuint: (p) => 1 - Math.pow(1 - p, 5),
    inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
    back: (p) => 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2)
  };
  const prog = (t, at, dur) => clamp((t - at) / dur);
  const nums = (s) => s.split(",").map(Number);

  const SCENE_FADE = 0.5;
  const customs = new Map();
  const stage = document.getElementById("stage");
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
        const [time, rest] = key.split(":");
        const [cx, cy, zoom] = nums(rest);
        return { t: Number(time), cx, cy, zoom };
      });
  }

  function camAt(keys, t) {
    if (t <= keys[0].t) return keys[0];
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1];
      const b = keys[i];
      if (t <= b.t) {
        const p = ease.inOut(clamp((t - a.t) / (b.t - a.t)));
        return { cx: lerp(a.cx, b.cx, p), cy: lerp(a.cy, b.cy, p), zoom: lerp(a.zoom, b.zoom, p) };
      }
    }
    return keys[keys.length - 1];
  }

  function prepare() {
    scenes = [...document.querySelectorAll(".scene")].map((el) => ({
      el,
      id: el.id,
      start: Number(el.dataset.start),
      end: Number(el.dataset.end),
      ins: [...el.querySelectorAll("[data-in]")].map((node) => ({
        node,
        at: Number(node.dataset.in),
        dur: Number(node.dataset.dur ?? 0.7),
        out: node.dataset.out ? Number(node.dataset.out) : null,
        kind: node.dataset.anim ?? "up",
        base: node.dataset.base ?? ""
      })),
      words: [...el.querySelectorAll("[data-words]")].map((node) => ({
        at: Number(node.dataset.words),
        gap: Number(node.dataset.gap ?? 0.07),
        out: node.dataset.out ? Number(node.dataset.out) : null,
        node,
        parts: splitWords(node)
      })),
      types: [...el.querySelectorAll("[data-type]")].map((node) => {
        const [at, cps] = nums(node.dataset.type);
        return { node, at, cps, text: node.dataset.text ?? node.textContent };
      }),
      counts: [...el.querySelectorAll("[data-count]")].map((node) => {
        const [at, dur, from, to, decimals] = nums(node.dataset.count);
        return { node, at, dur, from, to, decimals: decimals || 0 };
      }),
      draws: [...el.querySelectorAll("[data-draw]")].map((node) => {
        const [at, dur] = nums(node.dataset.draw);
        return { node, at, dur };
      }),
      grows: [...el.querySelectorAll("[data-grow]")].map((node) => {
        const [at, dur] = nums(node.dataset.grow);
        return { node, at, dur, axis: node.dataset.axis ?? "x" };
      }),
      cams: [...el.querySelectorAll("[data-cam]")].map((node) => ({
        node,
        keys: parseCam(node.dataset.cam)
      }))
    }));
    duration = Math.max(...scenes.map((s) => s.end));
  }

  function applyIn({ node, at, dur, out, kind, base }, t) {
    const p = prog(t, at, dur);
    const e = ease.outQuint(p);
    const gone = out === null ? 0 : ease.inOut(prog(t, out, 0.4));
    let tf = "";
    if (kind === "up") tf = `translateY(${(1 - e) * 36}px)`;
    else if (kind === "down") tf = `translateY(${-(1 - e) * 24}px)`;
    else if (kind === "left") tf = `translateX(${(1 - e) * 70}px)`;
    else if (kind === "right") tf = `translateX(${-(1 - e) * 70}px)`;
    else if (kind === "pop") tf = `scale(${0.8 + 0.2 * ease.back(p)})`;
    else if (kind === "rise") tf = `translateY(${(1 - e) * 120}px) scale(${0.94 + 0.06 * e})`;
    node.style.opacity = String(clamp(p * 1.6) * (1 - gone));
    node.style.transform = `${base} ${tf}`.trim();
    node.style.filter = kind === "blur" ? `blur(${(1 - e) * 18}px)` : "";
  }

  function applyWords({ at, gap, out, parts }, t) {
    const gone = out === null ? 0 : ease.inOut(prog(t, out, 0.4));
    parts.forEach((word, i) => {
      const p = prog(t, at + i * gap, 0.75);
      const e = ease.outQuint(p);
      word.style.transform = `translateY(${(1 - e) * 105}%)`;
      word.style.opacity = String(clamp(p * 2.2) * (1 - gone));
    });
  }

  function applyCam({ node, keys }, t) {
    const { cx, cy, zoom } = camAt(keys, t);
    const w = node.parentElement.clientWidth;
    const h = node.parentElement.clientHeight;
    // Keep the focus point centred, but never show past the capture's edge.
    const x = clamp(w / 2 - cx * w * zoom, w - w * zoom, 0);
    const y = clamp(h / 2 - cy * h * zoom, h - h * zoom, 0);
    node.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  }

  function renderScene(scene, t) {
    const { el, start, end } = scene;
    const visible = t >= start && t < end;
    el.style.display = visible ? "block" : "none";
    if (!visible) return;
    const fadeIn = start === 0 ? 1 : ease.inOut(prog(t, start, SCENE_FADE));
    const fadeOut = 1 - ease.inOut(prog(t, end - SCENE_FADE, SCENE_FADE));
    el.style.opacity = String(Math.min(fadeIn, fadeOut));
    // A slow push-in over the whole scene keeps still layouts alive.
    const life = (t - start) / (end - start);
    el.style.transform = `scale(${1 + 0.018 * life + 0.03 * (1 - fadeOut)})`;

    scene.ins.forEach((entry) => applyIn(entry, t));
    scene.words.forEach((entry) => applyWords(entry, t));
    scene.types.forEach(({ node, at, cps, text }) => {
      node.textContent = text.slice(0, Math.max(0, Math.floor((t - at) * cps)));
    });
    scene.counts.forEach(({ node, at, dur, from, to, decimals }) => {
      const value = lerp(from, to, ease.out(prog(t, at, dur)));
      node.textContent = value.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      });
    });
    scene.draws.forEach(({ node, at, dur }) => {
      node.style.strokeDasharray = "1";
      node.style.strokeDashoffset = String(1 - ease.inOut(prog(t, at, dur)));
    });
    scene.grows.forEach(({ node, at, dur, axis }) => {
      const e = ease.outQuint(prog(t, at, dur));
      node.style.transform = axis === "y" ? `scaleY(${e})` : `scaleX(${e})`;
    });
    scene.cams.forEach((entry) => applyCam(entry, t));
    customs.get(scene.id)?.(t, t - start, scene);
  }

  function renderAt(t) {
    const time = clamp(t, 0, duration);
    scenes.forEach((scene) => renderScene(scene, time));
    customs.get("*")?.(time);
  }

  // ---------- live preview: scale to the window, play, scrub ----------
  function startPreview() {
    const fit = () => {
      const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      stage.style.transform = `scale(${s})`;
      stage.style.left = `${(window.innerWidth - 1920 * s) / 2}px`;
      stage.style.top = `${(window.innerHeight - 1080 * s) / 2}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    let t = Number(new URLSearchParams(location.search).get("t") ?? 0);
    let playing = !new URLSearchParams(location.search).has("paused");
    let last = performance.now();
    window.addEventListener("keydown", (e) => {
      if (e.key === " ") playing = !playing;
      if (e.key === "ArrowRight") t = Math.min(duration, t + 2);
      if (e.key === "ArrowLeft") t = Math.max(0, t - 2);
    });
    const tick = (now) => {
      if (playing) t = (t + (now - last) / 1000) % duration;
      last = now;
      renderAt(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  window.Promo = {
    clamp,
    lerp,
    ease,
    prog,
    custom: (id, fn) => customs.set(id, fn),
    start() {
      prepare();
      window.PROMO_DURATION = duration;
      window.PROMO_SCENES = scenes.map(({ id, start, end }) => ({ id, start, end }));
      window.renderAt = renderAt;
      if (new URLSearchParams(location.search).has("render")) renderAt(0);
      else startPreview();
    }
  };
})();
