import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// The app icon's cup as Android vector drawables: the layers of an adaptive icon (cup on the tile's
// colour) and its monochrome silhouette, derived from the one drawing app-icon.svg.

/** Share of the 108 dp canvas the cup may take: the adaptive-icon safe zone is the inner 66 dp. */
export const SAFE_SCALE = 0.6;

const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const fillOf = (tag) => /fill:\s*(#[0-9a-f]{6})/i.exec(tag)?.[1] ?? attr(tag, "fill");
const num = (n) => String(Number(n.toFixed(3)));

function circlePath(cx, cy, rx, ry) {
  return `M${num(cx - rx)},${num(cy)}a${num(rx)},${num(ry)} 0 1,0 ${num(2 * rx)},0a${num(rx)},${num(ry)} 0 1,0 ${num(-2 * rx)},0z`;
}

/** The drawn shapes of the SVG in order: pathData, fill, and the enclosing group transforms. */
export function readShapes(svg) {
  const shapes = [];
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)(g|path|ellipse|circle)\b[^>]*>/g)) {
    const [tag, closing, name] = m;
    if (name === "g") {
      if (closing) stack.pop();
      else stack.push(attr(tag, "transform"));
      continue;
    }
    if (closing) continue;
    const own = attr(tag, "transform");
    const pathData =
      name === "path"
        ? attr(tag, "d")
        : name === "ellipse"
          ? circlePath(+attr(tag, "cx"), +attr(tag, "cy"), +attr(tag, "rx"), +attr(tag, "ry"))
          : circlePath(+attr(tag, "cx"), +attr(tag, "cy"), +attr(tag, "r"), +attr(tag, "r"));
    shapes.push({ pathData, fill: fillOf(tag), transforms: [...stack, own].filter(Boolean) });
  }
  return shapes;
}

/** `translate(a b)` / `scale(s)` chain -> nested vector `<group>` attributes, outermost first. */
function groupAttrs(transform) {
  const t = /translate\(([-\d. ]+)\)/.exec(transform);
  const s = /scale\(([-\d. ]+)\)/.exec(transform);
  const [tx = 0, ty = 0] = t ? t[1].trim().split(/\s+/).map(Number) : [];
  const [sx = 1, sy = sx] = s ? s[1].trim().split(/\s+/).map(Number) : [];
  return `android:translateX="${num(tx)}" android:translateY="${num(ty)}" android:scaleX="${num(sx)}" android:scaleY="${num(sy)}" android:pivotX="0" android:pivotY="0"`;
}

const argbOf = (hex) => `#FF${hex.slice(1).toUpperCase()}`;

function vector(body, size = 108) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="100"
    android:viewportHeight="100">
${body}</vector>
`;
}

function shapeXml(shape, fillOverride) {
  const fill = fillOverride ?? argbOf(shape.fill);
  let xml = `<path android:fillColor="${fill}" android:pathData="${shape.pathData}" />\n`;
  for (const transform of [...shape.transforms].reverse()) {
    xml = `<group ${groupAttrs(transform)}>\n${xml}</group>\n`;
  }
  return xml;
}

function centered(inner) {
  const offset = (50 * (1 - SAFE_SCALE)).toFixed(3);
  return `<group android:translateX="${offset}" android:translateY="${offset}" android:scaleX="${SAFE_SCALE}" android:scaleY="${SAFE_SCALE}" android:pivotX="0" android:pivotY="0">\n${inner}</group>\n`;
}

/** The tile colour and the two vector drawables of an adaptive icon for `svg` (the tile + cup drawing). */
export function androidIconLayers(svg) {
  const tile = /<rect [^>]*fill="(#[0-9a-f]{6})"/i.exec(svg)?.[1];
  if (!tile) throw new Error("no tile rect with a fill in the icon drawing");
  const shapes = readShapes(svg);
  if (shapes.length === 0) throw new Error("no cup shapes in the icon drawing");
  const silhouette = shapes.filter((s) => s.pathData.length > 400).slice(0, 1);
  return {
    background: argbOf(tile),
    foreground: vector(centered(shapes.map((s) => shapeXml(s)).join(""))),
    monochrome: vector(centered(silhouette.map((s) => shapeXml(s, "#FF000000")).join(""))),
    // The status bar draws only the shape, white by the system: the cup silhouette fills the 24 dp box.
    notification: vector(silhouette.map((s) => shapeXml(s, "#FFFFFFFF")).join(""), 24)
  };
}

const ADAPTIVE = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;

/** Writes the adaptive icon, its monochrome layer and the notification icon into the app's resources. */
export function writeAndroidIcons(svg, resDir) {
  const { background, foreground, monochrome, notification } = androidIconLayers(svg);
  const files = {
    "drawable/ic_launcher_foreground.xml": foreground,
    "drawable/ic_launcher_monochrome.xml": monochrome,
    "drawable/ic_notification.xml": notification,
    "mipmap-anydpi/ic_launcher.xml": ADAPTIVE,
    "values/ic_launcher_background.xml": `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${background}</color>\n</resources>\n`
  };
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(resDir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return Object.keys(files);
}
