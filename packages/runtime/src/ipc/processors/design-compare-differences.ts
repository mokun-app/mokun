/**
 * The style differences of a mockup-versus-app comparison, named for a person:
 * the verify core reports `at` as `<element role> <css property>` or a
 * page-wide entry (`style-compare.ts`); the Canvas lists each difference by a
 * subject and a property both clients translate, never the CSS words.
 */

import type { StyleDiffKind, StyleDifference } from "../../tools/browser-verify/style-compare.js";

export const COMPARE_SUBJECTS = [
  "heading",
  "button",
  "input",
  "link",
  "text",
  "navigation",
  "header",
  "footer",
  "card",
  "page"
] as const;
export type CompareSubject = (typeof COMPARE_SUBJECTS)[number];

export const COMPARE_PROPERTIES = [
  "textColor",
  "backgroundColor",
  "borderColor",
  "accentColor",
  "font",
  "textSize",
  "textWeight",
  "verticalSpacing",
  "horizontalSpacing",
  "spacing",
  "spacingGrid",
  "cornerRadius"
] as const;
export type CompareProperty = (typeof COMPARE_PROPERTIES)[number];

/** One difference as the Canvas lists it; `mockup` / `app` are the values each side uses. */
export interface CompareDifference {
  kind: StyleDiffKind;
  subject: CompareSubject;
  property: CompareProperty;
  mockup: string;
  app: string;
}

const SUBJECTS: Record<string, CompareSubject> = {
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  button: "button",
  input: "input",
  link: "link",
  paragraph: "text",
  nav: "navigation",
  header: "header",
  footer: "footer",
  card: "card",
  page: "page"
};

const CSS_PROPERTIES: Record<string, CompareProperty> = {
  color: "textColor",
  "background-color": "backgroundColor",
  "border-color": "borderColor",
  "font-family": "font",
  "font-size": "textSize",
  "font-weight": "textWeight",
  "padding-block": "verticalSpacing",
  "padding-inline": "horizontalSpacing",
  "border-radius": "cornerRadius"
};

const PAGE_ENTRIES: Record<string, CompareProperty> = {
  "page backgrounds": "backgroundColor",
  "page text colors": "textColor",
  "page borders": "borderColor",
  "page accents": "accentColor",
  "page text families": "font",
  "page text sizes": "textSize",
  "page text weights": "textWeight",
  "page spacing values": "spacing",
  "page spacing grid": "spacingGrid",
  "page radii": "cornerRadius"
};

/** The subject and property an `at` of the verify report names; null for an entry this table does not know. */
export function describeAt(at: string): Pick<CompareDifference, "subject" | "property"> | null {
  const pageProperty = PAGE_ENTRIES[at];
  if (pageProperty) return { subject: "page", property: pageProperty };
  const [role = "", css = ""] = at.split(" ");
  const subject = SUBJECTS[role];
  const property = CSS_PROPERTIES[css];
  return subject && property ? { subject, property } : null;
}

/** The report's differences, flat and in plain words; `omitted` counts the ones left out (over the core's cap, or unnamed here). */
export function listDifferences(
  differences: Partial<Record<StyleDiffKind, StyleDifference[]>>,
  coreOmitted: number
): { differences: CompareDifference[]; omitted: number } {
  const listed: CompareDifference[] = [];
  let omitted = coreOmitted;
  for (const [kind, entries] of Object.entries(differences) as Array<
    [StyleDiffKind, StyleDifference[]]
  >) {
    for (const entry of entries) {
      const named = describeAt(entry.at);
      if (!named) omitted += 1;
      else listed.push({ kind, ...named, mockup: entry.target, app: entry.compare_to });
    }
  }
  return { differences: listed, omitted };
}
