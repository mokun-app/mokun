/**
 * Typed readings of the `browser` tool's loose arguments: scalars, and the
 * nested objects (`options`, `region`, `viewport`, `value`, `steps`). Local
 * models stringify numbers, booleans, objects and arrays, so each reader takes
 * either spelling. A value that is present but unusable comes back as a
 * `problem` sentence for the model — never silently narrowed to a default.
 */

import { coerceJsonArray, coerceJsonObject } from "../../utils/tool-arg-utils.js";
import {
  BROWSER_PANE_CLICK_BUTTONS,
  BROWSER_PANE_COLOR_SCHEMES,
  BROWSER_PANE_VIEWPORT_PRESETS
} from "../definitions/browser-pane-tools.js";
import type {
  BrowserPaneClickOptions,
  BrowserPaneEmulation,
  BrowserPaneFieldValue,
  BrowserPaneRegion,
  BrowserPaneTarget
} from "./browser-pane-types.js";
import { normalizeBrowserPaneRef } from "./browser-pane-targets.js";

export function coerceNumberArg(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value.trim().replace(/px$/i, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function stringArg(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() ? value : undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

/** A parsed value, or the reason the model's spelling of it cannot be used. */
export type ArgReading<T> = { value?: T; problem?: string };

/** Clicks one gesture may make: single, double, triple. @provenance contract */
const CLICK_COUNT_MAX = 3;

/** Lowest / highest screenshot downscale the schema offers. @provenance contract */
export const SCREENSHOT_SCALE_RANGE = { min: 0.1, max: 1 } as const;

/** Playwright's names for the keys held during a click; the common spellings map onto them. */
const MODIFIER_NAMES: Readonly<Record<string, string>> = {
  alt: "Alt",
  option: "Alt",
  control: "Control",
  ctrl: "Control",
  meta: "Meta",
  cmd: "Meta",
  command: "Meta",
  shift: "Shift"
};

function modifiersOf(raw: unknown): ArgReading<string[]> {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? coerceModifierText(raw) : [];
  const names: string[] = [];
  for (const item of list) {
    const name = typeof item === "string" ? MODIFIER_NAMES[item.trim().toLowerCase()] : undefined;
    if (!name) return { problem: "modifiers must be names of Shift, Control, Alt or Meta." };
    if (!names.includes(name)) names.push(name);
  }
  return names.length > 0 ? { value: names } : {};
}

function coerceModifierText(text: string): unknown[] {
  const array = coerceJsonArray(text);
  return array.length > 0 ? array : text.split(/[\s,+]+/).filter(Boolean);
}

/** Click options from the flattened args (`options` is spread onto the root); undefined for a plain click. */
export function clickOptionsFromArgs(
  args: Record<string, unknown>
): ArgReading<BrowserPaneClickOptions> {
  const options: BrowserPaneClickOptions = {};
  if (args.button !== undefined) {
    const button = typeof args.button === "string" ? args.button.trim().toLowerCase() : "";
    const known = (BROWSER_PANE_CLICK_BUTTONS as readonly string[]).includes(button);
    if (!known) return { problem: "button must be left, right or middle." };
    if (button !== "left") options.button = button as "right" | "middle";
  }
  const rawCount = args.count ?? args.click_count ?? args.clickCount;
  if (rawCount !== undefined) {
    const count = coerceNumberArg(rawCount);
    if (count === undefined || !Number.isInteger(count) || count < 1 || count > CLICK_COUNT_MAX) {
      return { problem: `count must be 1, 2 or ${CLICK_COUNT_MAX}.` };
    }
    if (count > 1) options.count = count;
  }
  if (args.modifiers !== undefined) {
    const modifiers = modifiersOf(args.modifiers);
    if (modifiers.problem) return { problem: modifiers.problem };
    if (modifiers.value) options.modifiers = modifiers.value;
  }
  return Object.keys(options).length > 0 ? { value: options } : {};
}

/** The screenshot zoom area; all four sides are required, so a half-written region is a problem. */
export function regionFromArgs(raw: unknown): ArgReading<BrowserPaneRegion> {
  if (raw === undefined || raw === null) return {};
  const source = coerceJsonObject(raw);
  const x = coerceNumberArg(source?.x);
  const y = coerceNumberArg(source?.y);
  const width = coerceNumberArg(source?.width ?? source?.w);
  const height = coerceNumberArg(source?.height ?? source?.h);
  if (x === undefined || y === undefined || !width || !height || width < 0 || height < 0) {
    return { problem: "region needs x, y, width and height (viewport CSS px)." };
  }
  return { value: { x, y, width, height } };
}

/** The screenshot downscale, 0.1 to 1. */
export function scaleFromArgs(raw: unknown): ArgReading<number> {
  if (raw === undefined) return {};
  const scale = coerceNumberArg(raw);
  const { min, max } = SCREENSHOT_SCALE_RANGE;
  if (scale === undefined || scale < min || scale > max) {
    return { problem: `scale must be between ${min} and ${max}.` };
  }
  return { value: scale };
}

function oneOf<T extends string>(list: readonly T[], raw: unknown): T | undefined {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return list.find((item) => item === text);
}

/** The `viewport` action's input: an object, a bare preset name, or the same keys at the root. */
export function emulationFromArgs(args: Record<string, unknown>): ArgReading<BrowserPaneEmulation> {
  const nested = coerceJsonObject(args.viewport);
  const source = nested ?? args;
  const presetRaw = typeof args.viewport === "string" ? args.viewport : source.preset;
  const schemeRaw = source.color_scheme ?? source.colorScheme ?? source.scheme;
  const preset = oneOf(BROWSER_PANE_VIEWPORT_PRESETS, presetRaw);
  const colorScheme = oneOf(BROWSER_PANE_COLOR_SCHEMES, schemeRaw);
  const width = coerceNumberArg(source.width);
  const height = coerceNumberArg(source.height);
  const emulation: BrowserPaneEmulation = {
    ...(preset ? { preset } : {}),
    ...(width !== undefined && height !== undefined ? { width, height } : {}),
    ...(colorScheme ? { colorScheme } : {})
  };
  const unusable =
    (presetRaw !== undefined && !preset) ||
    (schemeRaw !== undefined && !colorScheme) ||
    (width === undefined) !== (height === undefined) ||
    (width !== undefined && height !== undefined && (width < 1 || height < 1));
  if (unusable || Object.keys(emulation).length === 0) {
    return {
      problem:
        "viewport needs a preset (mobile, tablet, desktop, fit), width and height, or color_scheme (light, dark)."
    };
  }
  return { value: emulation };
}

/** What `set_value` writes: a checkbox state, several options (JSON array), or text. */
export function fieldValueFromArgs(raw: unknown): BrowserPaneFieldValue | undefined {
  if (typeof raw === "boolean") return raw;
  if (Array.isArray(raw)) {
    const items = raw.filter((item): item is string => typeof item === "string");
    return items.length === raw.length ? items : undefined;
  }
  if (typeof raw === "number") return String(raw);
  if (typeof raw !== "string") return undefined;
  const list = raw.trim().startsWith("[") ? coerceJsonArray(raw) : [];
  if (list.length > 0 && list.every((item) => typeof item === "string")) return list;
  return raw;
}

/** The file paths of an `upload` as the model wrote them: a list, a stringified list or one path. */
export function filesFromArgs(args: Record<string, unknown>): string[] | undefined {
  const raw = args.files ?? args.paths ?? args.file ?? args.path;
  const list =
    Array.isArray(raw) || (typeof raw === "string" && raw.trim().startsWith("["))
      ? coerceJsonArray(raw)
      : [raw];
  const files = list.flatMap((entry) =>
    typeof entry === "string" && entry.trim() ? [entry.trim()] : []
  );
  return files.length > 0 ? files : undefined;
}

/** The `steps` of a batch as the model wrote them; each is validated by `browser-pane-batch.ts`. */
export function batchStepsFromArgs(raw: unknown): unknown[] | undefined {
  const list = coerceJsonArray(raw);
  return list.length > 0 ? list : undefined;
}

/** Pick the element target from root keys; undefined when none is given. */
export function targetFromArgs(
  args: Record<string, unknown>,
  options: { includeText: boolean }
): BrowserPaneTarget | undefined {
  const target: BrowserPaneTarget = {};
  const rawSelector = stringArg(args.selector);
  // `ref` names a snapshot ref; a ref written into `selector` (the older spelling) is read as one too.
  const ref = normalizeBrowserPaneRef(stringArg(args.ref)) ?? normalizeBrowserPaneRef(rawSelector);
  const role = stringArg(args.role);
  const name = stringArg(args.name);
  const text = options.includeText ? stringArg(args.text) : undefined;
  const selector = normalizeBrowserPaneRef(rawSelector) ? undefined : rawSelector;
  const x = coerceNumberArg(args.x);
  const y = coerceNumberArg(args.y);
  const nth = coerceNumberArg(args.nth ?? args.index);
  if (ref) target.ref = ref;
  if (role) target.role = role;
  if (name) target.name = name;
  if (text) target.text = text;
  if (selector) target.selector = selector;
  if (x !== undefined) target.x = x;
  if (y !== undefined) target.y = y;
  const hasTarget = Object.keys(target).length > 0;
  if (hasTarget && nth !== undefined) target.nth = nth;
  return hasTarget ? target : undefined;
}

/** The drop point of a drag: an object of target keys, or a bare ref / selector. */
export function destinationFromArgs(raw: unknown): BrowserPaneTarget | undefined {
  const keys = coerceJsonObject(raw);
  if (keys) return targetFromArgs(keys, { includeText: true });
  const bare = stringArg(raw);
  return bare ? targetFromArgs({ selector: bare }, { includeText: true }) : undefined;
}
