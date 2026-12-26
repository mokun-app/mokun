/**
 * The approval wording of a browser call's inputs on a page: what is clicked,
 * typed, chosen, uploaded, answered, scrolled or resized.
 */

import type { BrowserPaneCall } from "../../../tools/browser-pane/browser-pane-call.js";
import {
  validatedTargetApprovalPhrase,
  validateBrowserPaneTarget
} from "../../../tools/browser-pane/browser-pane-targets.js";
import type {
  BrowserPaneEmulation,
  BrowserPaneTarget
} from "../../../tools/browser-pane/browser-pane-types.js";
import { toApprovalLine } from "../../../tools/definitions/tool-call-purpose.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { joinedPhrase, phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { BrowserApprovalPage } from "./tool-labels-browser-approval.js";

// Characters of a URL and of typed text the approval shows, and how many options of a list.
// @provenance design
export const APPROVAL_URL_CHARS = 300;

// @provenance design
export const APPROVAL_TYPED_CHARS = 160;

// @provenance design
const APPROVAL_OPTIONS_SHOWN = 8;

export function approvalTarget(target: BrowserPaneTarget | undefined): DisplayPhrase | undefined {
  const validated = validateBrowserPaneTarget(target);
  return validated.ok ? validatedTargetApprovalPhrase(validated) : undefined;
}

export function scrollPhrase(call: {
  target: BrowserPaneTarget | undefined;
  deltaY: number | undefined;
}): DisplayPhrase {
  const target = call.target ? approvalTarget(call.target) : undefined;
  if (call.deltaY === undefined) {
    return target
      ? phrase("ask.browser.scroll_to", { target })
      : phrase("ask.browser.scroll_screen");
  }
  const px = Math.abs(Math.round(call.deltaY));
  const up = call.deltaY < 0;
  if (!target) return phrase(up ? "ask.browser.scroll_up" : "ask.browser.scroll_down", { px });
  return phrase(up ? "ask.browser.scroll_up_at" : "ask.browser.scroll_down_at", { px, target });
}

const UNUSABLE_TARGET = (): DisplayPhrase => phrase("ask.browser.unusable_target");

/** A click with the button, count and held keys it will use. */
export function clickPhrase(call: Extract<BrowserPaneCall, { action: "click" }>): DisplayPhrase {
  const target = approvalTarget(call.target);
  if (!target) return phrase("ask.browser.click_no_target");
  const { button, count, modifiers } = call.options ?? {};
  const kind =
    button === "right"
      ? "ask.browser.click_right"
      : button === "middle"
        ? "ask.browser.click_middle"
        : count === 2
          ? "ask.browser.click_double"
          : count === 3
            ? "ask.browser.click_triple"
            : "ask.browser.click";
  let action = phrase(kind, { target });
  if (button !== undefined && count !== undefined) {
    action = phrase("ask.browser.click_times", { action, count });
  }
  return modifiers?.length
    ? phrase("ask.browser.click_holding", { action, keys: modifiers.join("+") })
    : action;
}

export function typePhrase(call: Extract<BrowserPaneCall, { action: "type" }>): DisplayPhrase {
  if (call.value === undefined) return phrase("ask.browser.type_no_text");
  const into = call.target
    ? (approvalTarget(call.target) ?? UNUSABLE_TARGET())
    : phrase("ask.browser.focused_field");
  let typed = phrase("ask.browser.type_into", {
    text: toApprovalLine(call.value, APPROVAL_TYPED_CHARS),
    target: into
  });
  if (call.clear) typed = phrase("ask.browser.replacing", { action: typed });
  if (call.submit) typed = phrase("ask.browser.then_enter", { action: typed });
  return typed;
}

export function setValuePhrase(
  call: Extract<BrowserPaneCall, { action: "set_value" }>
): DisplayPhrase {
  const target = approvalTarget(call.target);
  const { value } = call;
  if (!target || value === undefined) return phrase("ask.browser.set_value_none");
  if (typeof value === "boolean") {
    return phrase(value ? "ask.browser.set_on" : "ask.browser.set_off", { target });
  }
  if (typeof value === "string") {
    return phrase("ask.browser.set_value", {
      target,
      text: toApprovalLine(value, APPROVAL_TYPED_CHARS)
    });
  }
  const shown = value
    .slice(0, APPROVAL_OPTIONS_SHOWN)
    .map((option) => textPhrase(toApprovalLine(option, 60)));
  const options =
    shown.length > 0
      ? joinedPhrase("ask.layout.list", shown as [DisplayPhrase, ...DisplayPhrase[]])
      : textPhrase("");
  return phrase("ask.browser.select_options", { target, options });
}

export function dialogPhrase(
  call: Extract<BrowserPaneCall, { action: "dialog" }>,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  if (call.accept === undefined) return phrase("ask.browser.dialog_no_answer");
  if (!page?.dialog) return phrase("ask.browser.dialog_none");
  const message = toApprovalLine(page.dialog.message, APPROVAL_TYPED_CHARS);
  if (!call.accept) return phrase("ask.browser.dialog_dismiss", { message });
  return call.text === undefined
    ? phrase("ask.browser.dialog_accept", { message })
    : phrase("ask.browser.dialog_accept_text", {
        message,
        text: toApprovalLine(call.text, APPROVAL_TYPED_CHARS)
      });
}

export function uploadPhrase(call: Extract<BrowserPaneCall, { action: "upload" }>): DisplayPhrase {
  if (!call.files?.length) return phrase("ask.browser.upload_no_files");
  const shown = call.files
    .slice(0, APPROVAL_OPTIONS_SHOWN)
    .map((file) => textPhrase(toApprovalLine(file, APPROVAL_URL_CHARS)));
  const files = joinedPhrase("ask.layout.list", shown as [DisplayPhrase, ...DisplayPhrase[]]);
  const target = call.target ? approvalTarget(call.target) : undefined;
  return target
    ? phrase("ask.browser.upload_into", { files, target })
    : phrase("ask.browser.upload", { files });
}

export function viewportPhrase(emulation: BrowserPaneEmulation | undefined): DisplayPhrase {
  if (!emulation) return phrase("ask.browser.viewport_none");
  const parts = [
    emulation.preset,
    emulation.width !== undefined ? `${emulation.width}x${emulation.height}` : undefined,
    emulation.colorScheme
  ].filter((part): part is string => part !== undefined);
  return phrase("ask.browser.viewport", { details: parts.join(", ") });
}
