/**
 * Picking an option of an ARIA combobox or listbox: open the popup, find the
 * option by its accessible name, click it. A combobox that takes typed text
 * gets the wanted text typed when no option carries that name, so a
 * type-ahead list can filter down to it.
 */

import type { Frame, Locator, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import {
  FieldValueError,
  OFFERED_OPTIONS_MAX,
  offeredList,
  type FieldInfo
} from "./browser-pane-form-field.js";

/** Where a field's options are found. */
interface Popup {
  scope: Frame | Page;
  locator: Locator;
  field: FieldInfo;
  /** The `aria-controls` / `aria-owns` id of the popup, empty when the page gives none. */
  popupId: string;
  label: string;
}

/** The frame a locator's element lives in (the page when it cannot be told). */
async function frameOf(page: Page, locator: Locator): Promise<Frame | Page> {
  const handle = await withPaneDeadline("action", (timeout) => locator.elementHandle({ timeout }));
  try {
    return (await handle?.ownerFrame()) ?? page;
  } finally {
    await handle?.dispose();
  }
}

async function popupIdOf(locator: Locator): Promise<string> {
  return withPaneDeadline("action", (timeout) =>
    locator.evaluate(
      (element: { getAttribute(name: string): string | null }) =>
        element.getAttribute("aria-controls") || element.getAttribute("aria-owns") || "",
      undefined,
      { timeout }
    )
  );
}

/** The visible options of the popup, narrowed to those named `name` when given. */
function optionsOf(popup: Popup, name?: { text: string; exact: boolean }): Locator {
  const within =
    popup.field.kind === "listbox"
      ? popup.locator
      : popup.popupId
        ? popup.scope.locator(`[id="${popup.popupId.replace(/(["\\])/g, "\\$1")}"]`)
        : popup.scope;
  const role = name ? { name: name.text, exact: name.exact } : undefined;
  return within.getByRole("option", role).filter({ visible: true });
}

interface NamedElement {
  getAttribute(name: string): string | null;
  innerText?: string;
}

async function namesOf(options: Locator): Promise<string[]> {
  return options.evaluateAll((elements) =>
    elements.map((element) => {
      const named = element as NamedElement;
      return (named.getAttribute("aria-label") || named.innerText || "")
        .replace(/\s+/g, " ")
        .trim();
    })
  );
}

/** Wait for the popup to show an option; a popup that stays empty is reported by the caller. */
async function waitForOptions(popup: Popup): Promise<void> {
  try {
    await withPaneDeadline("action", (timeout) =>
      optionsOf(popup).first().waitFor({ state: "visible", timeout })
    );
  } catch (error) {
    noteSuppressedError("browser-pane-form-choice.wait-options", error, "probe");
  }
}

/** The one option named `wanted`: an exact accessible name first, then a name that contains it. */
async function locateOption(popup: Popup, wanted: string): Promise<Locator | undefined> {
  await waitForOptions(popup);
  for (const exact of [true, false]) {
    const matches = optionsOf(popup, { text: wanted, exact });
    const count = await matches.count();
    if (count === 1 || (exact && count > 1)) return matches.first();
    if (count > 1) {
      throw new FieldValueError(
        `${count} options of ${popup.label} contain “${wanted}”: ${offeredList(await namesOf(matches), OFFERED_OPTIONS_MAX)}. Pass the full name.`
      );
    }
  }
  return undefined;
}

async function missingOption(popup: Popup, wanted: string): Promise<FieldValueError> {
  const names = await namesOf(optionsOf(popup));
  return new FieldValueError(
    `${popup.label} has no option named “${wanted}”; it offers: ${offeredList(names, OFFERED_OPTIONS_MAX)}.`
  );
}

async function chooseOne(popup: Popup, wanted: string): Promise<void> {
  if (popup.field.kind === "combobox" && (await optionsOf(popup).count()) === 0) {
    await withPaneDeadline("action", (timeout) => popup.locator.click({ timeout }));
  }
  let option = await locateOption(popup, wanted);
  if (!option && popup.field.editable) {
    await withPaneDeadline("action", (timeout) => popup.locator.fill(wanted, { timeout }));
    option = await locateOption(popup, wanted);
  }
  if (!option) throw await missingOption(popup, wanted);
  const selected = (await option.getAttribute("aria-selected")) === "true";
  if (selected && popup.field.multiple) return;
  await withPaneDeadline("action", (timeout) => option.click({ timeout }));
}

/** A multi-select listbox ends up with exactly `wanted`: click away the selected options not asked for. */
async function deselectOthers(popup: Popup, wanted: readonly string[]): Promise<void> {
  const selected = popup.locator.getByRole("option", { selected: true });
  const names = await namesOf(selected);
  const keep = new Set(wanted.map((name) => name.trim().toLowerCase()));
  for (let index = names.length - 1; index >= 0; index -= 1) {
    if (keep.has(names[index]!.toLowerCase())) continue;
    await withPaneDeadline("action", (timeout) => selected.nth(index).click({ timeout }));
  }
}

/** Pick `wanted` in the field's popup (several only in a multi-select listbox or a combobox). */
export async function chooseOptions(
  page: Page,
  locator: Locator,
  field: FieldInfo,
  label: string,
  wanted: readonly string[]
): Promise<void> {
  if (wanted.length > 1 && field.kind === "listbox" && !field.multiple) {
    throw new FieldValueError(
      `${label} is a single-choice listbox; pass one option, not ${wanted.length}.`
    );
  }
  const popup: Popup = {
    scope: await frameOf(page, locator),
    locator,
    field,
    popupId: await popupIdOf(locator),
    label
  };
  if (field.kind === "listbox" && field.multiple) await deselectOthers(popup, wanted);
  for (const name of wanted) await chooseOne(popup, name);
}
