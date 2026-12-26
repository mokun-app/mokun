/**
 * Activity labels for the `browser` tool (the persistent browser pane), one
 * per action. Split out of `tool-labels.ts` by domain; the approval dialog's
 * description of a call is `tool-labels-browser-approval.ts`.
 */

import { normalizeBrowserPaneArgs } from "../../../tools/browser-pane/browser-pane-call.js";
import { batchStepsFromArgs } from "../../../tools/browser-pane/browser-pane-arg-values.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase } from "../../../display-catalog/render-phrase.js";

function shortUrl(value: unknown): string {
  return typeof value === "string"
    ? value
        .trim()
        .replace(/^https?:\/\//, "")
        .slice(0, 60)
    : "";
}

/**
 * What a finished browser step acted on, in the page's own words: a visible name
 * or text, or a key. Selectors and refs stay out, they mean nothing to a reader.
 */
export function browserActionSubject(rawArgs: Record<string, unknown>): string | undefined {
  const args = normalizeBrowserPaneArgs(rawArgs);
  for (const value of [args.name, args.text, args.key]) {
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 50);
  }
  return undefined;
}

/** The step in words, said "in your own browser" when the call runs in the user's own browser. */
export function browserActionPhrase(rawArgs: Record<string, unknown>): DisplayPhrase {
  const step = actionPhrase(rawArgs);
  return rawArgs.engine === "chrome" ? phrase("label.in_your_browser", { action: step }) : step;
}

/** Steps that act on an element or the page. */
function interactionPhrase(
  action: string,
  args: Record<string, unknown>,
  quoted: { target: string } | Record<string, never>
): DisplayPhrase | undefined {
  switch (action) {
    case "click":
      return phrase("label.clicking", quoted);
    case "hover":
      return phrase("label.hovering", quoted);
    case "drag":
      return phrase("label.dragging", quoted);
    case "type":
      return phrase("label.typing_into", quoted);
    case "set_value":
      return phrase("label.setting_a_value", quoted);
    case "find":
      return phrase("label.finding_elements");
    case "press":
      return typeof args.key === "string"
        ? phrase("label.pressing_key", { key: args.key })
        : phrase("label.pressing_a_key");
    case "scroll":
      return phrase("label.scrolling_the_page");
    case "dialog":
      return phrase("label.answering_a_dialog");
    case "upload":
      return phrase("label.uploading_files");
    default:
      return undefined;
  }
}

/** Steps on the pane's tabs, and closing it. */
function tabStepPhrase(action: string, args: Record<string, unknown>): DisplayPhrase | undefined {
  switch (action) {
    case "tabs":
      return phrase("label.listing_browser_tabs");
    case "new_tab": {
      const url = shortUrl(args.url);
      return url ? phrase("label.opening_url_new_tab", { url }) : phrase("label.opening_new_tab");
    }
    case "switch_tab":
      return phrase("label.switching_tabs");
    case "close_tab":
      return phrase("label.closing_a_tab");
    case "close":
      return phrase("label.closing_the_browser");
    default:
      return undefined;
  }
}

/** Batches and recorded workflows. */
function workflowStepPhrase(
  action: string,
  args: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (action) {
    case "batch": {
      const count = batchStepsFromArgs(args.steps)?.length;
      return count
        ? phrase("label.running_browser_steps", { count })
        : phrase("label.running_a_batch");
    }
    case "record_start":
      return phrase("label.starting_recording");
    case "record_stop":
      return phrase("label.saving_workflow");
    case "run_workflow": {
      const workflow =
        (typeof args.workflow === "string" && args.workflow.trim()) ||
        (typeof args.name === "string" && args.name.trim()) ||
        (typeof args.value === "string" && args.value.trim()) ||
        "";
      return workflow
        ? phrase("label.running_workflow", { workflow: workflow.slice(0, 50) })
        : phrase("label.running_a_workflow");
    }
    case "list_workflows":
      return phrase("label.listing_workflows");
    default:
      return undefined;
  }
}

function actionPhrase(rawArgs: Record<string, unknown>): DisplayPhrase {
  // The schema nests the element keys under `target`; the older flat spelling reads the same.
  const args = normalizeBrowserPaneArgs(rawArgs);
  const action = typeof args.action === "string" ? args.action.trim().toLowerCase() : "";
  const target =
    (typeof args.name === "string" && args.name.trim()) ||
    (typeof args.text === "string" && args.text.trim()) ||
    (typeof args.selector === "string" && args.selector.trim()) ||
    (typeof args.ref === "string" && args.ref.trim()) ||
    "";
  const quoted = target ? { target: target.slice(0, 50) } : {};
  switch (action) {
    case "navigate": {
      const url = shortUrl(args.url);
      return url ? phrase("label.opening_url", { url }) : phrase("label.opening_a_page");
    }
    case "snapshot":
      return phrase("label.reading_the_page");
    case "read_text":
      return phrase("label.reading_page_text");
    case "console":
      return phrase("label.reading_the_console");
    case "network":
      return phrase("label.reading_network_requests");
    case "evaluate":
      return phrase("label.running_page_code");
    case "screenshot":
      return phrase("label.taking_screenshot");
    case "viewport":
      return phrase("label.changing_the_viewport");
    case "back":
      return phrase("label.going_back");
    case "forward":
      return phrase("label.going_forward");
    case "reload":
      return phrase("label.reloading_the_page");
    case "wait":
      return phrase("label.waiting_for_the_page");
    case "downloads":
      return phrase("label.listing_downloads");
    case "pdf":
      return phrase("label.saving_page_as_pdf");
    default:
      return (
        interactionPhrase(action, args, quoted) ??
        tabStepPhrase(action, args) ??
        workflowStepPhrase(action, args) ??
        phrase("label.using_the_browser")
      );
  }
}
