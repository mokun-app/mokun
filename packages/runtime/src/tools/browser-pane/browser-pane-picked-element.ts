/**
 * A picked element as the runtime holds it: the page-side facts arrive
 * untrusted and are validated here, and its selector is built from its path.
 */

import { isRecord } from "../../utils/unknown-record.js";

/** One element on the way from the picked element up to its tree's root. */
export interface PickedElementPathStep {
  tag: string;
  id?: string;
  /** The id matches exactly one element of the tree. */
  idUnique?: boolean;
  /** 1-based position among same-tag siblings. */
  nthOfType: number;
  /** Same-tag siblings including this one. */
  ofType: number;
}

export interface PickedElementBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a frame's element is to be found: the frame's origin and the iframe elements leading to it. */
export interface PickedElementFrame {
  origin?: string;
  /** CSS selector of the iframe, or `a >> b` when frames are nested (each in its parent's document). */
  selector?: string;
}

export interface PickedElement {
  tag: string;
  /** Computed accessibility role / name (what the agent's snapshot shows). */
  role?: string;
  name?: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
  text: string;
  textTruncated: boolean;
  html: string;
  htmlTruncated: boolean;
  /** `html` is the element's markup in the page file (a patch can match it), not the live DOM's. */
  htmlFromSource?: boolean;
  /** Computed style values the page reported for the element (property → value). */
  computedStyles?: Record<string, string>;
  /** CSS px in the element's frame viewport. */
  rect: PickedElementBox;
  viewport: { width: number; height: number };
  /** Inside a shadow root: the selector is relative to that root. */
  shadow: boolean;
  /** Set when the element lives in an iframe. */
  frameUrl?: string;
  /** The iframe it was picked in, when the picker could name it. */
  frame?: PickedElementFrame;
  /** Element first, then its ancestors. */
  path: PickedElementPathStep[];
}

export function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function clipChars(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`
    : value;
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function parseStep(raw: unknown): PickedElementPathStep | null {
  if (!isRecord(raw)) return null;
  const tag = text(raw.tag);
  const nthOfType = finite(raw.nthOfType);
  const ofType = finite(raw.ofType);
  if (!tag || nthOfType === undefined || ofType === undefined) return null;
  const id = text(raw.id);
  return {
    tag,
    nthOfType,
    ofType,
    ...(id ? { id, idUnique: raw.idUnique === true } : {})
  };
}

function parseBox(raw: unknown): PickedElementBox {
  const box = isRecord(raw) ? raw : {};
  return {
    x: finite(box.x) ?? 0,
    y: finite(box.y) ?? 0,
    width: finite(box.width) ?? 0,
    height: finite(box.height) ?? 0
  };
}

/**
 * Dump-size limits of a page-reported style map, not window budgets (the
 * reference text is budgeted separately).
 * @provenance cap
 */
const COMPUTED_STYLE_MAX_ENTRIES = 40;
/** @provenance cap */
const COMPUTED_STYLE_VALUE_MAX_CHARS = 120;

/** The page's style map: property-name keys with single-line string values; undefined when nothing is left. */
function parseComputedStyles(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const styles: Record<string, string> = {};
  for (const [property, value] of Object.entries(raw)) {
    if (Object.keys(styles).length >= COMPUTED_STYLE_MAX_ENTRIES) break;
    if (!/^-{0,2}[a-z][a-z0-9-]*$/.test(property) || typeof value !== "string") continue;
    const flat = value.replace(/\s+/g, " ").trim();
    if (flat) styles[property] = clipChars(flat, COMPUTED_STYLE_VALUE_MAX_CHARS);
  }
  return Object.keys(styles).length > 0 ? styles : undefined;
}

/** Validate the page script's answer; null when it is not an element description. */
export function parsePickedElement(
  raw: unknown,
  accessibility: { role?: string; name?: string } = {}
): PickedElement | null {
  if (!isRecord(raw)) return null;
  const tag = text(raw.tag);
  if (!tag) return null;
  const path = Array.isArray(raw.path)
    ? raw.path.map(parseStep).filter((step): step is PickedElementPathStep => step !== null)
    : [];
  const attributes: Record<string, string> = {};
  if (isRecord(raw.attributes)) {
    for (const [key, value] of Object.entries(raw.attributes)) {
      if (typeof value === "string") attributes[key] = value;
    }
  }
  const classes = Array.isArray(raw.classes)
    ? raw.classes.filter((name): name is string => typeof name === "string" && name.length > 0)
    : [];
  const viewport = parseBox(raw.viewport);
  const id = text(raw.id);
  const frameUrl = text(raw.frameUrl);
  const role = accessibility.role?.trim();
  const name = accessibility.name?.replace(/\s+/g, " ").trim();
  const computedStyles = parseComputedStyles(raw.computedStyles);
  return {
    tag,
    ...(role ? { role } : {}),
    ...(name ? { name } : {}),
    ...(id ? { id } : {}),
    classes,
    attributes,
    text: typeof raw.text === "string" ? raw.text : "",
    textTruncated: raw.textTruncated === true,
    html: typeof raw.html === "string" ? raw.html : "",
    htmlTruncated: raw.htmlTruncated === true,
    ...(computedStyles ? { computedStyles } : {}),
    rect: parseBox(raw.rect),
    viewport: { width: viewport.width, height: viewport.height },
    shadow: raw.shadow === true,
    ...(frameUrl ? { frameUrl } : {}),
    path: path.length > 0 ? path : [{ tag, nthOfType: 1, ofType: 1 }]
  };
}

/** CSSOM `CSS.escape` for identifiers (ids, which may start with a digit). */
export function cssEscapeIdentifier(value: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    const code = value.charCodeAt(index);
    const leadingDigit =
      code >= 48 && code <= 57 && (index === 0 || (index === 1 && value.charCodeAt(0) === 45));
    if (code === 0) {
      out += "�";
    } else if ((code >= 1 && code <= 31) || code === 127 || leadingDigit) {
      out += `\\${code.toString(16)} `;
    } else if (index === 0 && code === 45 && value.length === 1) {
      out += `\\${char}`;
    } else if (
      code >= 128 ||
      code === 45 ||
      code === 95 ||
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122)
    ) {
      out += char;
    } else {
      out += `\\${char}`;
    }
  }
  return out;
}

/**
 * A selector unique by construction: the nearest unique id, else the
 * `nth-of-type` chain from `body` (or the shadow root) down to the element.
 */
export function pickedElementSelector(path: readonly PickedElementPathStep[]): string {
  const segments: string[] = [];
  for (const step of path) {
    if (step.id && step.idUnique) {
      segments.unshift(`#${cssEscapeIdentifier(step.id)}`);
      break;
    }
    segments.unshift(step.ofType > 1 ? `${step.tag}:nth-of-type(${step.nthOfType})` : step.tag);
    if (step.tag === "body") break;
  }
  return segments.join(" > ");
}
