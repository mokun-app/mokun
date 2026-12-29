/**
 * Paints one frame of the drawing desk on a 2D canvas: the drifting
 * blueprint grid, the floating sheet with its depth layers (guides, sketch,
 * code panel) and the dimension marks. The clock lives in the caller.
 * Mirrors Mac `DesignGeneratingCanvas.swift`.
 */

import type { PageKind } from "./design-generating-compositions.js";
import { roundedRectPath } from "./design-canvas-path.js";
import { BLUEPRINT_GRID } from "./DesignBlueprintGrid.js";
import { makeOutline, trimOutline, type Point, type Rect } from "./design-generating-outline.js";
import { paintRibbon, ribbonRect } from "./design-generating-ribbon.js";
import type { SourceFlow } from "./design-generating-source-flow.js";
import {
  sheetFloat,
  sheetRect,
  sketchFrame,
  type DimensionMark,
  type GuideMark,
  type SketchItem
} from "./design-generating-sketch.js";
import {
  fontStacks,
  opacity,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  type ThemePalette
} from "../../ui/theme/tokens.js";

/** How far each layer follows the sheet's depth shift. */
const DEPTH = { grid: -0.6, guides: 0.6, items: 1, ribbon: 1.5 } as const;

/** Light wash over fills; white is the one literal the token ratchet allows. */
const SHEEN = "#ffffff";

export interface ScenePaint {
  width: number;
  height: number;
  time: number;
  seed: number;
  kind?: PageKind | undefined;
  build: number | null;
  /** False paints the finished sketch at rest: no float, sheen or blink. */
  animated: boolean;
  mode: ThemeMode;
  palette: ThemePalette;
  fileName: string;
  flow: SourceFlow | null;
  /** A canvas of the same pixel size, for masking the grid. */
  layer: CanvasRenderingContext2D;
}

export function paintScene(ctx: CanvasRenderingContext2D, scene: ScenePaint): void {
  const { width, height, animated, palette } = scene;
  ctx.clearRect(0, 0, width, height);
  const sheet = sheetRect({ width, height });
  const frame = sketchFrame(
    scene.time,
    scene.seed,
    sheet.width / Math.max(sheet.height, 1),
    scene.build,
    scene.kind
  );
  const motion = sheetFloat(animated ? scene.time : 0);
  const shift = animated ? motion.parallax : { dx: 0, dy: 0 };
  paintGrid(ctx, scene, animated ? scene.time : 0, shift);
  ctx.save();
  if (animated) {
    const cx = sheet.x + sheet.width / 2;
    const cy = sheet.y + sheet.height / 2;
    ctx.translate(cx + motion.offset.width, cy + motion.offset.height);
    ctx.rotate(motion.angle);
    ctx.translate(-cx, -cy);
  }
  const layer = (depth: number, paint: () => void): void => {
    ctx.save();
    ctx.translate(shift.dx * depth, shift.dy * depth);
    paint();
    ctx.restore();
  };
  paintSheet(ctx, sheet, palette);
  layer(DEPTH.guides, () =>
    paintGuides(ctx, frame.guides, sheet, animated ? scene.time : 0, palette)
  );
  layer(DEPTH.items, () => {
    for (const item of frame.items) paintItem(ctx, item, sheet, scene);
    for (const mark of frame.dimensions)
      if (mark.alpha > 0.01) paintDimension(ctx, mark, sheet, palette);
  });
  const { flow } = scene;
  if (flow && !flow.isEmpty) {
    layer(DEPTH.ribbon, () =>
      paintRibbon(ctx, {
        rect: ribbonRect(sheet),
        fileName: scene.fileName,
        frame: flow.frame(animated ? scene.time : Number.MAX_SAFE_INTEGER),
        time: scene.time,
        animated,
        palette
      })
    );
  }
  ctx.restore();
}

/** The grid drifts diagonally by one major cell per cycle, so it never visibly restarts. */
function paintGrid(
  ctx: CanvasRenderingContext2D,
  scene: ScenePaint,
  time: number,
  parallax: { dx: number; dy: number }
): void {
  const { width, height, palette, layer } = scene;
  const { cell, majorEvery, minorAlpha, majorAlpha } = BLUEPRINT_GRID;
  const major = cell * majorEvery;
  const originX = (time * 1.2 + parallax.dx * DEPTH.grid) % major;
  const originY = (time * 0.7 + parallax.dy * DEPTH.grid) % major;
  layer.clearRect(0, 0, width, height);
  const lines = (vertical: boolean, minor: boolean): void => {
    layer.beginPath();
    const limit = vertical ? width : height;
    let at = (vertical ? originX : originY) - major;
    for (let step = 0; at <= limit; step += 1, at += cell) {
      if ((step % majorEvery !== 0) !== minor) continue;
      if (vertical) {
        layer.moveTo(at, 0);
        layer.lineTo(at, height);
      } else {
        layer.moveTo(0, at);
        layer.lineTo(width, at);
      }
    }
    layer.strokeStyle = withAlpha(palette.ink, minor ? minorAlpha : majorAlpha);
    layer.lineWidth = minor ? 0.5 : 0.75;
    layer.stroke();
  };
  for (const vertical of [true, false]) for (const minor of [true, false]) lines(vertical, minor);
  layer.save();
  layer.globalCompositeOperation = "destination-in";
  const fade = layer.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.3,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.62
  );
  fade.addColorStop(0, withAlpha(palette.ink, 1));
  fade.addColorStop(1, withAlpha(palette.ink, opacity.tint));
  layer.fillStyle = fade;
  layer.fillRect(0, 0, width, height);
  layer.restore();
  ctx.drawImage(layer.canvas, 0, 0, width, height);
}

function paintSheet(ctx: CanvasRenderingContext2D, sheet: Rect, palette: ThemePalette): void {
  roundedRectPath(ctx, { ...sheet, y: sheet.y + 6 }, radii.card);
  ctx.fillStyle = withAlpha(palette.ink, opacity.subtleFill);
  ctx.fill();
  roundedRectPath(ctx, sheet, radii.card);
  ctx.fillStyle = withAlpha(palette.panelBackground, opacity.nearSolid);
  ctx.fill();
  ctx.strokeStyle = palette.borderSoft;
  ctx.lineWidth = 1;
  ctx.stroke();
}

const place = (point: Point, sheet: Rect): Point => ({
  x: sheet.x + point.x * sheet.width,
  y: sheet.y + point.y * sheet.height
});

function tracePath(ctx: CanvasRenderingContext2D, strokes: readonly Point[][], sheet: Rect): void {
  ctx.beginPath();
  for (const stroke of strokes) {
    stroke.forEach((point, index) => {
      const at = place(point, sheet);
      if (index === 0) ctx.moveTo(at.x, at.y);
      else ctx.lineTo(at.x, at.y);
    });
  }
}

/** Dashed guides, drifting barely perceptibly. */
function paintGuides(
  ctx: CanvasRenderingContext2D,
  guides: readonly GuideMark[],
  sheet: Rect,
  time: number,
  palette: ThemePalette
): void {
  ctx.save();
  ctx.setLineDash([4, 5]);
  ctx.lineDashOffset = -time * 1.5;
  ctx.lineWidth = 0.75;
  for (const guide of guides) {
    if (guide.alpha <= 0.01) continue;
    ctx.beginPath();
    if (guide.axis === "vertical") {
      const x = sheet.x + guide.position * sheet.width;
      ctx.moveTo(x, sheet.y);
      ctx.lineTo(x, sheet.y + sheet.height * guide.extent);
    } else {
      const y = sheet.y + guide.position * sheet.height;
      ctx.moveTo(sheet.x, y);
      ctx.lineTo(sheet.x + sheet.width * guide.extent, y);
    }
    ctx.strokeStyle = withAlpha(palette.inkMuted, 0.4 * guide.alpha);
    ctx.stroke();
  }
  ctx.restore();
}

function paintItem(
  ctx: CanvasRenderingContext2D,
  item: SketchItem,
  sheet: Rect,
  scene: ScenePaint
): void {
  const { palette } = scene;
  const outline = makeOutline(
    item.kind,
    item.rect,
    sheet.width / Math.max(sheet.height, 1),
    item.pulse
  );
  const tint = item.fill * item.alpha;
  tracePath(ctx, [outline.fill], sheet);
  if (item.tone === "soft") ctx.fillStyle = withAlpha(palette.borderSoft, 0.8 * tint);
  else if (item.tone === "panel") ctx.fillStyle = withAlpha(palette.ink, 0.07 * tint);
  else if (item.tone === "accent") ctx.fillStyle = withAlpha(palette.accent, tint);
  if (item.tone !== "outline") ctx.fill();
  if (scene.animated && tint > 0.15) paintSheen(ctx, item, tint, outline.fill, sheet, scene);
  if (item.draw <= 0) return;
  tracePath(ctx, trimOutline(outline, item.draw), sheet);
  ctx.strokeStyle = withAlpha(
    item.tone === "accent" ? palette.accent : palette.inkSecondary,
    0.8 * item.alpha
  );
  ctx.lineWidth = item.kind === "bar" ? 1 : 1.25;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

/** A light wash sliding over every fill: across a text bar quickly, across the whole sheet slowly. */
function paintSheen(
  ctx: CanvasRenderingContext2D,
  item: SketchItem,
  tint: number,
  fill: readonly Point[],
  sheet: Rect,
  scene: ScenePaint
): void {
  const points = fill.map((point) => place(point, sheet));
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const width = Math.max(...xs) - minX;
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const lift = scene.mode === "dark" ? 0.08 : 0.3;
  const isBar = item.kind === "bar";
  const position = isBar ? item.shimmer : ((scene.time * 0.05) % 1) * 1.8 - 0.4;
  const origin = isBar ? minX : sheet.x;
  const span = isBar ? width : sheet.width;
  const half = isBar ? 0.25 : 0.14;
  const gradient = ctx.createLinearGradient(
    origin + span * (position - half),
    midY,
    origin + span * (position + half),
    midY
  );
  gradient.addColorStop(0, withAlpha(SHEEN, 0));
  gradient.addColorStop(0.5, withAlpha(SHEEN, (isBar ? lift : lift * 0.6) * tint));
  gradient.addColorStop(1, withAlpha(SHEEN, 0));
  ctx.fillStyle = gradient;
  ctx.fill();
}

function paintDimension(
  ctx: CanvasRenderingContext2D,
  mark: DimensionMark,
  sheet: Rect,
  palette: ThemePalette
): void {
  ctx.save();
  ctx.globalAlpha *= mark.alpha;
  const from = place(mark.from, sheet);
  const to = place(mark.to, sheet);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.max(Math.hypot(dx, dy), 1);
  const normal = { x: (-dy / length) * 4, y: (dx / length) * 4 };
  const slash = { x: (dx / length) * 3, y: (dy / length) * 3 };
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  for (const end of [from, to]) {
    ctx.moveTo(end.x - normal.x - slash.x, end.y - normal.y - slash.y);
    ctx.lineTo(end.x + normal.x + slash.x, end.y + normal.y + slash.y);
  }
  ctx.strokeStyle = withAlpha(palette.inkSecondary, opacity.strong);
  ctx.lineWidth = 0.75;
  ctx.lineCap = "butt";
  ctx.stroke();
  ctx.font = `500 ${typeScale.micro}px ${fontStacks.mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const metrics = ctx.measureText(mark.label);
  const textHeight =
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || typeScale.micro;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  roundedRectPath(
    ctx,
    {
      x: middle.x - metrics.width / 2 - 4,
      y: middle.y - textHeight / 2 - 1,
      width: metrics.width + 8,
      height: textHeight + 2
    },
    radii.thumbnail
  );
  ctx.fillStyle = palette.panelBackground;
  ctx.fill();
  ctx.fillStyle = palette.inkSecondary;
  ctx.fillText(mark.label, middle.x, middle.y);
  ctx.restore();
}
