/*
 * MokunMotion: helpers for a motion page built on Anime.js (UMD global `anime`, one paused
 * timeline). Everything is a pure function of time or of a seed: no Date.now, no Math.random.
 * The exporter finds the page through `window.__mokunMotion` and calls `seek(seconds)` per frame.
 *
 *   const tl = anime.createTimeline({ autoplay: false });
 *   tl.label("scene:intro", 0).add("#title", { opacity: [0, 1], duration: 600 }, 0);
 *   MokunMotion.sfx("whoosh", 0.6);
 *   MokunMotion.register(tl);   // last line of the build
 *
 * Sound is declared (sfx, music or an ABC score), never played by the page: the preview plays the
 * runtime's render of it in step with the timeline, and the MP4 / WebM export carries it.
 */
(function () {
  "use strict";

  const win = window;
  const SCENE = "scene:";
  const RAD = Math.PI / 180;
  const sounds = [];
  let music = null;
  const waiting = [];
  const clocks = [];
  let registered = null;

  const anime = () => win.anime || {};
  /** Timeline units per second: Anime.js counts milliseconds unless its engine runs in seconds. */
  const unit = () => (anime().engine && anime().engine.timeUnit === "s" ? 1 : 1000);
  const round6 = (value) => Math.round(value * 1e6) / 1e6;
  const num = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  const copy = (value) => (value ? Object.assign({}, value) : value);
  const fail = (message) => {
    throw new Error("MokunMotion: " + message);
  };

  // ── Readiness and clock ──────────────────────────────────────────────────

  /** Holds the first play and the exporter's capture until the promise has settled; never throws. */
  function ready(promise) {
    waiting.push(
      Promise.resolve(promise).catch((error) => {
        if (win.console)
          win.console.warn("MokunMotion: ready() failed: " + ((error && error.message) || error));
      })
    );
    return promise;
  }

  /** Resolves when every promise given to ready() so far, and any added while waiting, has settled. */
  function whenReady() {
    const seen = waiting.length;
    return Promise.all(waiting).then(() => (waiting.length > seen ? whenReady() : undefined));
  }

  /**
   * Draws a scene from the timeline's own time: a linear tween on a plain object whose update
   * calls draw(seconds). `draw` must be a pure function of that time (a canvas frame, a counter).
   * The time is the tweened value: Anime.js rounds `currentTime` to whole milliseconds, which a
   * 60 fps frame is not. A timeline still at its start renders nothing when it is seeked to 0, so
   * register()'s seek paints that frame.
   */
  function clock(tl, draw, durationSeconds) {
    if (!tl || typeof tl.add !== "function" || typeof draw !== "function")
      fail("clock(tl, draw, seconds)");
    if (!(durationSeconds > 0)) fail("clock(): the length in seconds must be > 0");
    const at = { ms: 0 };
    const to = { ms: durationSeconds * 1000, duration: durationSeconds * unit(), ease: "linear" };
    const onUpdate = () => draw(round6(at.ms / 1000));
    tl.add(at, Object.assign(to, { onUpdate }), 0);
    clocks.push(draw);
  }

  // ── Timeline registration ────────────────────────────────────────────────

  function scenes() {
    const labels = (registered && registered.labels) || {};
    return Object.keys(labels)
      .filter((name) => name.startsWith(SCENE) && name.length > SCENE.length)
      .map((name) => ({ id: name.slice(SCENE.length), at: round6(labels[name] / unit()) }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }

  /** The page's ABC score, else its declared music, else null. */
  function score() {
    const node = win.document.getElementById("mokun-score");
    const abc = node ? String(node.textContent || "").trim() : "";
    return abc ? { abc: abc } : copy(music);
  }

  function currentBpm() {
    const abc = (score() || {}).abc || "";
    const tempo = /^Q:\s*(?:\d+\/\d+\s*=\s*)?(\d+(?:\.\d+)?)/m.exec(abc);
    return music ? music.bpm : tempo ? Number(tempo[1]) : 120;
  }

  /**
   * The one registration of a page: writes the film length to `<html data-duration>`, exposes
   * `window.__mokunMotion` and plays the timeline unless the exporter drives it.
   */
  function register(tl, options) {
    if (registered) fail("register() takes exactly one timeline per page");
    if (!tl || typeof tl.seek !== "function" || !(tl.duration > 0)) {
      fail("register() needs a timeline with at least one animation");
    }
    registered = tl;
    // A looping timeline reports its cycle, not its (huge) total.
    const cycle = tl.iterationDuration > 0 ? tl.iterationDuration : tl.duration;
    const duration = round6(Math.min(cycle, tl.duration) / unit());
    const api = {
      timeline: tl,
      duration: duration,
      scenes: scenes,
      sounds: () => sounds.map(copy),
      score: score,
      whenReady: whenReady,
      seek(seconds) {
        const at = round6(Math.min(duration, Math.max(0, num(Number(seconds), 0))));
        tl.pause();
        tl.seek(round6(at * unit()));
        if (at === 0) clocks.forEach((draw) => draw(0));
      }
    };
    win.__mokunMotion = api;
    win.document.documentElement.dataset.duration = String(duration);
    if (win.__mokunVideo) return api;
    followWithAudio(tl, duration);
    if (win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      api.seek(duration);
      return api;
    }
    if (options && options.loop && tl.iterationCount === 1) {
      const done = tl.onComplete;
      tl.onComplete = (self) => {
        if (typeof done === "function") done(self);
        tl.restart();
      };
    }
    if (waiting.length) whenReady().then(() => tl.play());
    else tl.play();
    return api;
  }

  // ── Soundtrack in the preview ────────────────────────────────────────────

  /** The runtime serves a page's declared sound at the page's own path plus this suffix. */
  const SOUND_SUFFIX = ".mokun-sound.wav";
  /** How far the audio may stray from the timeline, in seconds, before it is moved. */
  const DRIFT = 0.1;

  /**
   * An <audio> that follows the timeline's time, speed and play state, so the declared sound is
   * heard with the film. Silent under the exporter (it muxes the track itself), in automation,
   * under file: and when nothing is declared; a page the runtime has no soundtrack for stays silent.
   */
  function followWithAudio(tl, duration) {
    const doc = win.document;
    const loc = win.location;
    if (win.__mokunVideo || (win.navigator && win.navigator.webdriver)) return;
    if (!loc || /^(file|about|data|blob):$/.test(loc.protocol)) return;
    if (!doc.createElement || typeof win.requestAnimationFrame !== "function") return;
    if (!sounds.length && !score()) return;
    const audio = doc.createElement("audio");
    audio.preload = "auto";
    audio.src = loc.pathname + SOUND_SUFFIX;
    let failed = false;
    let blocked = false;
    audio.addEventListener("error", () => {
      failed = true;
    });
    // Autoplay is refused until the viewer touches the page: ask again after the next gesture.
    ["pointerdown", "keydown"].forEach((name) => {
      doc.addEventListener(name, () => {
        blocked = false;
      });
    });
    const frame = () => {
      if (failed) return;
      const clock =
        typeof tl.iterationCurrentTime === "number" ? tl.iterationCurrentTime : tl.currentTime;
      const at = Math.min(duration, Math.max(0, num(clock, 0) / unit()));
      const live =
        tl.paused === false && tl.completed !== true && tl.reversed !== true && !doc.hidden;
      audio.playbackRate = Math.min(4, Math.max(0.25, num(tl.speed, 1)));
      // A playing element that is still buffering is left alone: moving it would restart the buffering.
      const settled = audio.paused || (audio.readyState >= 3 && !audio.seeking);
      if (settled && Math.abs(audio.currentTime - at) > DRIFT) audio.currentTime = at;
      if (live && audio.paused && !blocked) {
        const started = audio.play();
        if (started && started.catch) {
          started.catch((error) => {
            blocked = Boolean(error) && error.name === "NotAllowedError";
          });
        }
      } else if (!live && !audio.paused) audio.pause();
      win.requestAnimationFrame(frame);
    };
    frame();
  }

  // ── Sound and music declarations ─────────────────────────────────────────

  function sfx(name, atSeconds, options) {
    if (typeof name !== "string" || !name) fail("sfx(name, atSeconds) needs a sound name");
    if (!(atSeconds >= 0) || !Number.isFinite(atSeconds)) fail("sfx(): atSeconds must be >= 0");
    const o = options || {};
    sounds.push({ name: name, at: round6(atSeconds), gain: num(o.gain, 1), pan: num(o.pan, 0) });
    sounds.sort((a, b) => a.at - b.at);
    return atSeconds;
  }

  function setMusic(spec) {
    const o = spec || {};
    if (typeof o.style !== "string" || !o.style) fail("music({ style, bpm }) needs a style");
    if (!(o.bpm > 0)) fail("music(): bpm must be positive");
    music = { style: o.style, bpm: o.bpm };
    ["drop", "ending"].forEach((key) => {
      if (o[key] !== undefined) music[key] = o[key];
    });
    return copy(music);
  }

  function beat(count, bpm) {
    const tempo = bpm === undefined ? currentBpm() : bpm;
    if (!(tempo > 0)) fail("beat(): bpm must be positive");
    return round6((Number(count) * 60) / tempo);
  }

  // ── Spring and seeded random ─────────────────────────────────────────────

  /** Step response of a unit-mass spring released at rest from 0 towards 1 (closed form). */
  function springStep(t, omega, zeta) {
    if (zeta < 1) {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega * t);
      return 1 - decay * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
    }
    if (zeta === 1) return 1 - Math.exp(-omega * t) * (1 + omega * t);
    const root = omega * Math.sqrt(zeta * zeta - 1);
    const slow = omega * zeta - root;
    const fast = omega * zeta + root;
    return 1 - (fast * Math.exp(-slow * t) - slow * Math.exp(-fast * t)) / (fast - slow);
  }

  /**
   * An Anime.js `ease`: the spring's response stretched over the tween until it has settled
   * (within 0.1 %), then divided by that value so progress 1 lands exactly on 1.
   * `damping` and `stiffness` are the usual unit-mass spring constants.
   */
  function spring(options) {
    const o = options || {};
    const stiffness = num(o.stiffness, 100);
    const damping = num(o.damping, 12);
    if (!(stiffness > 0 && damping > 0)) fail("spring(): damping and stiffness must be > 0");
    const omega = Math.sqrt(stiffness);
    const zeta = damping / (2 * omega);
    const slowest = zeta < 1 ? zeta * omega : omega * (zeta - Math.sqrt(zeta * zeta - 1));
    const settle = Math.log(1000) / slowest;
    const end = springStep(settle, omega, zeta);
    const at = (p) => springStep(p * settle, omega, zeta) / end;
    return (progress) => (progress <= 0 ? 0 : progress >= 1 ? 1 : at(progress));
  }

  /** mulberry32: `rnd()` is in [0, 1); a string seed is hashed (FNV-1a). */
  function random(seed) {
    let a = Number.isFinite(seed) ? Math.trunc(seed) : 1;
    if (typeof seed === "string") {
      a = 0x811c9dc5;
      for (let i = 0; i < seed.length; i += 1) a = Math.imul(a ^ seed.charCodeAt(i), 0x01000193);
    }
    a >>>= 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return rnd;
  }

  // ── Camera rigs (poses planned at build time, a pure function of time) ───

  /** An Anime.js ease (function or name such as "outExpo" / "out(3)") as a function of progress. */
  function easeOf(ease) {
    if (typeof ease === "function") return ease;
    const found = /^(\w+)(?:\(([^)]*)\))?$/.exec(String(ease || "inOutCubic"));
    const make = found && (anime().eases || {})[found[1]];
    if (typeof make !== "function") return (p) => p;
    const factory = typeof make(0.5) === "function";
    return factory ? make.apply(null, found[2] ? found[2].split(",").map(Number) : []) : make;
  }

  function mixPose(from, to, u, logKey) {
    const out = {};
    Object.keys(from).forEach((key) => {
      const log = key === logKey;
      const a = log ? Math.log(from[key]) : from[key];
      const b = log ? Math.log(to[key]) : to[key];
      out[key] = log ? Math.exp(a + (b - a) * u) : a + (b - a) * u;
    });
    return out;
  }

  /**
   * Moves planned when the page is built: the pose at time t follows from the plan alone. Each
   * move adds a linear clock tween that stores how far its own range has run; the painted pose
   * folds those, so it does not depend on the order a timeline renders its children in.
   */
  function rig(home, paint, planTarget, logKey) {
    const moves = [];
    let start = home;
    let plan = home;
    const fold = (timeOf) =>
      moves.reduce((state, m) => {
        const t = timeOf(m);
        if (t <= m.at) return state;
        const u = m.ease((t - m.at) / m.dur);
        return t >= m.at + m.dur ? m.to : mixPose(m.from, m.to, u, logKey);
      }, start);
    const show = () => paint(fold((m) => m.t));
    const cam = {
      pose: (t) => fold(() => t),
      apply: (t) => paint(fold(() => t)),
      end: () => moves.reduce((last, m) => Math.max(last, m.at + m.dur), 0),
      set(p) {
        start = plan = planTarget(p || {}, plan);
        show();
        return cam;
      },
      to(tl, at, p) {
        const o = p || {};
        const [from, dur] = [Math.max(0, num(at, 0)), Math.max(1e-3, num(o.duration, 0.8))];
        const move = { at: from, dur: dur, t: from, ease: easeOf(o.ease), from: plan };
        move.to = plan = planTarget(o, plan);
        moves.push(move);
        moves.sort((a, b) => a.at - b.at);
        const clock = {
          get t() {
            return move.t;
          },
          set t(value) {
            move.t = value;
            show();
          }
        };
        const params = { t: [from, from + dur], duration: dur * unit(), ease: "linear" };
        if (tl) tl.add(clock, params, from * unit());
        return cam;
      }
    };
    show();
    return cam;
  }

  function lookup(root, selector, what) {
    const find = (scope) =>
      typeof selector === "string" ? scope.querySelector(selector) : selector;
    const el = find(root) || find(win.document);
    if (!el) fail(what + ": no element " + selector);
    return el;
  }

  const dim = (value, live, last) => num(value, num(live, last));
  const stage = (o) => [dim(o.width, win.innerWidth, 1920), dim(o.height, win.innerHeight, 1080)];

  /**
   * 2D camera over one world element: a focus point and a zoom (interpolated in log space).
   * cam.to(tl, atSeconds, { fit: el, pad, duration, ease }) or { focus: [x, y], zoom, anchor }.
   */
  function camera(world, options) {
    const el = lookup(win.document, world, "camera");
    const [width, height] = stage(options || {});
    el.style.transformOrigin = "0 0";
    const paint = (s) => {
      const k = Math.exp(s.lz);
      el.style.transform = `translate(${s.ax - k * s.fx}px, ${s.ay - k * s.fy}px) scale(${k})`;
    };
    const boxOf = (target) => {
      const wr = el.getBoundingClientRect();
      const r = lookup(el, target, "camera").getBoundingClientRect();
      const k = wr.width / (el.offsetWidth || width) || 1;
      const [x, y, w, h] = [r.left - wr.left, r.top - wr.top, r.width, r.height].map((v) => v / k);
      return { x: x, y: y, w: w, h: h };
    };
    const planTarget = (p, from) => {
      const out = copy(from);
      if (p.anchor) [out.ax, out.ay] = p.anchor;
      if (p.focus) [out.fx, out.fy] = p.focus;
      if (p.zoom) out.lz = Math.log(p.zoom);
      if (p.fit) {
        const b = boxOf(p.fit);
        const pad = num(p.pad, 80);
        out.fx = b.x + b.w / 2;
        out.fy = b.y + b.h / 2;
        out.lz = Math.log(p.zoom || Math.min(width / (b.w + 2 * pad), height / (b.h + 2 * pad)));
      }
      return out;
    };
    const [cx, cy] = [width / 2, height / 2];
    return rig({ fx: cx, fy: cy, lz: 0, ax: cx, ay: cy }, paint, planTarget);
  }

  /** Camera position and orthonormal right / up / forward of a pose (page y grows downwards). */
  function frame(s) {
    const pitch = Math.max(-89, Math.min(89, s.pitch)) * RAD;
    const yaw = s.yaw * RAD;
    const eye = [
      s.x + s.dist * Math.sin(yaw) * Math.cos(pitch),
      s.y - s.dist * Math.sin(pitch),
      s.z + s.dist * Math.cos(yaw) * Math.cos(pitch)
    ];
    const norm = (v) => v.map((x) => x / (Math.hypot(v[0], v[1], v[2]) || 1));
    const cross = (a, b) =>
      [0, 1, 2].map((k) => a[(k + 1) % 3] * b[(k + 2) % 3] - a[(k + 2) % 3] * b[(k + 1) % 3]);
    const f = norm([s.x - eye[0], s.y - eye[1], s.z - eye[2]]);
    const right = norm(cross([0, -1, 0], f));
    const up = cross(f, right);
    const [c, n] = [Math.cos(s.roll * RAD), Math.sin(s.roll * RAD)];
    return [eye, right.map((x, i) => x * c + up[i] * n), up.map((x, i) => x * c - right[i] * n), f];
  }

  /** Where an element sits in the world: its layout box carried through the transforms between. */
  function locate(world, node) {
    let matrix = new DOMMatrix();
    for (let n = node; n && n !== world; n = n.offsetParent) {
      const cs = win.getComputedStyle(n);
      let local = new DOMMatrix().translate(n.offsetLeft || 0, n.offsetTop || 0);
      if (cs.transform && cs.transform !== "none") {
        const [ox, oy, oz] = cs.transformOrigin.split(" ").map(parseFloat);
        local = local.translate(ox, oy, oz || 0).multiply(new DOMMatrix(cs.transform));
        local = local.translate(-ox, -oy, -(oz || 0));
      }
      matrix = local.multiply(matrix);
    }
    const c = matrix.transformPoint(new DOMPoint(node.offsetWidth / 2, node.offsetHeight / 2, 0));
    return { x: c.x, y: c.y, z: c.z, w: node.offsetWidth, h: node.offsetHeight };
  }

  /**
   * Camera in a CSS 3D page world (children placed with translate3d / rotate). A pose is a target
   * (point [x, y, z] or element), a distance, yaw / pitch / roll in degrees and a field of view;
   * `perspective` is the flat page's CSS perspective in px. cam.to(tl, at, pose) moves on arcs.
   */
  function space(world, options) {
    const o = options || {};
    const el = lookup(win.document, world, "space");
    const [width, height] = stage(o);
    const flat = (fov) => height / 2 / Math.tan((fov * RAD) / 2);
    const fov0 =
      o.perspective > 0 ? (2 * Math.atan(height / 2 / o.perspective)) / RAD : num(o.fov, 35);
    const parent = el.parentElement;
    if (win.getComputedStyle && win.getComputedStyle(el).position === "static") {
      el.style.position = "absolute";
    }
    const box = { left: "0px", top: "0px", width: width + "px", height: height + "px" };
    Object.assign(el.style, box, { transformOrigin: "0 0 0", transformStyle: "preserve-3d" });
    if (parent) parent.style.perspectiveOrigin = `${width / 2}px ${height / 2}px`;
    const [cx, cy] = [width / 2, height / 2];
    const rest = { x: cx, y: cy, z: 0, dist: flat(fov0), yaw: 0, pitch: 0, roll: 0, fov: fov0 };
    const paint = (s) => {
      const [eye, r, u, f] = frame(s);
      const rows = [r, u.map((x) => -x), f.map((x) => -x)];
      const d = flat(s.fov);
      const dot = (row) => row[0] * eye[0] + row[1] * eye[1] + row[2] * eye[2];
      const move = rows.map((row, i) => [cx, cy, d][i] - dot(row));
      const cols = [0, 1, 2].flatMap((c) => [rows[0][c], rows[1][c], rows[2][c], 0]);
      el.style.transform = `matrix3d(${cols.concat(move, [1]).map((x) => +x.toFixed(6))})`;
      if (parent) parent.style.perspective = d.toFixed(3) + "px";
    };
    const planTarget = (p, from) => {
      const out = copy(from);
      if (p.fov != null) out.fov = p.fov;
      if (p.flat) Object.assign(out, rest, { fov: out.fov, dist: flat(out.fov) });
      const subject = p.fit || p.target;
      if (Array.isArray(subject))
        Object.assign(out, { x: subject[0], y: subject[1], z: subject[2] || 0 });
      else if (subject != null) {
        const b = locate(el, lookup(el, subject, "space"));
        const pad = num(p.pad, 80);
        Object.assign(out, { x: b.x, y: b.y, z: b.z });
        const span = Math.max(b.h + 2 * pad, ((b.w + 2 * pad) * height) / width);
        if (p.fit) out.dist = span / 2 / Math.tan((out.fov * RAD) / 2);
      }
      ["yaw", "pitch", "roll"].forEach((key) => {
        if (p[key] != null) out[key] = p[key];
      });
      if (p.distance != null) out.dist = p.distance;
      if (p.dolly != null) out.dist *= p.dolly;
      return out;
    };
    return rig(rest, paint, planTarget, "dist");
  }

  win.MokunMotion = { register, scenes, sfx, sounds: () => sounds.map(copy), music: setMusic };
  Object.assign(win.MokunMotion, { score, beat, spring, random, camera, space, clock, ready });
})();
