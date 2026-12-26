/** What a point or a selector names on the page, and the facts a pick reports about it. */

import {
  EDITABLE_STYLE_PROPERTIES,
  PICKED_STYLE_PROPERTIES,
  SELECTION_MAX_ELEMENTS
} from "../design/design-edit-properties.js";
import { pickedElementLabel } from "../tools/browser-pane/browser-pane-pick-reference.js";
import { pickedElementSelector } from "../tools/browser-pane/browser-pane-picked-element.js";
import { type PickedElement } from "../tools/browser-pane/browser-pane-picked-element.js";
import { parsePickedElement } from "../tools/browser-pane/browser-pane-picked-element.js";
import { ownTextRuns } from "./inline-text.js";
import {
  ariaOf,
  describeElement,
  findElementBySelector,
  hitTestPoint,
  type PageHit
} from "./page-functions.js";
import { readElementStyle } from "./page-overlays.js";
import { pointedElement } from "./page-pointing.js";
import { pickedImageFact } from "./picked-image.js";
import type {
  DesignPreviewAgentMessage,
  DesignPreviewElement,
  DesignPreviewPickPurpose
} from "./protocol.js";

export interface SelectedElement {
  selector: string;
  element: PickedElement;
}

/**
 * What a hover outlines and a click picks at a point. Sticky edit mode names
 * what the user sees (`page-pointing.ts`): nothing on the page's backdrop.
 */
export function pickTargetAt(x: number, y: number, sticky: boolean): PageHit | null {
  const hit = hitTestPoint(x, y);
  if (!hit || !sticky) return hit;
  const el = pointedElement(hit.el);
  if (!el || el === hit.el) return el ? hit : null;
  // The hit's box carries the offset of the frames it is in; the named ancestor shares them.
  const own = hit.el.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  return {
    el,
    left: box.left + hit.left - own.left,
    top: box.top + hit.top - own.top,
    width: box.width,
    height: box.height
  };
}

/** The facts of one element; null when the page's data does not pass the check. */
export function pickedElementOf(el: Element): PickedElement | null {
  return parsePickedElement(describeElement(el, PICKED_STYLE_PROPERTIES), ariaOf(el));
}

/**
 * Why an Edit pick cannot take the element, null when it can. An edit's selector
 * is applied to the page source; one relative to a shadow root or to a frame
 * inside the page would name another element there. The page itself may sit in
 * the host's iframe (Tauri), so "in a frame" means a document other than the one
 * this agent drives, not `top !== window`.
 */
export function editRefusal(
  el: Element,
  element: PickedElement,
  doc: Document
): "shadow" | "frame" | null {
  const inNestedFrame = el.ownerDocument !== doc;
  if (element.shadow) return "shadow";
  return inNestedFrame ? "frame" : null;
}

/** The facts of each selected element still on the page, in selection order. */
export function selectedElements(selections: readonly string[]): SelectedElement[] {
  return selections.flatMap((selected) => {
    const el = findElementBySelector(selected);
    const element = el ? pickedElementOf(el) : null;
    return element ? [{ selector: pickedElementSelector(element.path), element }] : [];
  });
}

/** `selector` added to the selection, or taken out when it is in; a full selection takes no more. */
export function toggled(selections: readonly string[], selector: string): string[] {
  if (selections.includes(selector)) return selections.filter((entry) => entry !== selector);
  return selections.length < SELECTION_MAX_ELEMENTS ? [...selections, selector] : [...selections];
}

/** An edit pick's style, with the own text runs of a line that carries inline markup, and the facts of an image. */
function editFacts(selector: string) {
  const read = readElementStyle(selector, EDITABLE_STYLE_PROPERTIES);
  const el = read && read.text === undefined ? findElementBySelector(selector) : null;
  const runs = el ? ownTextRuns(el) : null;
  const style = read && runs ? { ...read, runs } : read;
  return { ...(style ? { style } : {}), ...pickedImageFact(selector) };
}

/** The `picked` report; `picks` is the whole selection, empty when the pick stands alone. */
export function pickedMessage(
  purpose: DesignPreviewPickPurpose,
  primary: SelectedElement,
  picks: readonly SelectedElement[],
  collecting: boolean
): DesignPreviewAgentMessage {
  return {
    type: "picked",
    purpose,
    element: primary.element,
    selector: primary.selector,
    label: pickedElementLabel(primary.element),
    ...(purpose === "edit" ? editFacts(primary.selector) : {}),
    collecting,
    elements: (picks.length > 0 ? picks : [primary]).map(
      (pick) => pick.element as DesignPreviewElement
    )
  };
}
