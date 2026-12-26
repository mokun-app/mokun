import { latinEquivalentLength } from "../utils/text-segmentation.js";
import type { ComponentItem, DesignSystemComponents } from "./design-system-component-summary.js";
import { slugBase } from "./fig-slug.js";

/**
 * The components of a design system as the project notice lists them: per
 * section, each one's id, its title when the id does not already say it, and
 * what it holds — enough to pick one without opening a file. Bounded by a
 * budget in Latin-character equivalents, so a long catalog or a title in
 * another script costs what its tokens cost; the rest stays in the catalog.
 */

/**
 * Token cost of the listing (about 2k tokens): a catalog the size of a
 * company's sample deck fits whole, a larger one is cut at an entry.
 * @provenance cap
 */
export const MAX_COMPONENT_LISTING_LATIN_CHARS = 8_000;

/** The label of components outside every deck section. */
export const NO_SECTION = "outside any section";

/** The label of code components outside every group (a source folder, a platform). */
export const NO_GROUP = "other";

/** The fact a code component carries while its source has changed and its snippet is not rebuilt. */
export const STALE = "stale";

const STALE_LINE = `(${STALE}: the source changed after the snippet was built and the rebuild is pending — check the source before taking it)`;

/** `NN-<slug>` ids repeat their title's slug: then the id alone names the component. */
function idSaysTitle(item: ComponentItem): boolean {
  const base = slugBase(item.title);
  const rest = item.id.replace(/^\d+-/, "");
  return base !== "" && [item.id, rest].some((id) => id === base || id.startsWith(`${base}-`));
}

/** One component as a listing line: its id, the title when the id does not say it, what it holds. */
export function entryText(item: ComponentItem): string {
  const title = idSaysTitle(item) ? "" : ` ${JSON.stringify(item.title)}`;
  const facts = [...item.holds, ...(item.stale ? [STALE] : [])];
  const holds = facts.length > 0 ? ` (${facts.join(", ")})` : "";
  return `${item.id}${title}${holds}`;
}

/** The items grouped by deck section, in deck order. */
export function bySection(
  items: readonly ComponentItem[],
  fallback: string = NO_SECTION
): Array<[string, ComponentItem[]]> {
  const groups = new Map<string, ComponentItem[]>();
  for (const item of items) {
    const name = item.section ?? fallback;
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups];
}

type Listed = Pick<DesignSystemComponents, "count" | "items" | "picturePattern" | "htmlPattern">;

function whereLine(components: Listed, code?: { readmePattern?: string }): string {
  const files = [
    ...(components.picturePattern ? [`picture ${components.picturePattern}`] : []),
    ...(components.htmlPattern ? [`snippet ${components.htmlPattern}`] : []),
    ...(code?.readmePattern ? [`README ${code.readmePattern}`] : [])
  ];
  return `${code ? "Code components by group (source folder or platform)" : "Components by section"} — id, then the title when the id does not say it, then what it holds${files.length > 0 ? `; for each id, ${files.join(" and ")}, in the files folder` : ""}:`;
}

/**
 * The listing as notice lines: a header, one line per section, and a closing
 * line naming how many more the catalog file holds when the budget cut it.
 * `code` lists the code components of a catalog (`items` already filtered to
 * them): grouped by source folder or platform, with the README beside the snippet.
 */
export function componentListingLines(
  components: Listed,
  catalog: string,
  budget: number = MAX_COMPONENT_LISTING_LATIN_CHARS,
  code?: { readmePattern?: string }
): string[] {
  const lines: string[] = [];
  const header = whereLine(components, code);
  let used = latinEquivalentLength(header);
  let shown = 0;
  let full = true;
  for (const [name, items] of bySection(components.items, code ? NO_GROUP : NO_SECTION)) {
    let line = `- ${name}:`;
    let listed = 0;
    for (const item of items) {
      const text = `${listed === 0 ? " " : "; "}${entryText(item)}`;
      const cost = latinEquivalentLength(text) + (listed === 0 ? latinEquivalentLength(line) : 0);
      if (used + cost > budget) {
        full = false;
        break;
      }
      line += text;
      used += cost;
      listed += 1;
    }
    if (listed > 0) lines.push(line);
    shown += listed;
    if (!full) break;
  }
  const more = components.count - shown;
  return [
    header,
    ...lines,
    ...(more > 0 ? [`(+${more} more in ${catalog})`] : []),
    ...(components.items.some((item) => item.stale) ? [STALE_LINE] : [])
  ];
}
