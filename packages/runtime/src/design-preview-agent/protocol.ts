/**
 * Wire between the design preview agent (the script the runtime injects into
 * a design page served with `?view=design`) and the client hosting the view:
 * Mac WKWebView, Tauri iframe. Pure: no DOM, no Node — Tauri imports it as
 * `@mokun/runtime/design-preview-agent`; Mac decodes
 * `contracts/design-preview-agent.json` in a unit test.
 *
 * Transport (the agent detects it):
 * - agent → host: `window.webkit.messageHandlers.mokunDesignPreview.postMessage(msg)`
 *   when present, else `window.parent.postMessage({ mokunDesignPreview: msg }, "*")`;
 * - host → agent: Mac `window.mokunDesignPreview.receive(<json>)`; Tauri
 *   `iframe.contentWindow.postMessage({ mokunDesignPreviewHost: msg }, "*")`.
 *
 * Page scripts can forge agent messages: a host treats every message as
 * untrusted data, and the runtime re-validates whatever it stores or admits
 * (`parsePickedElement`, comment anchors).
 */

import { isCount, type DesignPaintReport } from "./protocol-paint.js";
import { parseDirectEdit, type DirectEdit } from "../design/design-direct-edit.js";
import {
  DESIGN_TWEAK_ATTRIBUTE_PATTERN,
  SELECTION_MAX_ELEMENTS
} from "../design/design-edit-properties.js";

import {
  parseDesignPreviewMotionState,
  type DesignPreviewDeckCommand,
  type DesignPreviewMotionCommand,
  type DesignPreviewMotionState
} from "./protocol-pages.js";
import {
  pickedImageOf,
  type DesignPreviewElement,
  type DesignPreviewElementStyle,
  type DesignPreviewImage,
  type DesignPreviewMarker
} from "./protocol-shapes.js";
import {
  finite,
  messageRecord,
  point,
  record,
  rect,
  size,
  type DesignPreviewPoint,
  type DesignPreviewRect,
  type DesignPreviewSize
} from "./protocol-values.js";

export type { DirectEdit } from "../design/design-direct-edit.js";
export {
  designPreviewMotionSceneAt,
  parseDesignPreviewMotionState,
  type DesignPreviewDeckCommand,
  type DesignPreviewMotionCommand,
  type DesignPreviewMotionScene,
  type DesignPreviewMotionState
} from "./protocol-pages.js";
export type {
  DesignPreviewElement,
  DesignPreviewElementStyle,
  DesignPreviewImage,
  DesignPreviewMarker
} from "./protocol-shapes.js";
export type {
  DesignPreviewPoint,
  DesignPreviewRect,
  DesignPreviewSize
} from "./protocol-values.js";

export {
  DESIGN_PAINT_BUDGET_MS,
  DESIGN_PAINT_POLL_MS,
  DESIGN_PAINT_SCAN_LIMIT,
  DESIGN_PAINT_VISIBLE_CAP,
  isDesignPagePainted,
  type DesignPaintReport
} from "./protocol-paint.js";
export {
  DESIGN_DRAFT_MIN_INTERVAL_MS,
  PICKED_STYLE_PROPERTIES,
  SELECTION_MAX_ELEMENTS
} from "../design/design-edit-properties.js";

/** WKScriptMessageHandler name, `window` global and parent-message key of the agent. */
export const DESIGN_PREVIEW_AGENT_CHANNEL = "mokunDesignPreview";
/** Key of a host → agent `postMessage` envelope (iframe hosts). */
export const DESIGN_PREVIEW_HOST_KEY = "mokunDesignPreviewHost";
/** Attribute of the injected `<script>` (the route adds it once). */
export const DESIGN_PREVIEW_SCRIPT_ATTRIBUTE = "data-mokun-design-preview";

export type DesignPreviewMode = "none" | "reference" | "edit" | "comment";
export type DesignPreviewPickPurpose = Exclude<DesignPreviewMode, "none">;
export type DesignPreviewZoomKey = "in" | "out" | "reset" | "fit";
export type DesignPreviewHistoryDirection = "undo" | "redo";

/** ⌘/Ctrl + `+` `=` `-` `0` `9` → the zoom the host applies. */
export function zoomKeyOf(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): DesignPreviewZoomKey | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  switch (event.key) {
    case "+":
    case "=":
      return "in";
    case "-":
    case "_":
      return "out";
    case "0":
      return "reset";
    case "9":
      return "fit";
    default:
      return null;
  }
}

export type DesignPreviewAgentMessage =
  | {
      type: "ready";
      url: string;
      title: string;
      scroll: DesignPreviewPoint;
      viewport: DesignPreviewSize;
    }
  | { type: "scroll"; x: number; y: number }
  | {
      type: "picked";
      purpose: DesignPreviewPickPurpose;
      /** The primary element: the first of `elements`. */
      element: DesignPreviewElement;
      selector: string;
      label: string;
      /** Edit picks only, of the primary. */
      style?: DesignPreviewElementStyle;
      /** The primary is an image (or a picture holding one): its facts, `picked-image.ts`. */
      image?: DesignPreviewImage;
      /** True when the pick added or removed an element and the mode stays on (the user is still collecting). */
      collecting?: boolean;
      /**
       * The whole selection, primary first, at most `SELECTION_MAX_ELEMENTS`: a Shift-, Cmd- or Ctrl-click
       * adds the element to the selection or takes it out and leaves the mode on; a plain click replaces
       * the selection and ends the mode. Absent from an older agent: the selection is `element`.
       */
      elements?: DesignPreviewElement[];
    }
  /**
   * An Edit pick the page cannot take: the element sits in a shadow root or a
   * frame, where its selector would name another element of the page source.
   * Edit mode stays on; the host shows that the element is not editable here.
   */
  | { type: "pickRefused"; purpose: "edit"; reason: "shadow" | "frame" }
  | { type: "selectionRect"; rect: DesignPreviewRect | null; viewport: DesignPreviewSize }
  | { type: "escape" }
  /** A plain click in sticky edit mode that hit no element (the empty page): the host clears its selection. */
  | { type: "deselected" }
  | { type: "zoomKey"; key: DesignPreviewZoomKey }
  /** ⌘Z / ⇧⌘Z (Ctrl on other platforms) typed into the page outside any text field: the host steps the page's history. */
  | { type: "historyKey"; direction: DesignPreviewHistoryDirection }
  /**
   * A bare letter key (lowercased, no modifier, no repeat) typed into the page while a pick mode is on, outside text
   * fields and in-place text editing. The host owns the key to mode table; the agent only forwards, and the page still
   * sees the key by the usual rules.
   */
  | { type: "pageKey"; key: string }
  /** A deck page's shown slide (zero-based) after load and after every change; never sent for other pages. */
  | { type: "deck"; index: number; total: number }
  /**
   * A motion page's film: sent once the page registered its timeline and after every change (while it plays, the
   * time at most four times a second; exact after a seek, play or pause); never sent for other pages.
   */
  | ({ type: "motion" } & DesignPreviewMotionState)
  /** The text of the element Edit mode types into (`setTextEditing`) after each change the user makes in the page. */
  | { type: "textEdited"; selector: string; text: string; runs?: string[] }
  /** Enter or Tab inside the element being typed into: the host ends the typing (`setTextEditing` null) after writing it. */
  | { type: "textDone"; selector: string }
  /**
   * A direct-manipulation gesture ended (a drag to reorder, a spacing or resize handle, an align button): ONE
   * message per gesture, sent on release. `edit` is exactly the `edit` of `editDesignPage` — the host passes it on
   * as it is. `selection` (a reorder) is the selector the selected element has now.
   */
  | { type: "directEdit"; edit: DirectEdit; selection?: string[] }
  /**
   * The answer to `probePaint`: what the page's own document shows (`DesignPaintReport`). A host reveals a
   * page once `isDesignPagePainted` says yes; Mac measures the same facts through `evaluateJavaScript`.
   */
  | ({ type: "paint" } & DesignPaintReport);

export type DesignPreviewHostMessage =
  /**
   * `sticky` (with `mode: "edit"` only) keeps Edit mode on across picks: a plain click picks and the mode stays, a
   * click on the page's backdrop (`page-pointing.ts`) answers `deselected`, and the page keeps its own keys while nothing is selected.
   */
  | { type: "setMode"; mode: DesignPreviewMode; sticky?: boolean }
  | { type: "setMarkers"; markers: DesignPreviewMarker[] }
  /**
   * The selected element, outlined (null clears the whole selection, every element a multi-select
   * collected). A pick that ends the mode leaves the selection to the host; a Shift-click collects
   * into it, so a host keeps its hands off while it waits for the user's last pick.
   */
  | { type: "setSelection"; selector: string | null }
  | { type: "setPreviewStyles"; css: string | null }
  | { type: "setPreviewAttributes"; attributes: Record<string, string | null> | null }
  | { type: "scrollTo"; x: number; y: number }
  | ({ type: "deckGo" } & DesignPreviewDeckCommand)
  /** Move a motion page's film (seeking pauses it); other pages ignore it. */
  | ({ type: "motionGo" } & DesignPreviewMotionCommand)
  /**
   * Type into the page: the leaf element `selector` names is armed and shows `text` (the draft); it becomes
   * editable in place when the user double-clicks it or presses Enter on it. `runs` instead names the draft of each
   * own text node of a line with inline markup (its child elements are not editable meanwhile); null ends it and
   * keeps what was typed shown (a host that drops the draft sends the old text first; the written page reloads).
   */
  | { type: "setTextEditing"; selector: string | null; text?: string; runs?: string[] }
  /**
   * Switch the gestures on the selected element on (the host is in Edit mode with a selection) or off (default).
   * They also need no mode to be on and no text to be typed.
   */
  | { type: "setDirectEdit"; enabled: boolean }
  /** The pointer left the page for a native control drawn over it: the page shows no hover, as after a real exit. */
  | { type: "pointerLeft" }
  /** Ask for a `paint` report, measured after two animation frames. */
  | { type: "probePaint" };

export type DesignPreviewAgentMessageType = DesignPreviewAgentMessage["type"];
export type DesignPreviewHostMessageType = DesignPreviewHostMessage["type"];

export const DESIGN_PREVIEW_AGENT_MESSAGE_TYPES: readonly DesignPreviewAgentMessageType[] = [
  "ready",
  "scroll",
  "picked",
  "pickRefused",
  "selectionRect",
  "escape",
  "deselected",
  "zoomKey",
  "historyKey",
  "pageKey",
  "deck",
  "motion",
  "textEdited",
  "textDone",
  "directEdit",
  "paint"
];

export const DESIGN_PREVIEW_HOST_MESSAGE_TYPES: readonly DesignPreviewHostMessageType[] = [
  "setMode",
  "setMarkers",
  "setSelection",
  "setPreviewStyles",
  "setPreviewAttributes",
  "scrollTo",
  "deckGo",
  "motionGo",
  "setTextEditing",
  "setDirectEdit",
  "pointerLeft",
  "probePaint"
];

/**
 * The longest text either side sends for an inline edit (one element's own text).
 * @provenance contract
 */
const TEXT_LIMIT = 20_000;

/**
 * Own text nodes of one line the agent reports or the host sends back.
 * @provenance cap
 */
const RUNS_LIMIT = 200;

const MODES: readonly DesignPreviewMode[] = ["none", "reference", "edit", "comment"];
const ZOOM_KEYS: readonly DesignPreviewZoomKey[] = ["in", "out", "reset", "fit"];
const HISTORY_DIRECTIONS: readonly DesignPreviewHistoryDirection[] = ["undo", "redo"];

/** A picked element is trusted for its tag only; the page agent writes the rest of the shape. */
function isPreviewElement(value: unknown): value is DesignPreviewElement {
  return typeof record(value)?.tag === "string";
}

/** The own text nodes of an inline-markup line, when `value` is a non-empty list of strings within the size limits. */
function runsOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > RUNS_LIMIT) return null;
  const runs = value.filter((run): run is string => typeof run === "string");
  return runs.length === value.length && runs.join("").length <= TEXT_LIMIT ? runs : null;
}

/**
 * An agent → host message, decoded tolerantly; null when it is not one. The
 * picked `element` keeps its raw facts here — the runtime validates it
 * (`admitDesignElementReference`).
 */
export function parseDesignPreviewAgentMessage(raw: unknown): DesignPreviewAgentMessage | null {
  const msg = messageRecord(raw);
  if (!msg) return null;
  switch (msg.type) {
    case "ready": {
      const scroll = point(msg.scroll);
      const viewport = size(msg.viewport);
      if (!scroll || !viewport) return null;
      return {
        type: "ready",
        url: typeof msg.url === "string" ? msg.url : "",
        title: typeof msg.title === "string" ? msg.title : "",
        scroll,
        viewport
      };
    }
    case "paint": {
      const { state, visible, text } = msg;
      if (typeof state !== "string" || !isCount(visible) || !isCount(text)) return null;
      return { type: "paint", state, visible, text };
    }
    case "scroll": {
      const at = point(msg);
      return at ? { type: "scroll", ...at } : null;
    }
    case "picked": {
      const purpose = msg.purpose;
      const element = msg.element;
      if (purpose !== "reference" && purpose !== "edit" && purpose !== "comment") return null;
      if (!isPreviewElement(element)) return null;
      if (typeof msg.selector !== "string" || !msg.selector) return null;
      const style = record(msg.style);
      const styleValues = record(style?.style);
      const image = pickedImageOf(msg.image);
      const elements = (Array.isArray(msg.elements) ? msg.elements : [])
        .filter(isPreviewElement)
        .slice(0, SELECTION_MAX_ELEMENTS);
      return {
        type: "picked",
        purpose,
        element,
        selector: msg.selector,
        label: typeof msg.label === "string" ? msg.label : "",
        ...(msg.collecting === true ? { collecting: true } : {}),
        ...(image ? { image } : {}),
        ...(elements.length > 0 ? { elements } : {}),
        ...(style && styleValues
          ? {
              style: {
                ...(typeof style.text === "string" ? { text: style.text } : {}),
                ...(runsOf(style.runs) ? { runs: runsOf(style.runs)! } : {}),
                style: Object.fromEntries(
                  Object.entries(styleValues).filter(
                    (entry): entry is [string, string] => typeof entry[1] === "string"
                  )
                )
              }
            }
          : {})
      };
    }
    case "pickRefused":
      return msg.purpose === "edit" && (msg.reason === "shadow" || msg.reason === "frame")
        ? { type: "pickRefused", purpose: "edit", reason: msg.reason }
        : null;
    case "selectionRect": {
      const viewport = size(msg.viewport);
      if (!viewport) return null;
      return { type: "selectionRect", rect: rect(msg.rect), viewport };
    }
    case "escape":
      return { type: "escape" };
    case "deselected":
      return { type: "deselected" };
    case "zoomKey":
      return ZOOM_KEYS.includes(msg.key as DesignPreviewZoomKey)
        ? { type: "zoomKey", key: msg.key as DesignPreviewZoomKey }
        : null;
    case "historyKey":
      return HISTORY_DIRECTIONS.includes(msg.direction as DesignPreviewHistoryDirection)
        ? { type: "historyKey", direction: msg.direction as DesignPreviewHistoryDirection }
        : null;
    case "pageKey":
      return typeof msg.key === "string" &&
        /^\p{L}$/u.test(msg.key) &&
        msg.key === msg.key.toLowerCase()
        ? { type: "pageKey", key: msg.key }
        : null;
    case "deck": {
      const index = finite(msg.index);
      const total = finite(msg.total);
      return index !== null &&
        total !== null &&
        Number.isInteger(index) &&
        Number.isInteger(total) &&
        index >= 0 &&
        index < total
        ? { type: "deck", index, total }
        : null;
    }
    case "motion": {
      const state = parseDesignPreviewMotionState(msg);
      return state ? { type: "motion", ...state } : null;
    }
    case "textEdited":
      return typeof msg.selector === "string" &&
        msg.selector &&
        typeof msg.text === "string" &&
        msg.text.length <= TEXT_LIMIT
        ? {
            type: "textEdited",
            selector: msg.selector,
            text: msg.text,
            ...(runsOf(msg.runs) ? { runs: runsOf(msg.runs)! } : {})
          }
        : null;
    case "textDone":
      return typeof msg.selector === "string" && msg.selector
        ? { type: "textDone", selector: msg.selector }
        : null;
    case "directEdit": {
      const edit = parseDirectEdit(msg.edit);
      const selection = (Array.isArray(msg.selection) ? msg.selection : []).filter(
        (entry): entry is string => typeof entry === "string" && entry !== ""
      );
      return edit
        ? {
            type: "directEdit",
            edit,
            ...(selection.length > 0
              ? { selection: selection.slice(0, SELECTION_MAX_ELEMENTS) }
              : {})
          }
        : null;
    }
    default:
      return null;
  }
}

/** A host → agent message, decoded tolerantly; null when it is not one. */
export function parseDesignPreviewHostMessage(raw: unknown): DesignPreviewHostMessage | null {
  const msg = messageRecord(raw);
  if (!msg) return null;
  switch (msg.type) {
    case "setMode":
      return MODES.includes(msg.mode as DesignPreviewMode)
        ? {
            type: "setMode",
            mode: msg.mode as DesignPreviewMode,
            ...(msg.mode === "edit" && msg.sticky === true ? { sticky: true } : {})
          }
        : null;
    case "setMarkers": {
      if (!Array.isArray(msg.markers)) return null;
      const markers: DesignPreviewMarker[] = [];
      for (const entry of msg.markers) {
        const marker = record(entry);
        const n = finite(marker?.n);
        if (!marker || n === null || typeof marker.selector !== "string" || !marker.selector) {
          continue;
        }
        markers.push({
          n,
          selector: marker.selector,
          ...(typeof marker.label === "string" ? { label: marker.label } : {})
        });
      }
      return { type: "setMarkers", markers };
    }
    case "setSelection":
      return typeof msg.selector === "string" && msg.selector
        ? { type: "setSelection", selector: msg.selector }
        : { type: "setSelection", selector: null };
    case "setPreviewStyles":
      return { type: "setPreviewStyles", css: typeof msg.css === "string" ? msg.css : null };
    case "setPreviewAttributes":
      return { type: "setPreviewAttributes", attributes: previewAttributes(msg.attributes) };
    case "scrollTo": {
      const at = point(msg);
      return at ? { type: "scrollTo", ...at } : null;
    }
    case "deckGo": {
      if (msg.command === "next" || msg.command === "prev") {
        return { type: "deckGo", command: msg.command };
      }
      const index = finite(msg.index);
      return msg.command === "goto" && index !== null && Number.isInteger(index) && index >= 0
        ? { type: "deckGo", command: "goto", index }
        : null;
    }
    case "motionGo": {
      if (msg.command === "play" || msg.command === "pause") {
        return { type: "motionGo", command: msg.command };
      }
      const time = finite(msg.time);
      return msg.command === "seek" && time !== null && time >= 0
        ? { type: "motionGo", command: "seek", time }
        : null;
    }
    case "setTextEditing": {
      if (typeof msg.selector !== "string" || !msg.selector) {
        return { type: "setTextEditing", selector: null };
      }
      const runs = runsOf(msg.runs);
      if (msg.runs !== undefined && !runs) return null;
      if (runs) return { type: "setTextEditing", selector: msg.selector, runs };
      if (msg.text === undefined || msg.text === null) {
        return { type: "setTextEditing", selector: msg.selector };
      }
      return typeof msg.text === "string" && msg.text.length <= TEXT_LIMIT
        ? { type: "setTextEditing", selector: msg.selector, text: msg.text }
        : null;
    }
    case "setDirectEdit":
      return { type: "setDirectEdit", enabled: msg.enabled === true };
    case "pointerLeft":
      return { type: "pointerLeft" };
    case "probePaint":
      return { type: "probePaint" };
    default:
      return null;
  }
}

/** The `<html>` attributes to preview (tweak attributes only; null removes one); null clears the preview. */
function previewAttributes(raw: unknown): Record<string, string | null> | null {
  const entries = record(raw);
  if (!entries) return null;
  const found: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(entries)) {
    if (!DESIGN_TWEAK_ATTRIBUTE_PATTERN.test(name)) continue;
    if (value === null || (typeof value === "string" && value.length <= 80)) found[name] = value;
  }
  return found;
}
