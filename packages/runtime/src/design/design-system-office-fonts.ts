import { unescapeXml } from "../tools/office-edit/ooxml-package.js";
import type { FontClassHints, ThemeScheme } from "../tools/office-edit/template-theme.js";
import { designFontStack, metricSubstitute, stackFamilies } from "./design-system-font-stacks.js";
import { familyOfPitch, type GenericFamily } from "./office-slide-html/text-model.js";
import type { EmbeddedFace } from "./design-system-office-embedded-fonts.js";
import { attrOf, numAttr } from "./design-system-office-xml.js";

/**
 * The typefaces an imported PowerPoint template uses, as the two font roles
 * of its design system. The census runs inside the colour census's one pass
 * over every part (`design-system-office-usage.ts`): it counts text runs, and
 * per typeface the runs that name it, split by what structure says the run is
 * — a title placeholder's run is a heading, a run that names the theme's major
 * font (`+mj-lt`) is a heading, every other run is body text. A run that names
 * no typeface inherits the theme font of its role.
 *
 * `planFonts` turns the census into the stacks of `--font-display` and
 * `--font-body`. A stack names the theme font of its role first. When the
 * slides set another typeface on more runs of that role than the theme font
 * gets (named or inherited), that typeface follows it in the same stack, so
 * the family a deck really shows reaches the page; it is not a second token.
 * Each family brings its metric-compatible open counterpart right after it
 * (`design-system-font-stacks.ts`), and the stack ends in the generic family
 * of the fonts' `pitchFamily`, else their `panose`, else sans-serif.
 */

type RunKind = "title" | "other";
type Role = "display" | "body";

interface FaceUse {
  typeface: string;
  title: number;
  other: number;
  hints?: FontClassHints;
}

export interface TypefaceCensus {
  runs: Record<RunKind, number>;
  /** By lower-cased typeface name. */
  faces: Map<string, FaceUse>;
}

export const emptyCensus = (): TypefaceCensus => ({
  runs: { title: 0, other: 0 },
  faces: new Map()
});

/** `ph` types whose text is a heading. */
const TITLE_PLACEHOLDERS = new Set(["title", "ctrTitle"]);
export const isTitlePlaceholder = (type: string | undefined): boolean =>
  type !== undefined && TITLE_PLACEHOLDERS.has(type);

/** A text run (`a:r` / `a:fld`) opens. */
export function countRun(census: TypefaceCensus, kind: RunKind): void {
  census.runs[kind] += 1;
}

/** The `a:latin` of a run's properties names a typeface. */
export function countFace(census: TypefaceCensus, kind: RunKind, attrs: string): void {
  const typeface = unescapeXml(attrOf(attrs, "typeface") ?? "").trim();
  if (!typeface) return;
  const key = typeface.toLowerCase();
  const pitchFamily = numAttr(attrs, "pitchFamily");
  const panose = attrOf(attrs, "panose");
  const known = census.faces.get(key) ?? { typeface, title: 0, other: 0 };
  known[kind] += 1;
  if (!known.hints && (pitchFamily !== null || panose)) {
    known.hints = {
      ...(pitchFamily !== null ? { pitchFamily } : {}),
      ...(panose && /^[0-9a-f]{20}$/i.test(panose) ? { panose } : {})
    };
  }
  census.faces.set(key, known);
}

export function mergeCensus(into: TypefaceCensus, from: TypefaceCensus): void {
  into.runs.title += from.runs.title;
  into.runs.other += from.runs.other;
  for (const [key, face] of from.faces) {
    const known = into.faces.get(key);
    if (known) {
      known.title += face.title;
      known.other += face.other;
      if (!known.hints && face.hints) known.hints = face.hints;
    } else into.faces.set(key, { ...face });
  }
}

// @provenance external
const PANOSE_LATIN_TEXT = 2;
// @provenance external
const PANOSE_SCRIPT = 3;
// @provenance external
const PANOSE_DECORATIVE = 4;
// @provenance external
const PANOSE_MONOSPACED = 9;
// @provenance external
const PANOSE_FIRST_SERIF = 2;
// @provenance external
const PANOSE_FIRST_SANS = 11;
// @provenance external
const PANOSE_LAST_SANS = 15;

/**
 * The family class a `panose` (ten bytes, hex) gives: Latin text is serif for
 * serif styles 2–10, sans-serif for 11–15, monospace for proportion 9; script
 * is cursive, decorative is fantasy.
 */
export function familyOfPanose(panose: string | undefined): GenericFamily | undefined {
  if (!panose || !/^[0-9a-f]{20}$/i.test(panose)) return undefined;
  const [kind, serifStyle, , proportion] = [0, 2, 4, 6].map((at) =>
    Number.parseInt(panose.slice(at, at + 2), 16)
  );
  if (kind === PANOSE_SCRIPT) return "cursive";
  if (kind === PANOSE_DECORATIVE) return "fantasy";
  if (kind !== PANOSE_LATIN_TEXT) return undefined;
  if (proportion === PANOSE_MONOSPACED) return "monospace";
  if (serifStyle! >= PANOSE_FIRST_SERIF && serifStyle! < PANOSE_FIRST_SANS) return "serif";
  return serifStyle! >= PANOSE_FIRST_SANS && serifStyle! <= PANOSE_LAST_SANS
    ? "sans-serif"
    : undefined;
}

const generic = (hints: FontClassHints | undefined): GenericFamily | undefined =>
  familyOfPitch(hints?.pitchFamily) ?? familyOfPanose(hints?.panose);

export interface RoleFont {
  role: Role;
  /** The theme's font for the role. */
  theme?: string;
  /** Another typeface the slides set widely, after the theme font in the stack. */
  used?: string;
  generic: GenericFamily;
  /** The `font-family` value of `--font-<role>`. */
  stack: string;
}

export interface OfficeFontPlan {
  roles: RoleFont[];
}

const sameName = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();

type Counts = Map<string, { name: string; runs: number }>;

function bump(counts: Counts, name: string, runs: number): void {
  if (runs <= 0) return;
  const known = counts.get(name.toLowerCase());
  if (known) known.runs += runs;
  else counts.set(name.toLowerCase(), { name, runs });
}

/** Runs per typeface for each role: named typefaces by structure, the rest inherited from the theme font. */
function roleCounts(scheme: ThemeScheme, census: TypefaceCensus): Record<Role, Counts> {
  const counts: Record<Role, Counts> = { display: new Map(), body: new Map() };
  let titled = 0;
  let other = 0;
  for (const face of census.faces.values()) {
    const major = face.typeface.startsWith("+mj");
    const minor = face.typeface.startsWith("+mn");
    const name = major ? scheme.headingFont : minor ? scheme.bodyFont : face.typeface;
    titled += face.title;
    other += face.other;
    if (!name) continue;
    bump(counts.display, name, face.title);
    bump(counts[major ? "display" : "body"], name, face.other);
  }
  if (scheme.headingFont) bump(counts.display, scheme.headingFont, census.runs.title - titled);
  if (scheme.bodyFont) bump(counts.body, scheme.bodyFont, census.runs.other - other);
  return counts;
}

/**
 * Share of a role's text runs another typeface needs to join that role's
 * stack after the theme font: a family the slides set this widely is part of
 * the look, and the stack falls on to it where the theme font is missing.
 * @provenance design
 */
const MIN_USED_SHARE = 0.2;

/** The most used typeface that is not the theme's, when the slides set it widely. */
function mostlyUsed(counts: Counts, theme: string | undefined): string | undefined {
  const total = [...counts.values()].reduce((sum, entry) => sum + entry.runs, 0);
  const top = [...counts.values()]
    .filter((entry) => !sameName(entry.name, theme))
    .sort((a, b) => b.runs - a.runs)[0];
  return top && total > 0 && top.runs / total >= MIN_USED_SHARE ? top.name : undefined;
}

function hintsOf(name: string | undefined, census: TypefaceCensus): FontClassHints | undefined {
  return name ? census.faces.get(name.toLowerCase())?.hints : undefined;
}

/** The two font roles of a template: theme font, a typeface the slides set widely, and the stack naming them. */
export function planFonts(scheme: ThemeScheme, census: TypefaceCensus): OfficeFontPlan {
  const counts = roleCounts(scheme, census);
  const themes: Record<Role, { name: string | undefined; hints: FontClassHints | undefined }> = {
    display: { name: scheme.headingFont, hints: scheme.headingHints },
    body: { name: scheme.bodyFont, hints: scheme.bodyHints }
  };
  const roles = (["display", "body"] as const).flatMap((role): RoleFont[] => {
    const theme = themes[role].name;
    const used = mostlyUsed(counts[role], theme);
    if (!theme && !used) return [];
    const family =
      generic(themes[role].hints) ??
      generic(hintsOf(theme, census)) ??
      generic(hintsOf(used, census)) ??
      "sans-serif";
    const names = [theme, used].filter((name): name is string => name !== undefined);
    return [
      {
        role,
        ...(theme ? { theme } : {}),
        ...(used ? { used } : {}),
        generic: family,
        stack: designFontStack(names, family)
      }
    ];
  });
  return { roles };
}

/** What the README's font note says, as data: which families are bundled, stand in for another, or are named only. */
export interface OfficeFontReport {
  roles: RoleFont[];
  /** Families with font files written from the package's embedded fonts. */
  bundled: string[];
  /** Families the package embeds but whose file was not written (a warning says why). */
  withheld: string[];
  /** Proprietary family → the open counterpart its stack lists after it. */
  substitutes: Array<{ family: string; substitute: string }>;
  /** Stack families that are neither bundled nor stood in for: installed by name, or fetched from Google Fonts when open. */
  named: string[];
}

export function fontReport(
  plan: OfficeFontPlan,
  embedded: { faces: readonly EmbeddedFace[]; skipped: readonly string[] }
): OfficeFontReport {
  const bundled = [...new Set(embedded.faces.map((face) => face.family))];
  const inStacks = [...new Set(plan.roles.flatMap((role) => stackFamilies(role.stack)))];
  const isBundled = (family: string): boolean => bundled.some((name) => sameName(name, family));
  const substitutes = inStacks.flatMap((family) => {
    const substitute = metricSubstitute(family);
    return substitute && !isBundled(family) ? [{ family, substitute }] : [];
  });
  const standIns = new Set(substitutes.map((entry) => entry.substitute.toLowerCase()));
  const named = inStacks.filter(
    (family) =>
      !isBundled(family) && !metricSubstitute(family) && !standIns.has(family.toLowerCase())
  );
  return { roles: plan.roles, bundled, withheld: [...embedded.skipped], substitutes, named };
}
