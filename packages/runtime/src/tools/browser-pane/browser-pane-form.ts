/**
 * Form fields set to a value rather than typed into: the `set_value` action.
 *
 * Contract
 * - `setFieldValue` finds the field by `target` (ref / role+name / text /
 *   selector) and writes `value` the way its kind needs:
 *   - `<select>` / listbox / combobox: a string picks the option by label (or
 *     value) and a string array picks several (`<select multiple>`); no option
 *     matching names the labels that exist.
 *   - checkbox / radio / switch: `true` / `false` (the strings `"true"` /
 *     `"false"` too) puts it in that state; a radio can only be turned on.
 *   - text-like input, textarea, contenteditable: the string replaces the
 *     content (the field is cleared first) and `input` / `change` fire.
 *   - range / date / color inputs: the string is the value the input accepts.
 * - Label `Set <target>`; `detail` says the field's value afterwards, so a
 *   rejected value (a select that kept its old option) is visible.
 *
 * Failure messages the model sees: the field kind does not take that value
 * type ("<target> is a checkbox; pass true or false"), an option that does not
 * exist (with the available labels), a disabled or read-only field, plus the
 * target sentences of `resolveBrowserPaneTarget`.
 *
 * Text written here is typed content for the workflow recorder: it is never
 * stored (`withoutTypedText` in `browser-pane-workflows.ts`).
 */

import type { Locator, Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import { answerAction, locateTarget, resolutionNote } from "./browser-pane-act-support.js";
import { announceIntent } from "./browser-pane-intent.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { explainActionFailure } from "./browser-pane-failure.js";
import { chooseOptions } from "./browser-pane-form-choice.js";
import {
  FieldValueError,
  OFFERED_OPTIONS_MAX,
  describeField,
  fieldNoun,
  offeredList,
  readBack,
  resolveFieldLocator,
  type FieldInfo
} from "./browser-pane-form-field.js";
import { withSettledActivity } from "./browser-pane-settle.js";
import { conciseError } from "./browser-pane-text.js";
import type {
  BrowserPaneFieldValue,
  BrowserPaneTarget,
  BrowserPaneViewport
} from "./browser-pane-types.js";

/** What the caller of one write knows: the page, the field and how the model named it. */
interface Write {
  page: Page;
  locator: Locator;
  field: FieldInfo;
  label: string;
}

function asBoolean(value: BrowserPaneFieldValue): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const word = value.trim().toLowerCase();
  return word === "true" ? true : word === "false" ? false : undefined;
}

function asStrings(value: BrowserPaneFieldValue): readonly string[] | undefined {
  if (typeof value === "string") return [value];
  return typeof value === "boolean" ? undefined : value;
}

function normalizedText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The option a value names: its label or its value, exactly, then ignoring case and spacing. */
function matchOption(write: Write, wanted: string): number {
  const options = write.field.options;
  const tiers: Array<(option: FieldInfo["options"][number]) => boolean> = [
    (option) => option.label === wanted,
    (option) => option.value === wanted,
    (option) => normalizedText(option.label) === normalizedText(wanted),
    (option) => normalizedText(option.value) === normalizedText(wanted)
  ];
  for (const test of tiers) {
    const index = options.findIndex(test);
    if (index < 0) continue;
    if (options[index]!.disabled) {
      throw new FieldValueError(`The option “${wanted}” of ${write.label} is disabled.`);
    }
    return index;
  }
  const labels = options.map((option) => option.label || option.value);
  throw new FieldValueError(
    `${write.label} has no option “${wanted}”; it offers: ${offeredList(labels, OFFERED_OPTIONS_MAX)}.`
  );
}

async function setSelect(write: Write, value: BrowserPaneFieldValue): Promise<void> {
  const { field, label } = write;
  const wanted = asStrings(value);
  const offers = offeredList(
    field.options.map((option) => option.label || option.value),
    OFFERED_OPTIONS_MAX
  );
  if (!wanted) {
    throw new FieldValueError(
      `${label} is a ${fieldNoun(field)}; pass an option label or value as text (it offers: ${offers}).`
    );
  }
  if (wanted.length > 1 && !field.multiple) {
    throw new FieldValueError(`${label} is a select that takes one option; got ${wanted.length}.`);
  }
  const picks = wanted.map((entry) => ({ index: matchOption(write, entry) }));
  await withPaneDeadline("action", (timeout) => write.locator.selectOption(picks, { timeout }));
}

/** Runs in the page: the first label of a form control. */
function firstLabel(element: { labels?: ArrayLike<unknown> | null }): unknown {
  return element.labels?.[0] ?? null;
}

/** A checkbox the page hides shows its label instead: that is what a click has to hit. */
async function clickLabelOf(write: Write): Promise<void> {
  const handle = await write.locator.evaluateHandle(firstLabel as (element: never) => unknown);
  const label = handle.asElement();
  try {
    if (!label) throw new FieldValueError(`${write.label} is hidden and has no label to click.`);
    await withPaneDeadline("action", (timeout) => label.click({ timeout }));
  } finally {
    await handle.dispose();
  }
}

async function setToggle(write: Write, value: BrowserPaneFieldValue): Promise<void> {
  const { field, label, locator } = write;
  const want = asBoolean(value);
  if (want === undefined) {
    throw new FieldValueError(`${label} is a ${fieldNoun(field)}; pass true or false.`);
  }
  if (field.kind === "radio" && !want) {
    throw new FieldValueError(
      `${label} is a radio button, which can only be turned on: pick another option of its group instead.`
    );
  }
  const native = field.tag === "input";
  if (native && (await locator.isVisible())) {
    await withPaneDeadline("action", (timeout) => locator.setChecked(want, { timeout }));
    return;
  }
  if (field.checked === want) return;
  if (native) await clickLabelOf(write);
  else await withPaneDeadline("action", (timeout) => locator.click({ timeout }));
  const after = await describeField(locator);
  if (after.checked !== want) {
    throw new FieldValueError(
      `${label} stayed ${after.checked ? "checked" : "unchecked"} after a click: the page handles it differently.`
    );
  }
}

async function setText(write: Write, value: BrowserPaneFieldValue): Promise<void> {
  const { field, label, locator } = write;
  if (typeof value !== "string") {
    throw new FieldValueError(`${label} is a ${fieldNoun(field)}; pass the text as a string.`);
  }
  if (field.readOnly) throw new FieldValueError(`${label} is read-only.`);
  await withPaneDeadline("action", (timeout) => locator.fill(value, { timeout }));
  if (field.kind === "text" && VALUE_INPUT_TYPES.has(field.type)) {
    // The browser empties a value in the wrong format without an error, and fill() does not check.
    const held = await withPaneDeadline("action", (timeout) => locator.inputValue({ timeout }));
    if (!sameTypedValue(field.type, held, value)) {
      throw new FieldValueError(
        `${label} is a ${fieldNoun(field)} and did not take “${value}”: it holds “${held}” now. Pass the value in the field's own format.`
      );
    }
    return;
  }
  // fill() fires `input` (and `change` for range / date / color); a text field's native `change` waits for blur.
  if (field.kind === "text") {
    await withPaneDeadline("action", (timeout) =>
      locator.evaluate(fireChange as (element: never) => void, undefined, { timeout })
    );
  }
}

/** A colour reads back in lower case; every other typed input keeps the text it took. */
function sameTypedValue(type: string, held: string, asked: string): boolean {
  const wanted = asked.trim();
  return type === "color" ? held === wanted.toLowerCase() : held === wanted;
}

/** Runs in the page. `locator.dispatchEvent` cannot resolve a snapshot's `aria-ref`; `evaluate` can. */
function fireChange(element: { dispatchEvent(event: unknown): boolean }): void {
  const { Event } = globalThis as unknown as { Event: new (type: string, init: object) => unknown };
  element.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
}

/** Input types Playwright's fill sets directly and announces with `input` and `change`. */
const VALUE_INPUT_TYPES: ReadonlySet<string> = new Set([
  "color",
  "date",
  "datetime-local",
  "month",
  "range",
  "time",
  "week"
]);

async function setChoice(write: Write, value: BrowserPaneFieldValue): Promise<void> {
  const wanted = asStrings(value);
  if (!wanted || wanted.some((entry) => !entry.trim())) {
    throw new FieldValueError(
      `${write.label} is a ${fieldNoun(write.field)}; pass the name of the option to pick as text.`
    );
  }
  await chooseOptions(write.page, write.locator, write.field, write.label, wanted);
}

/** Write `value` the way the field's kind takes it. */
async function writeValue(write: Write, value: BrowserPaneFieldValue): Promise<void> {
  const { field, label } = write;
  if (field.disabled) throw new FieldValueError(`${label} is disabled.`);
  switch (field.kind) {
    case "select":
      return setSelect(write, value);
    case "checkbox":
    case "radio":
    case "switch":
      return setToggle(write, value);
    case "text":
    case "editable":
      return setText(write, value);
    case "combobox":
    case "listbox":
      return setChoice(write, value);
    case "other":
      throw new FieldValueError(
        `${label} is a ${fieldNoun(field)}, not a form field set_value can write: it takes select, checkbox, radio, switch, text input, textarea, contenteditable, combobox and listbox.`
      );
  }
}

/** What the field holds after the write, so a value the page rejected shows. */
function valueNote(after: FieldInfo, asked: BrowserPaneFieldValue): string | undefined {
  switch (after.kind) {
    case "select":
    case "listbox":
      return `selected ${after.value ? `“${after.value}”` : "nothing"}`;
    case "combobox":
      return after.secret ? undefined : `shows “${after.value}”`;
    case "text":
    case "editable": {
      const note = readBack(after);
      const changed =
        typeof asked === "string" &&
        !after.secret &&
        normalizedText(after.value) !== normalizedText(asked);
      return changed ? `${note} (the field kept something other than what was asked)` : note;
    }
    default:
      return undefined;
  }
}

/** A password never appears in an answer, not even inside a Playwright error. */
function hideSecret(message: string, secret: BrowserPaneFieldValue | undefined): string {
  return typeof secret === "string" && secret ? message.split(secret).join("…") : message;
}

/** What setting a field looks like: choosing, switching or typing. */
function intentVerb(kind: FieldInfo["kind"]): "select" | "click" | "type" {
  if (kind === "select" || kind === "listbox" || kind === "combobox") return "select";
  return kind === "checkbox" || kind === "radio" || kind === "switch" ? "click" : "type";
}

export async function setFieldValue(
  page: Page,
  target: BrowserPaneTarget,
  value: BrowserPaneFieldValue,
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  const located = await locateTarget(page, target, viewport);
  if ("error" in located) return { ok: false, error: located.error };
  if (located.resolved.kind === "point") {
    return {
      ok: false,
      error: "set_value needs a field (ref, role+name, text or selector), not a point."
    };
  }
  let secret: BrowserPaneFieldValue | undefined;
  try {
    const locator = await resolveFieldLocator(located.resolved.locator);
    const field = await describeField(locator);
    if (field.secret) secret = value;
    await announceIntent(intentVerb(field.kind), { kind: "locator", locator }, viewport);
    const write: Write = { page, locator, field, label: located.label };
    await withSettledActivity(page, () => writeValue(write, value));
    return answerAction(
      page,
      `Set ${located.label}`,
      locator,
      resolutionNote(located),
      valueNote(await describeField(locator), value)
    );
  } catch (error) {
    if (error instanceof FieldValueError) return { ok: false, error: error.message };
    return {
      ok: false,
      error: hideSecret(
        explainActionFailure("Set value failed", error, conciseError(error)),
        secret
      )
    };
  }
}
