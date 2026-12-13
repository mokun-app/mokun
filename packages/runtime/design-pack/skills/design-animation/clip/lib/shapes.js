// Flat-illustration shapes: two-tone faceting without outlines, soft glows, vertical gradients, circle paths.
(() => {
const SHAPES = window.SHAPES = {};

// Two-tone facet (no outline, the colour blocks do the shading): clip to the path, fill it in the shadow colour,
// shift it towards the light source by v and fill the highlight, then back by w and fill the base colour. A shadow
// band stays at the lower right, a thin highlight edge at the upper left.
SHAPES.flat = (c, path, base, sh, hi, v = [10, 12], w = [4, 5]) => {
  c.save(); c.clip(path);
  c.fillStyle = sh || base; c.fill(path);
  c.save(); c.translate(-v[0], -v[1]); c.fillStyle = hi || base; c.fill(path); c.restore();
  c.save(); c.translate(-v[0] + w[0], -v[1] + w[1]); c.fillStyle = base; c.fill(path); c.restore();
  c.restore();
};
// Soft glow: a radial-gradient square (light sources, signal pulses).
SHAPES.glow = (c, x, y, r, col, a = 1) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, PAINT.rgb(PAINT.hex(col), a)); g.addColorStop(1, PAINT.rgb(PAINT.hex(col), 0)); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); };
// Vertical gradient (sky).
SHAPES.vgrad = (c, y0, y1, cols) => { const g = c.createLinearGradient(0, y0, 0, y1); cols.forEach((k, i) => g.addColorStop(i / (cols.length - 1), k)); return g; };
SHAPES.circle = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, 0, Math.PI * 2); return p; };
})();
