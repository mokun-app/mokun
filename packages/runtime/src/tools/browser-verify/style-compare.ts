/**
 * Two measured pages, side by side: the values a mockup uses against the ones
 * the running product uses. Counting is `design/design-website-tokens.ts`
 * (`summarizeCapture`); this file only lines the two summaries up, grouped by
 * kind. A report, never a verdict — the model decides which difference is a
 * deliberate design choice and which one is drift.
 */

import type { RoleSummary, WebsiteTokens } from "../../design/design-website-tokens.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";

export const STYLE_DIFF_KINDS = [
  "color",
  "font_family",
  "font_size",
  "font_weight",
  "spacing",
  "radius"
] as const;
export type StyleDiffKind = (typeof STYLE_DIFF_KINDS)[number];

/**
 * `target` / `compare_to` hold what each side uses at `at`: for an element role
 * its most frequent value, for a page-wide entry only the values the other side
 * lacks.
 */
export interface StyleDifference {
  at: string;
  target: string;
  compare_to: string;
}

export interface StyleComparison {
  identical: boolean;
  differences: Partial<Record<StyleDiffKind, StyleDifference[]>>;
  /** Differences left out of `differences` per kind (over the cap). */
  omitted?: Partial<Record<StyleDiffKind, number>>;
}

/**
 * Entries one kind lists, and values one page-wide entry names: a handful of
 * the clearest differences is what the model acts on; the rest is a count.
 * @provenance cap
 */
const ENTRIES_PER_KIND = 6;
// @provenance cap
const VALUES_PER_ENTRY = 6;

const ROLE_PROPERTIES = [
  { prop: "color", kind: "color", css: "color" },
  { prop: "backgroundColor", kind: "color", css: "background-color" },
  { prop: "borderColor", kind: "color", css: "border-color" },
  { prop: "fontFamily", kind: "font_family", css: "font-family" },
  { prop: "fontSize", kind: "font_size", css: "font-size" },
  { prop: "fontWeight", kind: "font_weight", css: "font-weight" },
  { prop: "paddingBlock", kind: "spacing", css: "padding-block" },
  { prop: "paddingInline", kind: "spacing", css: "padding-inline" },
  { prop: "borderRadius", kind: "radius", css: "border-radius" }
] as const satisfies ReadonlyArray<{ prop: string; kind: StyleDiffKind; css: string }>;

type Collected = Record<StyleDiffKind, StyleDifference[]>;

/** The first family of a `font-family` list, unquoted — what the page paints with when it loads. */
function firstFamily(list: string): string {
  return (list.split(",")[0] ?? list).trim().replace(/^["']|["']$/g, "");
}

function roleValue(summary: RoleSummary, prop: string): string {
  const value = summary[prop];
  if (typeof value !== "string") return "none";
  return prop === "fontFamily" ? firstFamily(value) : value;
}

function roleDifferences(target: WebsiteTokens, other: WebsiteTokens, out: Collected): void {
  for (const [role, mine] of Object.entries(target.roles)) {
    const theirs = other.roles[role];
    if (!theirs || mine.samples === 0 || theirs.samples === 0) continue;
    for (const { prop, kind, css } of ROLE_PROPERTIES) {
      const a = roleValue(mine, prop);
      const b = roleValue(theirs, prop);
      if (a !== b) out[kind].push({ at: `${role} ${css}`, target: a, compare_to: b });
    }
  }
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** Values one side uses and the other does not, in each side's own strongest-first order. */
function setDifference(
  out: Collected,
  kind: StyleDiffKind,
  at: string,
  target: readonly string[],
  other: readonly string[]
): void {
  const theirs = new Set(other);
  const mine = new Set(target);
  const onlyTarget = unique(target).filter((value) => !theirs.has(value));
  const onlyOther = unique(other).filter((value) => !mine.has(value));
  if (onlyTarget.length === 0 && onlyOther.length === 0) return;
  const list = (values: string[]) => {
    const cap = scaleToolBudget(VALUES_PER_ENTRY);
    const shown = values.slice(0, cap).join(", ");
    return values.length > cap ? `${shown} (+${values.length - cap})` : shown || "-";
  };
  out[kind].push({ at, target: list(onlyTarget), compare_to: list(onlyOther) });
}

const values = (list: ReadonlyArray<{ value: string }>) => list.map((entry) => entry.value);

function pageDifferences(a: WebsiteTokens, b: WebsiteTokens, out: Collected): void {
  setDifference(
    out,
    "color",
    "page backgrounds",
    values(a.palette.backgrounds),
    values(b.palette.backgrounds)
  );
  setDifference(out, "color", "page text colors", values(a.palette.text), values(b.palette.text));
  setDifference(out, "color", "page borders", values(a.palette.borders), values(b.palette.borders));
  setDifference(out, "color", "page accents", values(a.palette.accents), values(b.palette.accents));
  setDifference(
    out,
    "font_family",
    "page text families",
    values(a.typography.families),
    values(b.typography.families)
  );
  setDifference(
    out,
    "font_size",
    "page text sizes",
    a.typography.sizes.map((entry) => entry.size),
    b.typography.sizes.map((entry) => entry.size)
  );
  setDifference(
    out,
    "font_weight",
    "page text weights",
    a.typography.sizes.map((entry) => entry.weight),
    b.typography.sizes.map((entry) => entry.weight)
  );
  const px = (tokens: WebsiteTokens) => tokens.spacing.values.map((entry) => `${entry.px}px`);
  setDifference(out, "spacing", "page spacing values", px(a), px(b));
  const { baseUnitGuess: unitA } = a.spacing;
  const { baseUnitGuess: unitB } = b.spacing;
  if (unitA !== null && unitB !== null && unitA !== unitB) {
    out.spacing.push({ at: "page spacing grid", target: `${unitA}px`, compare_to: `${unitB}px` });
  }
  setDifference(out, "radius", "page radii", values(a.radii), values(b.radii));
}

/** Differences between the page under test (`target`) and the page it is compared with (`other`). */
export function compareStyleTokens(target: WebsiteTokens, other: WebsiteTokens): StyleComparison {
  const collected: Collected = {
    color: [],
    font_family: [],
    font_size: [],
    font_weight: [],
    spacing: [],
    radius: []
  };
  roleDifferences(target, other, collected);
  pageDifferences(target, other, collected);
  const cap = scaleToolBudget(ENTRIES_PER_KIND);
  const differences: StyleComparison["differences"] = {};
  const omitted: NonNullable<StyleComparison["omitted"]> = {};
  for (const kind of STYLE_DIFF_KINDS) {
    const entries = collected[kind];
    if (entries.length === 0) continue;
    differences[kind] = entries.slice(0, cap);
    if (entries.length > cap) omitted[kind] = entries.length - cap;
  }
  return {
    identical: Object.keys(differences).length === 0,
    differences,
    ...(Object.keys(omitted).length > 0 ? { omitted } : {})
  };
}
