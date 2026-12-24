/**
 * Gradient text of an editable deck. pptxgenjs writes a run's color as a solid
 * fill and cannot write a gradient, so a run the text script read with one
 * (`deck-slide-text-script.ts`, `deck-text-gradient.ts`) is written with its
 * first stop's color and noted here by its box's scope and name; the
 * post-write pass (`artifact-export-pptx-slides.ts` `rewriteSlides`) swaps that
 * run's solid fill for an `a:gradFill`. Runs are found by their order in the
 * shape; a shape whose run count is not the one written stays as it is.
 */

import { ooxmlGradientAngle } from "../../design/design-system-office-palette.js";
import { escapeRegExp } from "../../utils/literal-string.js";
import type { DeckTextBox } from "../deck/deck-slide-text-script.js";
import type { DeckTextGradient } from "../deck/deck-text-gradient.js";

/** A run's gradient with the opacity it sits in (the text's own and its ancestors'). */
export interface GradientRunFill {
  gradient: DeckTextGradient;
  alpha: number;
}

/** Per `<scope>|<shape name>` (scope as in `artifact-export-pptx-pictures.ts`), the fill of each run of the shape in order; a solid run is undefined. */
export type GradientTextPatches = Map<string, Array<GradientRunFill | undefined>>;

/** Notes the gradient runs of a text box written under `name` in `scope`. */
export function noteGradientText(
  patches: GradientTextPatches,
  scope: string,
  name: string,
  box: DeckTextBox
): void {
  const runs = box.paragraphs.flatMap((paragraph) =>
    paragraph.runs.map((run) =>
      run.gradient ? { gradient: run.gradient, alpha: run.alpha } : undefined
    )
  );
  if (runs.some((run) => run !== undefined)) patches.set(`${scope}|${name}`, runs);
}

/**
 * Position in 1/1000 percent, the unit of `a:gs@pos`.
 * @provenance external
 */
const POSITION_UNITS = 1000;
/**
 * Angle in 60000ths of a degree, the unit of `a:lin@ang`.
 * @provenance external
 */
const ANGLE_UNITS = 60_000;

const stopXml = (stop: DeckTextGradient["stops"][number], alpha: number): string => {
  const opacity = Math.round(stop.alpha * alpha * 100_000);
  const color = `<a:srgbClr val="${stop.color}"${
    opacity >= 100_000 ? "/>" : `><a:alpha val="${opacity}"/></a:srgbClr>`
  }`;
  return `<a:gs pos="${Math.round(stop.pos * POSITION_UNITS)}">${color}</a:gs>`;
};

/** The `a:gradFill` of a linear gradient painted at `alpha` opacity. */
export function gradientFillXml(gradient: DeckTextGradient, alpha: number): string {
  const angle = Math.round(ooxmlGradientAngle(gradient.angle) * ANGLE_UNITS) % (360 * ANGLE_UNITS);
  return (
    `<a:gradFill rotWithShape="1"><a:gsLst>${gradient.stops.map((stop) => stopXml(stop, alpha)).join("")}</a:gsLst>` +
    `<a:lin ang="${angle}" scaled="0"/></a:gradFill>`
  );
}

const RUN = /<a:r>(<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>)<a:t>/g;
const SOLID_FILL = /<a:solidFill>[\s\S]*?<\/a:solidFill>/;

/** The shape's runs with the noted ones filled by their gradients. */
function fillRuns(shapeXml: string, runs: ReadonlyArray<GradientRunFill | undefined>): string {
  if ([...shapeXml.matchAll(RUN)].length !== runs.length) return shapeXml;
  let index = -1;
  return shapeXml.replace(RUN, (match, properties: string) => {
    const fill = runs[++index];
    if (!fill || !SOLID_FILL.test(properties)) return match;
    const swapped = properties.replace(SOLID_FILL, () =>
      gradientFillXml(fill.gradient, fill.alpha)
    );
    return match.replace(properties, () => swapped);
  });
}

/** The XML of a slide or layout (`scope`) with the noted shapes' gradient runs written. */
export function applyGradientTextPatches(
  xml: string,
  scope: string,
  patches: GradientTextPatches
): string {
  let out = xml;
  for (const [key, runs] of patches) {
    if (!key.startsWith(`${scope}|`)) continue;
    const name = key.slice(scope.length + 1);
    const shape = new RegExp(
      `<p:sp><p:nvSpPr><p:cNvPr id="\\d+" name="${escapeRegExp(name)}"[\\s\\S]*?</p:sp>`
    );
    out = out.replace(shape, (block) => fillRuns(block, runs));
  }
  return out;
}
