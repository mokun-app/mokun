/**
 * The capture half of the editable deck export: the deck stage rendered slide
 * by slide into background picture, layers, text boxes, charts and tables,
 * within the export's time budgets.
 */

import { FINISH_ANIMATIONS_SCRIPT } from "../browser-verify/render-page.js";
import { withArtifactPage, type RenderPage } from "../browser-verify/render-export.js";
import {
  captureSlideLayers,
  installLayerScript,
  placeNatives,
  type SlideLayer
} from "./artifact-export-pptx-layers.js";
import {
  chartFontUsage,
  readSlideCharts,
  releaseSlideCharts,
  type ChartFallback
} from "./artifact-export-pptx-chart-capture.js";
import {
  readSlideTables,
  releaseSlideTables,
  tableFontUsage,
  type TableFallback
} from "./artifact-export-pptx-table-capture.js";
import type { SlideTable } from "./artifact-export-pptx-tables.js";
import type { SlideChart } from "./artifact-export-pptx-charts.js";
import { keepSlideLinks } from "./artifact-export-pptx-links.js";
import { compactPng } from "./artifact-export-pptx-png.js";
import { CAPTURE_SCALE } from "./artifact-export-pptx-sources.js";
import {
  installTemplateHide,
  withLayoutPartsShown,
  type DeckTemplate
} from "./artifact-export-pptx-template.js";
import { DECK_CHART_HIDE_CSS, DECK_CHART_SCRIPT } from "../deck/deck-chart-script.js";
import { DECK_TABLE_HIDE_CSS, DECK_TABLE_SCRIPT } from "../deck/deck-table-script.js";
import { collectDeckFonts, type DeckFonts } from "../deck/deck-font-collect.js";
import {
  DECK_SLIDE_TEXT_SCRIPT,
  DECK_TEXT_HIDE_CSS,
  type DeckSlideText
} from "../deck/deck-slide-text-script.js";

/** The stage's design canvas: slides are laid out and captured at this viewport. */
export const STAGE_WIDTH_PX = 1920; // @provenance design
export const STAGE_HEIGHT_PX = 1080; // @provenance design
const MAX_EDITABLE_SLIDES = 200; // @provenance cap
/**
 * Safety caps on one editable export. The work scales with the deck's slide
 * count (up to MAX_EDITABLE_SLIDES) and an export is a rare, user-requested
 * action, so the budgets are not learned.
 */
/**
 * After this long the remaining slides are captured as pictures without reading their text.
 * @provenance cap
 */
const TEXT_BUDGET_MS = 90_000;
/**
 * The whole capture gives up here and the caller exports pictures instead.
 * @provenance cap
 */
const CAPTURE_BUDGET_MS = 240_000;
/**
 * The render context closes here: a slide still in flight at the budget gets a minute to finish.
 * @provenance derived
 */
const CAPTURE_DEADLINE_MS = CAPTURE_BUDGET_MS + 60_000;
/**
 * Settle time after load for entrance animations and late fonts.
 * @provenance design
 */
const SETTLE_MS = 300;

export interface SlideCapture {
  /** The slide's own paint: what no layer or text box holds. */
  image: Buffer;
  text: DeckSlideText | null;
  layers?: readonly SlideLayer[];
  /** Per unit that paints its own box: "shape", or why it stayed a picture. */
  boxOutcomes?: readonly string[];
  /** The slide's declared charts, written as native PowerPoint charts. */
  charts?: readonly SlideChart[];
  /** The slide's tables, written as native PowerPoint tables. */
  tables?: readonly SlideTable[];
  notes: string;
  /** Template mode: the template layout the slide sits on; without one it keeps its own background. */
  templateLayout?: string;
}

/** What `captureSlides` hands over: the slides, the deck's fonts and the declared charts and tables that stayed as they were. */
export interface DeckCapture {
  slides: Array<Omit<SlideCapture, "notes">>;
  fonts: DeckFonts;
  chartFallbacks: ChartFallback[];
  tableFallbacks: TableFallback[];
}

interface SlideWork {
  index: number;
  count: number;
  started: number;
  /** False once the text budget is spent: the slide is then captured as a picture only. */
  reading: boolean;
  /** Template mode: a slide kept as a picture is shot with its layout parts shown. */
  template: boolean;
}

/**
 * One slide of the deck stage: its charts and tables taken native, its text read,
 * its painting split into layers, and the picture of what is left. The refused
 * charts and tables are reported only for a slide whose text was read.
 */
async function captureSlide(
  page: RenderPage,
  slides: ReturnType<RenderPage["locator"]>,
  { index, count, started, reading, template }: SlideWork
): Promise<{
  slide: Omit<SlideCapture, "notes">;
  chartRefused: ChartFallback["reason"][];
  tableRefused: TableFallback["reason"][];
}> {
  const read = reading ? await readSlideCharts(page, index) : { charts: [], refused: [] };
  const tableRead = reading ? await readSlideTables(page, index) : { tables: [], refused: [] };
  let charts: SlideChart[] = read.charts;
  let tables: SlideTable[] = tableRead.tables;
  const text = reading
    ? await page.evaluate<DeckSlideText>(`window.__mokunDeckText.slide(${index})`)
    : null;
  const unread = !text || text.failed;
  if (charts.length > 0 && unread) {
    await releaseSlideCharts(page);
    charts = [];
  }
  if (tables.length > 0 && unread) {
    await releaseSlideTables(page);
    tables = [];
  }
  const layered = !unread
    ? await captureSlideLayers(page, index, started + CAPTURE_BUDGET_MS)
    : null;
  if (text && layered) {
    text.boxes.forEach((box, at) => {
      const key = layered.textKeys[String(at)];
      if (key !== undefined) box.paintKey = key;
      const parent = layered.textParents[String(at)];
      if (parent !== undefined) box.parent = parent;
    });
    placeNatives(charts, layered.charts);
    placeNatives(tables, layered.tables);
  }
  keepSlideLinks(text, layered?.layers ?? [], count, tables);
  const shoot = () => slides.nth(index).screenshot({ type: "png" });
  const image = await compactPng(
    await (template && unread ? withLayoutPartsShown(page, shoot) : shoot())
  );
  return {
    slide: {
      image,
      text,
      layers: layered?.layers ?? [],
      boxOutcomes: layered?.boxOutcomes ?? [],
      charts,
      tables
    },
    chartRefused: unread ? [] : read.refused,
    tableRefused: unread ? [] : tableRead.refused
  };
}

/** Slides of the deck stage: text read, painting split into layers, the rest rendered as the background. */
export async function captureSlides(
  html: string,
  baseDir: string | undefined,
  signal: AbortSignal | undefined,
  template: DeckTemplate | null
): Promise<DeckCapture | null> {
  return withArtifactPage(
    html,
    {
      width: STAGE_WIDTH_PX,
      height: STAGE_HEIGHT_PX,
      scale: CAPTURE_SCALE,
      deadlineMs: CAPTURE_DEADLINE_MS,
      ...(baseDir ? { baseDir } : {})
    },
    async (page, load, network) => {
      await load();
      await page.waitForTimeout(SETTLE_MS);
      await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      await page.emulateMedia({ media: "print" });
      if (template) await installTemplateHide(page, template);
      const count = Number(await page.evaluate(DECK_SLIDE_TEXT_SCRIPT));
      if (!(count > 0) || count > MAX_EDITABLE_SLIDES) return null;
      await page.addStyleTag({ content: DECK_TEXT_HIDE_CSS });
      await page.addStyleTag({ content: DECK_CHART_HIDE_CSS });
      await page.addStyleTag({ content: DECK_TABLE_HIDE_CSS });
      await page.evaluate(DECK_CHART_SCRIPT);
      await page.evaluate(DECK_TABLE_SCRIPT);
      await installLayerScript(page);
      const started = Date.now();
      const slides = page.locator("[data-deck] > [data-slide]");
      const captured: Array<Omit<SlideCapture, "notes">> = [];
      const chartFallbacks: ChartFallback[] = [];
      const tableFallbacks: TableFallback[] = [];
      for (let index = 0; index < count; index += 1) {
        if (signal?.aborted || Date.now() - started > CAPTURE_BUDGET_MS) return null;
        const reading = Date.now() - started < TEXT_BUDGET_MS;
        const one = await captureSlide(page, slides, {
          index,
          count,
          started,
          reading,
          template: template !== null
        });
        captured.push(one.slide);
        chartFallbacks.push(...one.chartRefused.map((reason) => ({ slide: index + 1, reason })));
        tableFallbacks.push(...one.tableRefused.map((reason) => ({ slide: index + 1, reason })));
      }
      return {
        slides: captured,
        chartFallbacks,
        tableFallbacks,
        fonts: await collectDeckFonts(page, network, [
          ...captured.map((slide) => slide.text),
          chartFontUsage(captured.flatMap((slide) => slide.charts ?? [])),
          tableFontUsage(captured.flatMap((slide) => slide.tables ?? []))
        ])
      };
    }
  );
}
