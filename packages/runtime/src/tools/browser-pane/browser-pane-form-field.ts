/**
 * What a form field is, read from the page's own structure (tag, input type,
 * ARIA role and state) — never from its wording. `set_value` asks this before
 * it writes, so a value of the wrong kind is refused with what the field takes,
 * and a label or a wrapper the model targeted is traded for the control it
 * stands for.
 */

import type { Locator } from "playwright";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { capText } from "./browser-pane-text.js";

export type FieldKind =
  | "select"
  | "checkbox"
  | "radio"
  | "switch"
  | "text"
  | "editable"
  | "combobox"
  | "listbox"
  | "other";

export interface FieldOption {
  label: string;
  value: string;
  disabled: boolean;
  selected: boolean;
}

export interface FieldInfo {
  kind: FieldKind;
  /** Lower-case tag name. */
  tag: string;
  /** `type` of an input, else empty. */
  type: string;
  role: string;
  disabled: boolean;
  readOnly: boolean;
  multiple: boolean;
  /** A combobox that takes typed text (an `<input>` or contenteditable). */
  editable: boolean;
  secret: boolean;
  checked: boolean | null;
  /** Current text of a text field / editable region, or what a combobox shows. */
  value: string;
  options: FieldOption[];
}

/** Something a value cannot be written to, said in the sentence the model reads. */
export class FieldValueError extends Error {}

/**
 * Elements that take a value. One selector for the page script and for the
 * descendant lookup, so what counts as a field cannot drift between them.
 */
export const FIELD_SELECTOR =
  'input:not([type=hidden]),select,textarea,[contenteditable=""],[contenteditable="true"],' +
  "[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=listbox],[role=textbox]," +
  "[role=searchbox],[aria-haspopup=listbox]";

/** Parent hops searched for a field around a text the model targeted. @provenance design */
const FIELD_ANCESTOR_HOPS = 3;

/** Options one script run reports of a `<select>`. @provenance cap */
const SELECT_OPTIONS_MAX = 500;

/** Options named in a failure. @provenance cap */
export const OFFERED_OPTIONS_MAX = 12;

/** Longest value read back into an answer, in characters. @provenance cap */
const VALUE_READ_MAX_CHARS = 400;

/** The slice of a DOM element the page-side functions read (this unit compiles without DOM types). */
interface PageElement {
  tagName: string;
  value: string;
  innerText: string;
  checked: boolean;
  readOnly: boolean;
  multiple: boolean;
  isContentEditable: boolean;
  control?: { id: string } | null;
  parentElement: PageElement | null;
  options: ArrayLike<{
    label: string;
    text: string;
    value: string;
    disabled: boolean;
    selected: boolean;
  }>;
  matches(selector: string): boolean;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): ArrayLike<PageElement>;
}

/**
 * Runs in the page: how to reach the control `element` stands for. Nothing it
 * uses may come from this module's scope, so the selector and hop count are its
 * arguments.
 */
function reachControl(
  element: PageElement,
  arg: { field: string; hops: number }
): { id?: string; down?: boolean; up?: number } {
  if (element.matches(arg.field)) return {};
  const control = element.tagName === "LABEL" ? element.control : null;
  if (control) return control.id ? { id: control.id } : { down: true };
  if (element.querySelectorAll(arg.field).length === 1) return { down: true };
  let node = element;
  for (let up = 1; up <= arg.hops && node.parentElement; up += 1) {
    node = node.parentElement;
    if (node.matches(arg.field)) return { up };
  }
  return {};
}

/** Runs in the page: the structure of the field `element` (see {@link FieldInfo}). */
function readField(element: PageElement, arg: { optionsMax: number }): FieldInfo {
  const tag = element.tagName.toLowerCase();
  const type = tag === "input" ? (element.getAttribute("type") || "text").toLowerCase() : "";
  const role = (element.getAttribute("role") || "").toLowerCase();
  const out: FieldInfo = {
    kind: "other",
    tag,
    type,
    role,
    disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
    readOnly: Boolean(element.readOnly) || element.getAttribute("aria-readonly") === "true",
    multiple: false,
    editable: false,
    secret: type === "password",
    checked: null,
    value: "",
    options: []
  };
  const shown = (text: string): string => text.replace(/\s+/g, " ").trim();
  const nonText = ["button", "submit", "reset", "image", "file", "hidden", "checkbox", "radio"];
  const typed = tag === "textarea" || (tag === "input" && !nonText.includes(type));
  if (tag === "select") {
    out.kind = "select";
    out.multiple = element.multiple;
    for (const option of Array.from(element.options).slice(0, arg.optionsMax)) {
      const label = shown(option.label || option.text);
      out.options.push({
        label,
        value: option.value,
        disabled: option.disabled,
        selected: option.selected
      });
    }
    out.value = out.options
      .filter((option) => option.selected)
      .map((option) => option.label)
      .join(", ");
  } else if (tag === "input" && (type === "checkbox" || type === "radio")) {
    out.kind = role === "switch" ? "switch" : type;
    out.checked = element.checked;
  } else if (role === "checkbox" || role === "switch" || role === "radio") {
    out.kind = role;
    out.checked = element.getAttribute("aria-checked") === "true";
  } else if (
    role === "combobox" ||
    (role !== "listbox" && element.getAttribute("aria-haspopup") === "listbox")
  ) {
    out.kind = "combobox";
    out.editable = typed || element.isContentEditable;
    out.value = typed ? element.value : shown(element.innerText);
  } else if (role === "listbox") {
    out.kind = "listbox";
    out.multiple = element.getAttribute("aria-multiselectable") === "true";
    out.value = Array.from(element.querySelectorAll("[role=option][aria-selected=true]"))
      .map((option) => shown(option.innerText))
      .join(", ");
  } else if (typed) {
    out.kind = "text";
    out.value = element.value;
  } else if (element.isContentEditable) {
    out.kind = "editable";
    out.value = element.innerText;
  }
  return out;
}

interface Redirect {
  id?: string;
  down?: boolean;
  up?: number;
}

/** An XPath string literal for any text (single, double or both kinds of quote). */
function xpathLiteral(text: string): string {
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `concat(${text
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `)})`;
}

/** The control behind a label, a wrapper or a text inside a custom control; `locator` when it is the control. */
export async function resolveFieldLocator(locator: Locator): Promise<Locator> {
  const hop = await withPaneDeadline("action", (timeout) =>
    locator.evaluate(
      reachControl as (element: never, arg: { field: string; hops: number }) => Redirect,
      { field: FIELD_SELECTOR, hops: FIELD_ANCESTOR_HOPS },
      { timeout }
    )
  );
  if (hop.id !== undefined) return locator.locator(`xpath=//*[@id=${xpathLiteral(hop.id)}]`);
  if (hop.down) return locator.locator(FIELD_SELECTOR).first();
  if (hop.up) return locator.locator(`xpath=${Array(hop.up).fill("..").join("/")}`);
  return locator;
}

export async function describeField(locator: Locator): Promise<FieldInfo> {
  return withPaneDeadline("action", (timeout) =>
    locator.evaluate(
      readField as (element: never, arg: { optionsMax: number }) => FieldInfo,
      { optionsMax: SELECT_OPTIONS_MAX },
      { timeout }
    )
  );
}

/** What kind of thing the field is, for the sentences that name it. */
export function fieldNoun(field: FieldInfo): string {
  switch (field.kind) {
    case "select":
      return field.multiple ? "multi-select list" : "select";
    case "radio":
      return "radio button";
    case "text":
      if (field.secret) return "password field";
      if (field.tag === "textarea") return "text area";
      return field.type && field.type !== "text" ? `${field.type} field` : "text field";
    case "editable":
      return "editable text region";
    case "other":
      return field.role || field.tag;
    default:
      return field.kind;
  }
}

/** `text` cut at `max` Latin-equivalent characters, marked when it was. */
export function cap(text: string, max: number): string {
  const cut = capText(text, max);
  return cut.truncated ? `${cut.text}…` : cut.text;
}

/** Quoted option labels, at most `max` of them, with the count left out. */
export function offeredList(labels: readonly string[], max: number): string {
  if (labels.length === 0) return "no options";
  const shown = labels
    .slice(0, max)
    .map((label) => `“${cap(label, 40)}”`)
    .join(", ");
  return labels.length > max ? `${shown}, … (${labels.length - max} more)` : shown;
}

/** The field's value as an answer shows it: capped, and never a password. */
export function readBack(field: FieldInfo): string {
  if (field.secret) return "value set (hidden)";
  return `value now “${cap(field.value, VALUE_READ_MAX_CHARS)}”`;
}
