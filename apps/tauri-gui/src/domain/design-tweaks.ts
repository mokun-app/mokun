/**
 * The controls a design page declares for itself (`getDesignPageTokens`
 * `tweaks`, validated by the runtime in `design/design-tweaks.ts`): the wire
 * reader, the control each kind becomes, and the merge of unsaved previews.
 * Labels already arrive in the user's language; the runtime owns every rule
 * about what a value writes, so this only shapes what Fine-tune draws.
 */

import { isRecord } from "./is-record.js";

export type DesignTweakKind = "range" | "select" | "toggle" | "color";
export type DesignTweakValue = string | number | boolean;

export interface DesignTweakOption {
  label: string;
  value: string;
}

/** A declared tweak with the value the page currently has (null: none of its states). */
export interface DesignTweakView {
  id: string;
  label: string;
  kind: DesignTweakKind;
  var?: string;
  attribute?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: DesignTweakOption[];
  default?: DesignTweakValue;
  value: DesignTweakValue | null;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

function tweakValue(value: unknown): DesignTweakValue | null {
  return typeof value === "string" || typeof value === "boolean" || num(value) !== undefined
    ? (value as DesignTweakValue)
    : null;
}

function readOptions(value: unknown): DesignTweakOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    isRecord(entry) && str(entry.value) && str(entry.label)
      ? [{ label: str(entry.label), value: str(entry.value) }]
      : []
  );
}

const KINDS: readonly DesignTweakKind[] = ["range", "select", "toggle", "color"];
const readKind = (value: unknown): DesignTweakKind | null =>
  KINDS.find((kind) => kind === value) ?? null;

function readTweak(entry: unknown): DesignTweakView | null {
  if (!isRecord(entry) || !str(entry.id) || !str(entry.label)) return null;
  const kind = readKind(entry.kind);
  if (!kind) return null;
  const base = {
    id: str(entry.id),
    label: str(entry.label),
    kind,
    ...(str(entry.var) ? { var: str(entry.var) } : {}),
    ...(str(entry.attribute) ? { attribute: str(entry.attribute) } : {}),
    ...(tweakValue(entry.default) !== null ? { default: tweakValue(entry.default)! } : {}),
    value: tweakValue(entry.value)
  };
  if (kind === "range") {
    const min = num(entry.min);
    const max = num(entry.max);
    if (min === undefined || max === undefined || min >= max) return null;
    const step = num(entry.step);
    return {
      ...base,
      min,
      max,
      step: step !== undefined && step > 0 ? step : (max - min) / 20,
      unit: str(entry.unit)
    };
  }
  if (kind === "select") {
    const options = readOptions(entry.options);
    return options.length > 0 ? { ...base, options } : null;
  }
  return base;
}

/** The tweaks of a `getDesignPageTokens` answer, in declared order; malformed entries are left out. */
export function readDesignTweaks(result: unknown): DesignTweakView[] {
  const list = isRecord(result) && Array.isArray(result.tweaks) ? result.tweaks : [];
  const seen = new Set<string>();
  return list.flatMap((entry) => {
    const tweak = readTweak(entry);
    if (!tweak || seen.has(tweak.id)) return [];
    seen.add(tweak.id);
    return [tweak];
  });
}

/** The custom properties tweaks drive: Fine-tune does not list them a second time as raw tokens. */
export function tweakedVariables(tweaks: readonly DesignTweakView[]): Set<string> {
  return new Set(tweaks.flatMap((tweak) => (tweak.var ? [tweak.var] : [])));
}

/** What a range shows next to its slider: the number and the unit the page appends. */
export function formatTweakNumber(value: number, unit: string): string {
  return `${Number(value.toFixed(4))}${unit}`;
}

/** The control a tweak is drawn as, with the value it shows. */
export type DesignTweakControl =
  | { control: "slider"; min: number; max: number; step: number; unit: string; value: number }
  | {
      control: "choice";
      options: DesignTweakOption[];
      value: string | null;
      /** Few options read best side by side; more go into a menu. */
      segmented: boolean;
    }
  | { control: "switch"; checked: boolean }
  | { control: "color"; value: string };

const SEGMENTED_OPTIONS = 3;

/** A draft over the page's value over the page's default; the first state when it has none. */
export function tweakShownValue(
  tweak: DesignTweakView,
  draft: DesignTweakValue | undefined
): DesignTweakValue | null {
  return draft ?? tweak.value ?? tweak.default ?? null;
}

export function tweakControl(
  tweak: DesignTweakView,
  draft: DesignTweakValue | undefined
): DesignTweakControl {
  const value = tweakShownValue(tweak, draft);
  switch (tweak.kind) {
    case "range": {
      const min = tweak.min ?? 0;
      const max = tweak.max ?? 1;
      const shown = typeof value === "number" ? Math.min(max, Math.max(min, value)) : min;
      return {
        control: "slider",
        min,
        max,
        step: tweak.step ?? (max - min) / 20,
        unit: tweak.unit ?? "",
        value: shown
      };
    }
    case "select": {
      const options = tweak.options ?? [];
      return {
        control: "choice",
        options,
        value:
          typeof value === "string" && options.some((option) => option.value === value)
            ? value
            : null,
        segmented: options.length <= SEGMENTED_OPTIONS
      };
    }
    case "toggle":
      return { control: "switch", checked: value === true };
    case "color":
      return { control: "color", value: typeof value === "string" ? value : "" };
  }
}

/** The drafts that differ from what the page has: the writes a Save amounts to, in declared order. */
export function tweakChanges(
  tweaks: readonly DesignTweakView[],
  drafts: Readonly<Record<string, DesignTweakValue>>
): Array<{ id: string; value: DesignTweakValue }> {
  return tweaks.flatMap((tweak) => {
    const draft = drafts[tweak.id];
    return draft !== undefined && draft !== tweakShownValue(tweak, undefined)
      ? [{ id: tweak.id, value: draft }]
      : [];
  });
}

/** The tweaks as the page has them once `written` values are saved. */
export function tweaksAfterWrites(
  tweaks: readonly DesignTweakView[],
  written: ReadonlyArray<{ id: string; value: DesignTweakValue }>
): DesignTweakView[] {
  return tweaks.map((tweak) => {
    const hit = written.find((change) => change.id === tweak.id);
    return hit ? { ...tweak, value: hit.value } : tweak;
  });
}

/** One preview answer's `<html>` attributes (name → value, null removes); anything else is dropped. */
export function readPreviewAttributes(value: unknown): Record<string, string | null> | undefined {
  if (!isRecord(value)) return undefined;
  const found: Record<string, string | null> = {};
  for (const [name, attribute] of Object.entries(value)) {
    if (attribute === null || typeof attribute === "string") found[name] = attribute;
  }
  return Object.keys(found).length > 0 ? found : undefined;
}

/**
 * Every unsaved preview into what the frame shows: the stylesheets one after
 * the other and the whole set of `<html>` attributes (null: nothing to show).
 */
export function mergePreviews(
  parts: ReadonlyArray<{ css: string | null; attributes?: Record<string, string | null> }>
): { css: string | null; attributes: Record<string, string | null> | null } {
  const css = parts.flatMap((part) => (part.css ? [part.css] : [])).join("\n");
  const attributes = Object.assign({}, ...parts.map((part) => part.attributes ?? {}));
  return {
    css: css || null,
    attributes: Object.keys(attributes).length > 0 ? attributes : null
  };
}
