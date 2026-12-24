/**
 * A deck stage page as an editable PowerPoint: every slide is its own
 * background picture (the slide's own paint only), over it one transparent
 * picture per painting element (`artifact-export-pptx-layers.ts`; one that is
 * only a CSS box becomes a native shape, `artifact-export-pptx-box-shapes.ts`),
 * native text boxes read structurally from the rendered DOM (`deck-slide-text-script.ts`)
 * and native charts and tables (`artifact-export-pptx-chart-capture.ts`,
 * `artifact-export-pptx-table-capture.ts`), stacked in the page's paint order
 * (reordered only between parts that do not overlap, `deck-stack-order.ts`),
 * plus the slide's speaker notes. What repeats on several slides lives once in
 * a slide layout (`artifact-export-pptx-masters.ts`), or, in a project that has
 * a PowerPoint template, in that template's own masters
 * (`artifact-export-pptx-template.ts`). A card and what the DOM
 * nests inside it form one PowerPoint group wherever the paint order keeps
 * them together (`deck-group-runs.ts`). Links in the page become hyperlinks,
 * and every picture is described or marked decorative
 * (`artifact-export-pptx-links.ts`, `deck-layer-label-script.ts`). A slide
 * whose text cannot be read stays one picture; the export still succeeds and
 * says which slides those are. Rendering goes through the one artifact page
 * owner (`render-export.ts` `withArtifactPage`).
 */

import { readDeckSlideLayouts, readDeckSlideNotes } from "../../design/design-deck-notes.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { FINISH_ANIMATIONS_SCRIPT } from "../browser-verify/render-page.js";
import { withArtifactPage, type RenderPage } from "../browser-verify/render-export.js";
import { newPptxDeck, xmlSafeText } from "./artifact-export-pptx.js";
import {
  captureSlideLayers,
  installLayerScript,
  placeNatives,
  slidePartGroupCard,
  stackSlideParts,
  type SlideLayer
} from "./artifact-export-pptx-layers.js";
import { countBoxOutcomes, type BoxShapeReport } from "./artifact-export-pptx-box-shapes.js";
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
import type { TableXmlPatch } from "./artifact-export-pptx-table-borders.js";
import type { SlideChart } from "./artifact-export-pptx-charts.js";
import {
  noteGradientText,
  type GradientTextPatches
} from "./artifact-export-pptx-gradient-text.js";
import { defineLayouts, layoutName } from "./artifact-export-pptx-layouts.js";
import { planMasters } from "./artifact-export-pptx-masters.js";
import {
  placeholderPatches,
  settlePictures,
  type PlaceholderPatch
} from "./artifact-export-pptx-placeholders.js";
import { notePicturePatch, type PicturePatches } from "./artifact-export-pptx-pictures.js";
import { keepSlideLinks } from "./artifact-export-pptx-links.js";
import { compactPng } from "./artifact-export-pptx-png.js";
import { CAPTURE_SCALE } from "./artifact-export-pptx-sources.js";
import { round } from "./artifact-export-pptx-shapes.js";
import {
  partNames,
  rewriteSlides,
  writeSlideParts,
  type SlideGrouping
} from "./artifact-export-pptx-slides.js";
import {
  installTemplateHide,
  loadDeckTemplate,
  noMasterPlan,
  placeOnTemplate,
  resolveSlideLayouts,
  withLayoutPartsShown,
  type DeckTemplate,
  type DeckTemplateSource
} from "./artifact-export-pptx-template.js";
import { embedFontsInPptx } from "./artifact-export-pptx-fonts.js";
import { DECK_CHART_HIDE_CSS, DECK_CHART_SCRIPT } from "../deck/deck-chart-script.js";
import { DECK_TABLE_HIDE_CSS, DECK_TABLE_SCRIPT } from "../deck/deck-table-script.js";
import {
  collectDeckFonts,
  type DeckFonts,
  type EmbeddedFontPart
} from "../deck/deck-font-collect.js";
import { countGroups, groupRuns } from "../deck/deck-group-runs.js";
import {
  DECK_SLIDE_TEXT_SCRIPT,
  DECK_TEXT_HIDE_CSS,
  type DeckSlideText
} from "../deck/deck-slide-text-script.js";

/** The stage's design canvas: slides are laid out and captured at this viewport. */
const STAGE_WIDTH_PX = 1920; // @provenance design
const STAGE_HEIGHT_PX = 1080; // @provenance design
/**
 * PowerPoint's 16:9 slide width in inches; the height follows the stage's aspect.
 * @provenance external
 */
const SLIDE_WIDTH_IN = 40 / 3;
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

interface SlideCapture {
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

export interface EditableDeck {
  body: Buffer;
  slideCount: number;
  /** One-based slides whose text could not be read and that stay pictures. */
  pictureSlides: number[];
  /** What became of the webfonts the text uses: embedded, or reported missing. */
  fonts: DeckFonts;
  /** Declared charts that stayed pictures, with the reason. */
  chartFallbacks: ChartFallback[];
  /** Tables that stayed text boxes and pictures, with the reason. */
  tableFallbacks: TableFallback[];
  /** Units that paint their own box: how many became native shapes, and how many stayed pictures for each reason. */
  boxShapes: BoxShapeReport;
  /** Built on the project's PowerPoint template: its file name, the one-based slides without a layout of it, whether the slide is letterboxed in its frame. */
  template?: { name: string; layoutFallbacks: number[]; ratio: string; letterboxed: boolean };
}

/** The PPTX of captured slides: background picture, then layers, text boxes, charts and tables in paint order, notes last. */
export async function buildEditableDeck(
  captures: readonly SlideCapture[],
  title: string,
  fonts: readonly EmbeddedFontPart[] = [],
  template?: DeckTemplate
): Promise<Buffer> {
  const first = captures[0]?.text;
  const widthPx = first?.width || STAGE_WIDTH_PX;
  const heightPx = first?.height || STAGE_HEIGHT_PX;
  const inchPerPx = SLIDE_WIDTH_IN / widthPx;
  const deck = await newPptxDeck(title, SLIDE_WIDTH_IN, round(heightPx * inchPerPx, 6));
  const stacks = captures.map((capture) =>
    stackSlideParts(
      capture.layers ?? [],
      capture.text && !capture.text.failed ? capture.text.boxes : [],
      capture.charts ?? [],
      capture.tables ?? []
    )
  );
  const plan = template
    ? noMasterPlan(stacks)
    : planMasters(
        captures.map((capture, index) => ({ image: capture.image, parts: stacks[index]! }))
      );
  const patches: PicturePatches = new Map();
  const gradients: GradientTextPatches = new Map();
  await defineLayouts(deck, plan.layouts, inchPerPx, patches, gradients);
  const groupings: Array<SlideGrouping | undefined> = [];
  const tablePatches: TableXmlPatch[][] = [];
  const placeholders: PlaceholderPatch[][] = [];
  captures.forEach((capture, index) => {
    const { layout, moved } = plan.slides[index]!;
    const slide = deck.addSlide(
      layout === undefined ? undefined : { masterName: layoutName(layout) }
    );
    if (!capture.templateLayout && (layout === undefined || !plan.layouts[layout]!.background)) {
      slide.background = { data: `image/png;base64,${capture.image.toString("base64")}` };
    }
    const parts = settlePictures(
      stacks[index]!.filter((_, at) => !moved[at]),
      capture.templateLayout !== undefined
    );
    const names = partNames(parts);
    tablePatches.push(
      writeSlideParts(slide, parts, names, inchPerPx, (name, layer) =>
        notePicturePatch(patches, `slide:${index + 1}`, name, layer)
      )
    );
    placeholders.push(placeholderPatches(parts, names));
    parts.forEach((part, at) => {
      if ("box" in part) noteGradientText(gradients, `slide:${index + 1}`, names[at]!, part.box);
    });
    const tree = groupRuns(parts.map(slidePartGroupCard));
    groupings.push(countGroups(tree) > 0 ? { names, tree } : undefined);
    if (capture.notes) slide.addNotes(xmlSafeText(capture.notes));
  });
  const slides = rewriteSlides(
    Buffer.from(await deck.write({ outputType: "nodebuffer" })),
    groupings,
    tablePatches,
    placeholders,
    inchPerPx,
    patches,
    gradients
  );
  const onTemplate = template
    ? await placeOnTemplate(
        slides,
        captures.map((capture) => capture.templateLayout),
        template
      )
    : slides;
  return embedFontsInPptx(onTemplate, fonts);
}

/** A slide whose text could not be read: it stays one picture. */
const pictureOnly = (slide: { text: DeckSlideText | null }): boolean =>
  !slide.text || Boolean(slide.text.failed);

/** What `captureSlides` hands over: the slides, the deck's fonts and the declared charts and tables that stayed as they were. */
interface DeckCapture {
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
async function captureSlides(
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

/**
 * The editable PowerPoint of a deck-stage page, or null when the page has no
 * slides to read, the renderer is unavailable, or the capture ran out of time
 * (the caller then exports pictures).
 */
export async function exportEditableDeck(
  html: string,
  options: { title: string; baseDir?: string; signal?: AbortSignal; template?: DeckTemplateSource }
): Promise<EditableDeck | null> {
  const template = await loadDeckTemplate(options.template, STAGE_WIDTH_PX / STAGE_HEIGHT_PX);
  let captured: DeckCapture | null;
  try {
    captured = await captureSlides(html, options.baseDir, options.signal, template);
  } catch (error) {
    console.warn(`[artifact-export] editable deck capture failed: ${unknownErrorMessage(error)}`);
    return null;
  }
  if (!captured || captured.slides.length === 0) return null;
  const notes = readDeckSlideNotes(html);
  const layouts = template ? resolveSlideLayouts(readDeckSlideLayouts(html), template) : [];
  const captures: SlideCapture[] = captured.slides.map((slide, index) => ({
    ...slide,
    notes: notes[index]?.notes ?? "",
    // A slide that stays a picture was shot with its layout parts shown: it keeps its own background.
    ...(layouts[index] && !pictureOnly(slide) ? { templateLayout: layouts[index] } : {})
  }));
  const pictureSlides = captures.flatMap((capture, index) =>
    pictureOnly(capture) ? [index + 1] : []
  );
  const body = await buildEditableDeck(
    captures,
    options.title,
    captured.fonts.parts,
    template ?? undefined
  );
  return {
    body,
    slideCount: captures.length,
    pictureSlides,
    fonts: captured.fonts,
    chartFallbacks: captured.chartFallbacks,
    tableFallbacks: captured.tableFallbacks,
    boxShapes: countBoxOutcomes(captures.flatMap((capture) => capture.boxOutcomes ?? [])),
    ...(template
      ? {
          template: {
            name: template.name,
            layoutFallbacks: captures.flatMap((capture, index) =>
              capture.templateLayout ? [] : [index + 1]
            ),
            ratio: template.ratio,
            letterboxed: template.letterboxed
          }
        }
      : {})
  };
}
