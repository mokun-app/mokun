// The notice's lines about a system imported from an Office template.
import type { ProjectOfficeTemplate } from "../../../design/project-office-template.js";
import { readPath, list, isCode } from "./design-system-refs.js";
import type { ProjectDesignSystem } from "../../../design/project-design-system.js";
import { DESIGN_OUTPUT_TYPE_NAMES } from "../../../tools/artifact/design-project.js";

/** The slide ratio of the deck stage canvas (1920×1080). */
const DECK_STAGE_RATIO = "16:9";

/**
 * Layouts the notice names; the rest are counted and stay in the catalog file.
 * A template's master rarely carries more than a few dozen.
 * @provenance cap
 */
const MAX_LISTED_LAYOUTS = 40;

/**
 * Component ids named per layout; the catalog has the rest.
 * @provenance cap
 */
const MAX_LAYOUT_COMPONENTS = 6;

const BUILT_NOTE =
  " A layout that names components has finished slides built on exactly it (ids as in the component list): a slide on that layout starts from the fitting one.";

/** What follows a layout's name: its picture and the components built on it. */
function layoutNote(picture: string | undefined, ids: readonly string[] | undefined): string {
  const shown = ids?.slice(0, MAX_LAYOUT_COMPONENTS) ?? [];
  const rest = (ids?.length ?? 0) - shown.length;
  const built =
    shown.length > 0 ? `components ${shown.join(", ")}${rest > 0 ? ` +${rest}` : ""}` : "";
  const parts = [picture, built].filter((part): part is string => !!part);
  return parts.length > 0 ? ` (${parts.join("; ")})` : "";
}

/**
 * The template's slide layouts by name and picture, bounded; `built` (a deck's
 * list) names the components built on each layout, in template order — the
 * first layouts of a template are its basic ones, which a deck needs even where
 * no component sits on them.
 */
function layoutListLine(
  template: ProjectOfficeTemplate,
  dir: string,
  templateFile: string,
  built?: ReadonlyMap<string, readonly string[]>
): string {
  const more = Math.max(0, template.layouts.length - MAX_LISTED_LAYOUTS);
  const layouts = template.layouts
    .slice(0, MAX_LISTED_LAYOUTS)
    .map(
      (layout) =>
        `${JSON.stringify(layout.name)}${layoutNote(layout.picture, built?.get(layout.name))}`
    );
  const catalog = readPath(dir, "office-template.json");
  const note = built && built.size > 0 ? BUILT_NOTE : "";
  return `This system comes from the Office template ${templateFile} (slides ${template.slideRatio}). Its slide layouts, each with its picture file under ${dir}/: ${list(layouts)}${more > 0 ? ` (+${more} more in ${catalog})` : ""}. The placeholder boxes of every layout, in percent of the slide, are in ${catalog}.${note}`;
}

function deckRule(template: ProjectOfficeTemplate): string {
  return `each slide declares its layout with data-layout="<name exactly as listed>", gives its title, footer, date and slide number data-ph="title|ftr|dt|sldNum" in the layout's placeholder boxes, and marks every other element that only rebuilds the layout's chrome (logo, rules, background) with data-layout-part.${template.slideRatio === DECK_STAGE_RATIO ? "" : ` The deck canvas stays ${DECK_STAGE_RATIO} although the template is ${template.slideRatio}.`}`;
}

/**
 * A system imported from an Office template, told the way the project's medium
 * uses it. Its slide layouts and the deck rule reach only a design that is or
 * may become a deck, and the design-system design that maintains them; any
 * other design takes the system's colors, type, icons and logos; a chat
 * project's PowerPoint files start from the original template. No tool is
 * named: a surface without an Office creator reads the same sentences.
 */
export function officeTemplateLines(value: ProjectDesignSystem): string[] {
  const template = value.officeTemplate;
  const dir = value.filesDir;
  if (!template || !dir) return [];
  const templateFile = readPath(dir, template.source);
  const medium = value.outputType;
  if (isCode(value)) {
    return [
      `This system comes from the Office template ${templateFile}. Its slide layouts belong to slide decks; for the interface you build take its colors, type, icons and logos.`
    ];
  }
  if (!medium) {
    return [
      `This system comes from the Office template ${templateFile}. PowerPoint documents for this project are built on it, so its masters, layouts, logos and theme carry over — give that absolute path as the template when creating one.`
    ];
  }
  if (medium === "deck") {
    return [
      layoutListLine(template, dir, templateFile, new Map(value.components?.byLayout)),
      `A slide deck follows the deck guidance for such a template: ${deckRule(template)}`
    ];
  }
  const layouts = layoutListLine(template, dir, templateFile);
  if (medium === "auto") {
    return [
      layouts,
      `If this design becomes a slide deck, it follows the deck guidance for such a template: ${deckRule(template)} Any other medium takes only the system's colors, type, icons and logos.`
    ];
  }
  if (medium === "design_system") {
    return [
      layouts,
      `Keep \`${template.source}\`, office-template.json and the layout pictures unchanged in the system: decks made with it declare these layouts.`
    ];
  }
  const name = (DESIGN_OUTPUT_TYPE_NAMES as Readonly<Record<string, string>>)[medium] ?? "design";
  return [
    `This system comes from the Office template ${templateFile}. Its slide layouts belong to slide decks; for this ${name} take its colors, type, icons and logos.`
  ];
}
