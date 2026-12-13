import { COMPONENT_MARK } from "./design-system-components.js";

/**
 * Slides that declare a slide layout (`data-layout`) a component of the kit is
 * built on but take no component: the layout names the component to copy.
 * Names compare as written; layout names carry significant spacing.
 */

/**
 * Slide numbers named in one finding; the rest are counted.
 * @provenance cap
 */
export const MAX_LISTED_SLIDES = 8;
/**
 * Component ids named per slide when a layout has several.
 * @provenance cap
 */
const MAX_IDS_PER_SLIDE = 2;

/** A slide that took no component, and the components built on the layout it declares. */
export interface LayoutSuggestion {
  /** Number from 1. */
  slide: number;
  components: readonly string[];
}

/** Slide numbers as a sentence part: `3`, `3 and 7`, `3, 7 and 9`. */
const joinNumbers = (numbers: readonly number[]): string =>
  numbers.length < 2
    ? numbers.join("")
    : `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;

/** At most `MAX_LISTED_SLIDES` of `numbers` as `3, 7`, and how many more there are. */
export function listSlides(numbers: readonly number[]): string {
  const listed = numbers.slice(0, MAX_LISTED_SLIDES).join(", ");
  return numbers.length > MAX_LISTED_SLIDES
    ? `${listed} and ${numbers.length - MAX_LISTED_SLIDES} more`
    : listed;
}

/** The suggestions for slides without a component, from what each declares; empty when there is nothing to name. */
export function layoutSuggestions(
  slides: ReadonlyArray<{ declared: boolean; layout?: string | undefined }>,
  byLayout: ReadonlyMap<string, readonly string[]>
): LayoutSuggestion[] {
  return slides.flatMap((slide, at): LayoutSuggestion[] => {
    const ids =
      slide.declared || slide.layout === undefined ? undefined : byLayout.get(slide.layout);
    return ids && ids.length > 0
      ? [{ slide: at + 1, components: ids.slice(0, MAX_IDS_PER_SLIDE) }]
      : [];
  });
}

/** One sentence naming the components for these slides, slides with the same components together; null when there are none. */
export function layoutFinding(suggestions: readonly LayoutSuggestion[]): string | null {
  if (suggestions.length === 0) return null;
  const shown = suggestions.slice(0, MAX_LISTED_SLIDES);
  const groups = new Map<string, number[]>();
  for (const { slide, components } of shown) {
    const key = components.join(", ");
    groups.set(key, [...(groups.get(key) ?? []), slide]);
  }
  const named = [...groups]
    .map(([key, slides]) => `slide${slides.length > 1 ? "s" : ""} ${joinNumbers(slides)} → ${key}`)
    .join("; ");
  const rest = suggestions.length - shown.length;
  return `slides that declare a layout (data-layout) a component is built on but take no component: ${named}${rest > 0 ? `; ${rest} more slides` : ""}; copy that component's snippet with its ${COMPONENT_MARK} attributes and replace only the content`;
}
