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

import { readDeckSlideLayouts, readDeckSlideNotes } from "./design-deck-notes.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { newPptxDeck, xmlSafeText } from "./artifact-export-pptx.js";
import {
  captureSlides,
  STAGE_HEIGHT_PX,
  STAGE_WIDTH_PX,
  type DeckCapture,
  type SlideCapture
} from "./artifact-export-pptx-capture.js";
import { slidePartGroupCard, stackSlideParts } from "./artifact-export-pptx-layers.js";
import { countBoxOutcomes, type BoxShapeReport } from "./artifact-export-pptx-box-shapes.js";
import type { ChartFallback } from "./artifact-export-pptx-chart-capture.js";
import type { TableFallback } from "./artifact-export-pptx-table-capture.js";
import type { TableXmlPatch } from "./artifact-export-pptx-table-borders.js";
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
import { round } from "./artifact-export-pptx-shapes.js";
import {
  partNames,
  rewriteSlides,
  writeSlideParts,
  type SlideGrouping
} from "./artifact-export-pptx-slides.js";
import {
  loadDeckTemplate,
  noMasterPlan,
  placeOnTemplate,
  resolveSlideLayouts,
  type DeckTemplate,
  type DeckTemplateSource
} from "./artifact-export-pptx-template.js";
import { embedFontsInPptx } from "./artifact-export-pptx-fonts.js";
import type { DeckFonts, EmbeddedFontPart } from "../deck/deck-font-collect.js";
import { countGroups, groupRuns } from "../deck/deck-group-runs.js";
import type { DeckSlideText } from "../deck/deck-slide-text-script.js";

/**
 * PowerPoint's 16:9 slide width in inches; the height follows the stage's aspect.
 * @provenance external
 */
const SLIDE_WIDTH_IN = 40 / 3;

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
