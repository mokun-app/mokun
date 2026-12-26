/**
 * Template mode of the editable deck export: a deck whose project design system
 * came from a PowerPoint template is built on that template. A slide declares
 * its layout (`data-layout`, the name of one of the catalog's layouts) and marks
 * the elements that only rebuild layout or master chrome `data-layout-part`.
 * Page side, those elements are hidden — they stay in the flow, so nothing
 * reflows — and reach neither the text read, the layers nor the background. The
 * slide then keeps every other part, has no background of its own and sits on
 * the template's layout of that name (`office-edit/pptx-template-master.ts`);
 * a slide that declares none, an unknown one, or whose text could not be read
 * stays on the template's blank layout with its picture and everything shown.
 * Slides are always fitted to the template's frame (`office-edit/pptx-template-scale.ts`).
 * The placeholders a slide declares (`data-ph`, `artifact-export-pptx-placeholders.ts`)
 * are never hidden, even inside chrome: they fill the layout's own; a layout
 * with a slide-number placeholder gives every slide on it one.
 * The caller resolves the template (`design/project-export-template.ts`).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ProjectOfficeTemplate } from "../../design/project-office-template.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import type { MasterPlan } from "./artifact-export-pptx-masters.js";
import { OoxmlPackage } from "../office-edit/ooxml-package.js";
import {
  applyPptxTemplateMaster,
  slideSize,
  templateLayoutParts
} from "../office-edit/pptx-template-master.js";

/** What the route knows of the project's template: the original file and its layout catalog. */
export interface DeckTemplateSource {
  /** Absolute path of the original `.potx` / `.pptx`. */
  file: string;
  catalog: Pick<ProjectOfficeTemplate, "layouts" | "slideRatio">;
}

export interface DeckTemplate {
  /** The template file's name, for the export note. */
  name: string;
  bytes: Uint8Array;
  /** The layout names a slide can resolve to: the catalog's that the file has. */
  layouts: ReadonlySet<string>;
  /** The template's slide ratio as the catalog labels it. */
  ratio: string;
  /** The template's slide is not the deck's shape: slides are scaled by one ratio and centred, with margins. */
  letterboxed: boolean;
}

/**
 * Relative difference in width over height under which a template slide counts as the deck's shape.
 * @provenance design
 */
const SHAPE_TOLERANCE = 0.005;

/** The template read for an export; null without one, or when its file cannot be read (the deck then exports plain). */
export async function loadDeckTemplate(
  source: DeckTemplateSource | undefined,
  deckShape: number
): Promise<DeckTemplate | null> {
  if (!source) return null;
  try {
    const bytes = new Uint8Array(await readFile(source.file));
    const pkg = await OoxmlPackage.open(bytes);
    const inFile = templateLayoutParts(pkg);
    const size = slideSize(pkg);
    return {
      name: path.basename(source.file),
      bytes,
      layouts: new Set(
        source.catalog.layouts.map((layout) => layout.name).filter((name) => inFile.has(name))
      ),
      ratio: source.catalog.slideRatio,
      letterboxed: Math.abs(size.cx / size.cy / deckShape - 1) > SHAPE_TOLERANCE
    };
  } catch (error) {
    noteSuppressedError("artifact-export-pptx-template.pptx-template", error, "best-effort");
    return null;
  }
}

const cssString = (text: string): string =>
  text.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ").replace(/\r/g, "\\d ");

/** Hides a resolved slide's layout parts and everything inside them, keeping their boxes. */
export function templateHideCss(layouts: Iterable<string>): string {
  const rules = [...layouts].map(
    (name) => `[data-deck] > [data-slide][data-layout="${cssString(name)}"] [data-layout-part]`
  );
  if (rules.length === 0) return "";
  // A placeholder inside (or marked as) chrome is shown again: it is more specific than the rule that hides it.
  const shown = rules.flatMap((rule) => [`${rule}[data-ph]`, `${rule} [data-ph]`]);
  return (
    `${rules.map((rule) => `${rule}, ${rule} *`).join(", ")} { visibility: hidden !important; } ` +
    `${shown.map((rule) => `${rule}, ${rule} *`).join(", ")} { visibility: visible !important; }`
  );
}

const HIDE_ATTRIBUTE = "data-mokun-template-hide";

/** Installs the hiding rule as a style element the capture can switch off. */
export async function installTemplateHide(page: RenderPage, template: DeckTemplate): Promise<void> {
  const content = templateHideCss(template.layouts);
  if (content === "") return;
  await page.addStyleTag({ content });
  await page.evaluate(`document.head.lastElementChild.setAttribute("${HIDE_ATTRIBUTE}", "")`);
}

/** Hides (`true`) or shows the layout parts. */
async function setTemplateHidden(page: RenderPage, hidden: boolean): Promise<void> {
  await page.evaluate(
    `(() => { const sheet = document.querySelector("[${HIDE_ATTRIBUTE}]"); if (sheet) sheet.disabled = ${!hidden}; })()`
  );
}

/** Runs `task` with the layout parts shown: a slide that stays a picture is shot with everything in it. */
export async function withLayoutPartsShown<T>(
  page: RenderPage,
  task: () => Promise<T>
): Promise<T> {
  await setTemplateHidden(page, false);
  try {
    return await task();
  } finally {
    await setTemplateHidden(page, true);
  }
}

/** The layout each slide resolves to: what it declares, when the template has it. */
export function resolveSlideLayouts(
  declared: ReadonlyArray<string | undefined>,
  template: DeckTemplate
): Array<string | undefined> {
  return declared.map((name) =>
    name !== undefined && template.layouts.has(name) ? name : undefined
  );
}

/** No layouts of its own: the template's masters carry what repeats, and every part stays on its slide. */
export function noMasterPlan(stacks: ReadonlyArray<readonly unknown[]>): MasterPlan {
  return { layouts: [], slides: stacks.map((parts) => ({ moved: parts.map(() => false) })) };
}

/** The slides of a generated deck, each on its layout of the template (or the blank one, with its own background). */
export async function placeOnTemplate(
  generated: Buffer,
  layouts: ReadonlyArray<string | undefined>,
  template: DeckTemplate
): Promise<Buffer> {
  const { bytes } = await applyPptxTemplateMaster(generated, template.bytes, {
    slides: layouts.map((layout) => (layout === undefined ? { keepBackground: true } : { layout })),
    fit: true,
    layoutPlaceholders: true
  });
  return bytes;
}
