/**
 * The charts of an editable deck slide: the page lists its `data-mokun-chart`
 * elements (`deck-chart-script.ts`), each declaration is checked here
 * (`tools/chart/design-chart-declaration.ts`), the page resolves the colors of the
 * ones taken and marks them native, and the export writes them as PowerPoint
 * charts (`artifact-export-pptx-charts.ts`). A chart that is refused — no data
 * block, a declaration that breaks a rule, an element the page rotates or fades
 * — stays in the slide's pictures and text as before, and the export note says
 * which slide and why.
 */

import {
  parseDesignChartDeclaration,
  type DesignChartDeclaration,
  type DesignChartRefusalReason
} from "../chart/design-chart-declaration.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import { chartColorHex, type ChartLook, type SlideChart } from "./artifact-export-pptx-charts.js";
import { DECK_CHART_API, type DeckChartRead } from "../deck/deck-chart-script.js";
import type { DeckSlideText } from "../deck/deck-slide-text-script.js";

/** Why a chart element stayed a picture: the declaration's refusal, no data block, or a page the frame cannot follow. */
export type ChartFallbackReason = DesignChartRefusalReason | "block" | "layout";

export interface ChartFallback {
  /** One-based. */
  slide: number;
  reason: ChartFallbackReason;
}

export interface SlideChartRead {
  charts: SlideChart[];
  refused: ChartFallbackReason[];
}

/**
 * How far each fallback series color is tinted toward white: the colors a
 * declaration leaves out are shades of the chart's own text color.
 * @provenance design
 */
const FALLBACK_TINTS = [0, 0.4, 0.65, 0.8, 0.88, 0.93];

function tint(hex: string, share: number): string {
  const channel = (at: number): string =>
    Math.round(parseInt(hex.slice(at, at + 2), 16) * (1 - share) + 255 * share)
      .toString(16)
      .padStart(2, "0");
  return (channel(0) + channel(2) + channel(4)).toUpperCase();
}

/** The color texts of a declaration the page has to resolve, in the order `withColors` takes them back. */
function declaredColors(declaration: DesignChartDeclaration): string[] {
  return [
    ...declaration.seriesColors.filter((color): color is string => color !== null),
    ...declaration.pointColors,
    ...(declaration.axis.grid ? [declaration.axis.grid] : []),
    ...(declaration.axis.line ? [declaration.axis.line] : []),
    ...(declaration.style.plot ? [declaration.style.plot] : [])
  ];
}

/** The declaration with each color text replaced by what the page resolved it to (hex; unresolved ones are left to the fallback). */
function withColors(
  declaration: DesignChartDeclaration,
  resolved: ReadonlyArray<string | null>
): DesignChartDeclaration {
  let at = 0;
  const next = (): string | null => {
    const hex = resolved[at++];
    return hex ? `#${hex}` : null;
  };
  const seriesColors = declaration.seriesColors.map((color) => (color === null ? null : next()));
  const pointColors = declaration.pointColors.map(() => next() ?? "");
  const axis = { ...declaration.axis };
  delete axis.grid;
  delete axis.line;
  const grid = declaration.axis.grid ? next() : null;
  const line = declaration.axis.line ? next() : null;
  const { plot: declaredPlot, ...style } = declaration.style;
  const plot = declaredPlot ? next() : null;
  return {
    ...declaration,
    seriesColors,
    pointColors,
    axis: { ...axis, ...(grid ? { grid } : {}), ...(line ? { line } : {}) },
    style: plot ? { ...style, plot } : style
  };
}

function lookOf(read: DeckChartRead): ChartLook {
  const text = chartColorHex(read.look.textColor) ?? "000000";
  return {
    fontFace: read.look.fontFace,
    fontSizePx: read.look.fontSizePx,
    textColor: text,
    palette: FALLBACK_TINTS.map((share) => tint(text, share))
  };
}

/**
 * The charts a slide declares. Those taken are marked native in the page, so
 * the text and layer reads that follow leave their drawing out; call
 * {@link releaseSlideCharts} when the slide stays one picture after all.
 */
export async function readSlideCharts(page: RenderPage, index: number): Promise<SlideChartRead> {
  const reads = await page.evaluate<DeckChartRead[]>(`${DECK_CHART_API}.slide(${index})`);
  const refused: ChartFallbackReason[] = [];
  const taken: Array<{ read: DeckChartRead; declaration: DesignChartDeclaration }> = [];
  for (const read of reads) {
    if (read.unfit) refused.push("layout");
    else if (read.text === null) refused.push("block");
    else {
      const parsed = parseDesignChartDeclaration(read.text);
      if (parsed.ok) taken.push({ read, declaration: parsed.declaration });
      else refused.push(parsed.reason);
    }
  }
  if (taken.length === 0) return { charts: [], refused };
  const specs = taken.map(({ read, declaration }) => ({
    index: read.index,
    colors: declaredColors(declaration)
  }));
  const accepted = await page.evaluate<Array<{ index: number; colors: Array<string | null> }>>(
    `${DECK_CHART_API}.accept(${JSON.stringify(specs)})`
  );
  const charts = taken.map(({ read, declaration }, at) => ({
    id: read.index,
    declaration: withColors(declaration, accepted[at]?.colors ?? []),
    look: lookOf(read),
    x: read.x,
    y: read.y,
    w: read.w,
    h: read.h
  }));
  return { charts, refused };
}

export async function releaseSlideCharts(page: RenderPage): Promise<void> {
  await page.evaluate(`${DECK_CHART_API}.release()`);
}

/**
 * The text the charts of the slides show, as text boxes, so the deck's font
 * embedding sees the typefaces and characters the charts use (labels, names,
 * digits) the way it sees any other text.
 */
export function chartFontUsage(charts: readonly SlideChart[]): DeckSlideText {
  const boxes = charts.map(({ declaration, look, x, y, w, h }) => {
    const { spec, axis } = declaration;
    const text = [
      ...spec.categories,
      ...spec.series.map((series) => series.name),
      axis.title ?? "",
      spec.unit ?? "",
      "0123456789.,-+%"
    ].join(" ");
    return {
      x,
      y,
      w,
      h,
      wrap: true,
      rtl: false,
      indentPx: 0,
      paragraphs: [
        {
          runs: [
            {
              text,
              font: look.fontFace,
              sizePx: look.fontSizePx,
              bold: false,
              italic: false,
              underline: false,
              strike: false,
              color: look.textColor,
              alpha: 1,
              spacingPx: 0
            }
          ],
          align: "left" as const,
          lineHeightPx: look.fontSizePx,
          spaceBeforePx: 0,
          level: 0
        }
      ]
    };
  });
  return { width: 0, height: 0, boxes };
}
