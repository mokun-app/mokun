/**
 * Tweak controls a design page declares for itself. The page carries one JSON
 * block, `<script type="application/json" id="mokun-tweaks">`, and the Design
 * tab's Tweaks panel builds a control for each entry:
 *
 *   {"tweaks":[
 *     {"id":"density","label":"Dichte","kind":"range","var":"--density","min":0.8,"max":1.4,"step":0.05},
 *     {"id":"accent","label":"Akzent","kind":"color","var":"--accent"},
 *     {"id":"hero","label":"Hero","kind":"select","attribute":"data-hero",
 *      "options":[{"label":"Geteilt","value":"split"},{"label":"Zentriert","value":"centered"}]},
 *     {"id":"motion","label":"Bewegung","kind":"toggle","attribute":"data-motion","on":"on","off":"off"}]}
 *
 * A tweak targets a custom property on `:root` (`var`; any kind) or a data
 * attribute on `<html>` (`attribute`; select and toggle). The block is page
 * data and so untrusted: every entry is checked here, an entry that fails is
 * left out, and a value the user sets is converted to its CSS / attribute
 * text only here. Labels are the model's words in the user's language; the
 * runtime never interprets them. Pure functions.
 */

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { isRecord } from "../utils/unknown-record.js";
import { isBalancedCssValue, isSafeCssPiece } from "../tools/chart/design-css-value.js";
import {
  DESIGN_TWEAK_ATTRIBUTE_PATTERN,
  DESIGN_TWEAKS_SCRIPT_ID
} from "./design-edit-properties.js";
import { refuse, type DesignRefusal } from "./design-error.js";
import { allElements } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree } from "../utils/html-tree.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type DesignTweakKind = "range" | "select" | "toggle" | "color";
export type DesignTweakValue = string | number | boolean;

export interface DesignTweakOption {
  label: string;
  value: string;
}

/** A declared tweak after validation (exactly one of `var` / `attribute`). */
export interface DesignTweak {
  id: string;
  label: string;
  kind: DesignTweakKind;
  var?: string;
  attribute?: string;
  /** Range: bounds, step (derived when the page gives none) and the CSS unit appended to the number. */
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: DesignTweakOption[];
  /** Toggle: the target text of the two states; no `off` on an attribute removes the attribute. */
  on?: string;
  off?: string;
  /** Shown while the page's own target is not set. */
  default?: DesignTweakValue;
}

/** A declared tweak with the value the page currently has (null when it has none). */
export type DesignPageTweak = DesignTweak & { value: DesignTweakValue | null };

// @provenance contract the page-authoring guide (design-pack/shared/tweaks.md) states it
export const MAX_DESIGN_TWEAKS = 12;
// @provenance contract the page-authoring guide (design-pack/shared/tweaks.md) states it
const MAX_OPTIONS = 12;
const MAX_BLOCK_CHARS = 16 * 1024; // @provenance cap
const MAX_VALUE_CHARS = 120;
/** Label budget in Latin-character equivalents (a CJK label gets a third of the glyphs). */
const LABEL_BUDGET = 40;

const ID = /^[a-z][a-z0-9_-]{0,31}$/;
const VAR_NAME = /^--[A-Za-z0-9_-]{1,48}$/;
const UNIT = /^(?:%|[a-z]{1,4})?$/;
const ATTRIBUTE_VALUE = /^[A-Za-z0-9_.:-]{1,40}$/;
const COLOR =
  /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([-\d.%\s,/a-z]{1,80}\))$/i;

function label(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.slice(0, latinEquivalentCutIndex(text, LABEL_BUDGET)).trimEnd();
}

function finite(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

const round = (value: number): number => Number(value.toFixed(4));

/** A value of the target kind: CSS text for a `var`, identifier text for an attribute. */
function targetText(raw: unknown, forVar: boolean): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (forVar) {
    return text.length <= MAX_VALUE_CHARS && isSafeCssPiece(text) && isBalancedCssValue(text)
      ? text
      : null;
  }
  return ATTRIBUTE_VALUE.test(text) ? text : null;
}

function options(raw: unknown, forVar: boolean): DesignTweakOption[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_OPTIONS) return null;
  const found: DesignTweakOption[] = [];
  for (const entry of raw) {
    const text = isRecord(entry) ? label(entry.label) : null;
    const value = isRecord(entry) ? targetText(entry.value, forVar) : null;
    if (!text || value === null || found.some((option) => option.value === value)) return null;
    found.push({ label: text, value });
  }
  return found;
}

function rangeFields(raw: Record<string, unknown>): Partial<DesignTweak> | null {
  const min = finite(raw.min);
  const max = finite(raw.max);
  if (min === null || max === null || min >= max) return null;
  const given = raw.step === undefined ? null : finite(raw.step);
  if (raw.step !== undefined && (given === null || given <= 0 || given > max - min)) return null;
  const unit = raw.unit === undefined ? "" : raw.unit;
  if (typeof unit !== "string" || !UNIT.test(unit)) return null;
  return { min, max, step: given ?? round((max - min) / 20), unit };
}

function toggleFields(raw: Record<string, unknown>, forVar: boolean): Partial<DesignTweak> | null {
  const on = targetText(raw.on, forVar);
  const off = raw.off === undefined ? undefined : targetText(raw.off, forVar);
  if (on === null || off === null || on === off) return null;
  // A custom property cannot be removed by a tweak, so it needs both states.
  if (forVar && off === undefined) return null;
  return { on, ...(off === undefined ? {} : { off }) };
}

function kindFields(
  kind: DesignTweakKind,
  raw: Record<string, unknown>,
  forVar: boolean
): Partial<DesignTweak> | null {
  switch (kind) {
    case "range":
      return forVar ? rangeFields(raw) : null;
    case "color":
      return forVar ? {} : null;
    case "select": {
      const found = options(raw.options, forVar);
      return found ? { options: found } : null;
    }
    case "toggle":
      return toggleFields(raw, forVar);
  }
}

function validateTweak(raw: unknown): DesignTweak | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !ID.test(raw.id)) return null;
  const text = label(raw.label);
  const kind = raw.kind;
  if (!text || (kind !== "range" && kind !== "select" && kind !== "toggle" && kind !== "color")) {
    return null;
  }
  const hasVar = raw.var !== undefined;
  const hasAttribute = raw.attribute !== undefined;
  if (hasVar === hasAttribute) return null;
  if (hasVar && !(typeof raw.var === "string" && VAR_NAME.test(raw.var))) return null;
  if (
    hasAttribute &&
    !(typeof raw.attribute === "string" && DESIGN_TWEAK_ATTRIBUTE_PATTERN.test(raw.attribute))
  ) {
    return null;
  }
  const fields = kindFields(kind, raw, hasVar);
  if (!fields) return null;
  const tweak: DesignTweak = {
    id: raw.id,
    label: text,
    kind,
    ...(hasVar ? { var: raw.var as string } : { attribute: raw.attribute as string }),
    ...fields
  };
  const keepsDefault =
    raw.default !== undefined && tweakTargetText(tweak, raw.default) !== undefined;
  return keepsDefault ? { ...tweak, default: raw.default as DesignTweakValue } : tweak;
}

/** The declaration block's JSON text, or null when the page has none. */
function declarationText(html: string): string | null {
  for (const element of allElements(parseHtmlTree(html))) {
    if (element.tag === "script" && element.attrs.get("id") === DESIGN_TWEAKS_SCRIPT_ID) {
      return html.slice(element.contentStart, element.contentEnd);
    }
  }
  return null;
}

/**
 * The tweaks a page declares, in declared order: at most {@link MAX_DESIGN_TWEAKS},
 * each valid, with unique ids and targets. A block that is not JSON declares none.
 */
export function parseDesignTweaks(html: string): DesignTweak[] {
  if (!/mokun-tweaks/.test(html)) return [];
  const text = declarationText(html);
  if (text === null || text.length > MAX_BLOCK_CHARS) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    noteSuppressedError("design-tweaks.parseDesignTweaks", error, "probe");
    return [];
  }
  const list = isRecord(parsed) && Array.isArray(parsed.tweaks) ? parsed.tweaks : [];
  const found: DesignTweak[] = [];
  for (const entry of list) {
    if (found.length >= MAX_DESIGN_TWEAKS) break;
    const tweak = validateTweak(entry);
    const target = tweak?.var ?? tweak?.attribute;
    if (
      !tweak ||
      found.some((other) => other.id === tweak.id || (other.var ?? other.attribute) === target)
    ) {
      continue;
    }
    found.push(tweak);
  }
  return found;
}

/**
 * The text a tweak writes for a value of its kind: the CSS value of a `var`,
 * the attribute text, or null to remove the attribute. `undefined` when the
 * value is not one this tweak accepts.
 */
export function tweakTargetText(tweak: DesignTweak, value: unknown): string | null | undefined {
  switch (tweak.kind) {
    case "range": {
      const number = finite(value);
      if (number === null || number < tweak.min! - 1e-9 || number > tweak.max! + 1e-9) {
        return undefined;
      }
      return `${round(number)}${tweak.unit ?? ""}`;
    }
    case "select":
      return typeof value === "string" && tweak.options!.some((option) => option.value === value)
        ? value
        : undefined;
    case "toggle":
      if (typeof value !== "boolean") return undefined;
      return value ? tweak.on! : (tweak.off ?? null);
    case "color":
      return typeof value === "string" && COLOR.test(value.trim()) ? value.trim() : undefined;
  }
}

/** The value a tweak shows for the text its target currently holds (null: not one of its states). */
export function tweakValueOf(
  tweak: DesignTweak,
  text: string | undefined
): DesignTweakValue | null {
  switch (tweak.kind) {
    case "range": {
      const unit = tweak.unit ?? "";
      if (text === undefined || !text.endsWith(unit)) return null;
      const number = Number(text.slice(0, text.length - unit.length));
      return text.trim() && Number.isFinite(number) ? number : null;
    }
    case "select":
      return text !== undefined && tweak.options!.some((option) => option.value === text)
        ? text
        : null;
    case "toggle":
      if (text === tweak.on) return true;
      if (text === undefined) return tweak.off === undefined ? false : null;
      return text === tweak.off ? false : null;
    case "color":
      return text === undefined || !isSafeCssPiece(text) ? null : text;
  }
}

export type TweakEditTarget = { ok: true; tweak: DesignTweak; text: string | null } | DesignRefusal;

/** What a user's value for a declared tweak writes, or why it is refused. */
export function resolveTweakEdit(
  tweaks: readonly DesignTweak[],
  edit: { id: string; value: unknown }
): TweakEditTarget {
  const tweak = tweaks.find((entry) => entry.id === edit.id);
  if (!tweak) return refuse("edit_tweak_unknown", { id: edit.id });
  const text = tweakTargetText(tweak, edit.value);
  return text === undefined
    ? refuse("edit_tweak_value", { id: edit.id })
    : { ok: true, tweak, text };
}
