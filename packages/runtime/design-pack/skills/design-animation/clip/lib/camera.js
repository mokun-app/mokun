// World camera CAM: an explainer is not "scenes plus transitions" but one continuous world canvas and one camera.
// Rule: the camera is computed from film time (or scene time) alone and the scene is redrawn per frame from the camera vector, so zooms stay sharp (no 1920 px bitmap scaled 20 times).
//       The engine keeps drawing the previous scene by t during a transition, so "the last shot's camera keeps pushing" holds by construction.
// cam = { x, y, z, r }: world point (x,y) sits at the frame centre, zoom z (>1 is closer), rotation r (radians) about the centre. Defaults x=960, y=540, z=1, r=0.
(() => {
let W = 1920, H = 1080; U.onStage((w, h) => { W = w; H = h; });   // the canvas size follows U.setStage (default 1920×1080)
const { lerp } = U;
const CAM = window.CAM = {};
const n = cam => ({ x: cam.x ?? W / 2, y: cam.y ?? H / 2, z: cam.z ?? 1, r: cam.r || 0 });

// Apply the camera transform to c (no save/restore: the caller does it)
CAM.apply = (c, cam) => { const k = n(cam); c.translate(W / 2, H / 2); if (k.r) c.rotate(k.r); c.scale(k.z, k.z); c.translate(-k.x, -k.y); };
// Draw fn(c) under the camera, with its own save/restore
CAM.with = (c, cam, fn) => { c.save(); CAM.apply(c, cam); fn(c); c.restore(); };
// world → screen / screen → world
CAM.toScreen = (cam, x, y) => { const k = n(cam); let dx = (x - k.x) * k.z, dy = (y - k.y) * k.z; if (k.r) { const cs = Math.cos(k.r), sn = Math.sin(k.r); [dx, dy] = [dx * cs - dy * sn, dx * sn + dy * cs]; } return [W / 2 + dx, H / 2 + dy]; };

// ---------- zoom ----------
// Log interpolation: z0→z1 multiplies the scale by the same factor each frame, which reads as constant-speed travel through scale; linear interpolation is slow first and abrupt last. Every push and pull uses it.
CAM.zlerp = (z0, z1, e) => z0 * Math.pow(z1 / z0, e);
// Smallest zoom for "enter through a circular opening of radius r" to cover the whole screen by the end of the move: the distance from the opening's centre to the farthest screen corner / r.
// With the opening at the screen centre that is about 1101/r. Smaller and the last frame does not cover the screen, which shows as a jump.
CAM.coverZoom = (r, cx = W / 2, cy = H / 2) => Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy)) / r;
// Camera that shows world point (wx,wy) at screen (sx,sy) at zoom z; used to glide something to the centre while pushing in.
CAM.anchor = (wx, wy, z, sx, sy) => ({ x: wx - (sx - W / 2) / z, y: wy - (sy - H / 2) / z, z });
// Push into a world point: from the base camera, the zoom is log-interpolated to Z (progress e); the point moves on screen from where it was to the screen centre (progress k, default e; k=0 pushes in place).
// Used for diving into a node (y1), pushing a photo to full screen before a hard cut (y2) and pushing on the latest data point (t3, k=0).
CAM.pushTo = (base, wx, wy, Z, e, k = e, to = [W / 2, H / 2]) => {
  const s0 = CAM.toScreen(base, wx, wy), z = CAM.zlerp(n(base).z, Z, e);
  return CAM.anchor(wx, wy, z, lerp(s0[0], to[0], k), lerp(s0[1], to[1], k));
};

// ---------- keyframes ----------
// keys = [{t, x, y, z, r, ease}]; ease applies from the previous key to this one (default cubicInOut); z is log-interpolated.
// Panning along a path (the Vox desk, a whiteboard pan or whip) is a list of keyframes: sineInOut for smooth moves, cubicInOut plus motion blur for long jumps, MO.longTail to chase along a line.
CAM.at = (keys, t) => {
  if (t <= keys[0].t) return { ...keys[0] };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.t) { const e = (b.ease || MO.cubicInOut)(MO.seg(t, a.t, b.t));
      return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), z: CAM.zlerp(a.z, b.z, e), r: lerp(a.r || 0, b.r || 0, e), v: e }; }
  }
  return { ...keys[keys.length - 1] };
};

// ---------- parallax ----------
// d=1 is the subject plane, d<1 far, d>1 near. A far layer's offset is linear in d and its scale z^d: on a deep push the background barely moves, which is the depth cue (Kurzgesagt-style 5-layer parallax).
CAM.layer = (c, cam, d, fn) => { const k = n(cam); c.save(); CAM.apply(c, { x: lerp(W / 2, k.x, d), y: lerp(H / 2, k.y, d), z: Math.pow(k.z, d) }); fn(c); c.restore(); };

// ---------- motion ----------
// The camera's instantaneous speed on screen (pixels per frame at 60 fps): camFn(t) → cam. Feeds motionBlur.
CAM.velocity = (camFn, t, dt = 1 / 60) => { const a = camFn(t), b = camFn(t - dt); const z = n(a).z; return [(n(a).x - n(b).x) * z, (n(a).y - n(b).y) * z]; };
// Motion blur: stack the whole frame n times along the velocity (fast pans and whips; below 1.5 px it falls back to one draw). The blur length should stay shorter than the camera move.
CAM.motionBlur = (c, src, vx, vy, k = 7) => {
  const sp = Math.hypot(vx, vy); if (sp < 1.5) { c.drawImage(src, 0, 0); return; }
  c.save(); for (let i = 0; i < k; i++) { const q = i / (k - 1) - 0.5; c.globalAlpha = i === 0 ? 1 : 1 / (i + 1); c.drawImage(src, -vx * q, -vy * q); } c.restore();
};
// Handheld drift: two sines of different periods (continuous time, no flicker); returns [dx, dy] in pixels
CAM.drift = (t, amp = 6, seed = 0) => [amp * Math.sin(t * 0.9 + seed) + amp * 0.4 * Math.sin(t * 2.3 + seed * 2), amp * 0.7 * Math.sin(t * 1.1 + seed * 3)];
})();
