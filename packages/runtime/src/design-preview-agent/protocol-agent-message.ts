/** The tolerant decoder of agent → host messages: a page can forge any of them. */

import { isCount } from "./protocol-paint.js";
import { parseDirectEdit } from "../design/design-direct-edit.js";
import { SELECTION_MAX_ELEMENTS } from "../design/design-edit-properties.js";
import { parseDesignPreviewMotionState } from "./protocol-pages.js";
import {
  pickedImageOf,
  type DesignPreviewElement,
  type DesignPreviewElementStyle
} from "./protocol-shapes.js";
import {
  shareOf,
  finite,
  messageRecord,
  point,
  record,
  rect,
  runsOf,
  size,
  TEXT_LIMIT,
  type Loose
} from "./protocol-values.js";
import type {
  DesignPreviewAgentMessage,
  DesignPreviewHistoryDirection,
  DesignPreviewZoomKey
} from "./protocol.js";

const ZOOM_KEYS: readonly DesignPreviewZoomKey[] = ["in", "out", "reset", "fit"];
const HISTORY_DIRECTIONS: readonly DesignPreviewHistoryDirection[] = ["undo", "redo"];

/** A picked element is trusted for its tag only; the page agent writes the rest of the shape. */
function isPreviewElement(value: unknown): value is DesignPreviewElement {
  return typeof record(value)?.tag === "string";
}

/** The page's announcement after it loaded. */
function readReady(msg: Loose): DesignPreviewAgentMessage | null {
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

/** The edit-mode style of a picked element; null when the message carries none. */
function pickedStyleOf(value: unknown): DesignPreviewElementStyle | null {
  const style = record(value);
  const styleValues = record(style?.style);
  return style && styleValues
    ? {
        ...(typeof style.text === "string" ? { text: style.text } : {}),
        ...(runsOf(style.runs) ? { runs: runsOf(style.runs)! } : {}),
        style: Object.fromEntries(
          Object.entries(styleValues).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string"
          )
        )
      }
    : null;
}

/** A pick: the purpose, the primary element's selector and what an edit needs of it. */
function readPicked(msg: Loose): DesignPreviewAgentMessage | null {
  const purpose = msg.purpose;
  const element = msg.element;
  if (purpose !== "reference" && purpose !== "edit" && purpose !== "comment") return null;
  if (!isPreviewElement(element)) return null;
  if (typeof msg.selector !== "string" || !msg.selector) return null;
  const style = pickedStyleOf(msg.style);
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
    ...(style ? { style } : {})
  };
}

/** A deck's shown slide: whole numbers with the index inside the deck. */
function readDeck(msg: Loose): DesignPreviewAgentMessage | null {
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

/** The typed text, within the size limit. */
function readTextEdited(msg: Loose): DesignPreviewAgentMessage | null {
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
}

/** A finished gesture: the edit and, after a reorder, the selection. */
function readDirectEdit(msg: Loose): DesignPreviewAgentMessage | null {
  const edit = parseDirectEdit(msg.edit);
  const selection = (Array.isArray(msg.selection) ? msg.selection : []).filter(
    (entry): entry is string => typeof entry === "string" && entry !== ""
  );
  return edit
    ? {
        type: "directEdit",
        edit,
        ...(selection.length > 0 ? { selection: selection.slice(0, SELECTION_MAX_ELEMENTS) } : {})
      }
    : null;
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
    case "ready":
      return readReady(msg);
    case "paint": {
      const { state, visible, text } = msg;
      if (typeof state !== "string" || !isCount(visible) || !isCount(text)) return null;
      return { type: "paint", state, visible, text };
    }
    case "scroll": {
      const at = point(msg);
      const share = shareOf(msg.share);
      return at ? { type: "scroll", ...at, ...(share === null ? {} : { share }) } : null;
    }
    case "picked":
      return readPicked(msg);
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
    case "deck":
      return readDeck(msg);
    case "motion": {
      const state = parseDesignPreviewMotionState(msg);
      return state ? { type: "motion", ...state } : null;
    }
    case "textEdited":
      return readTextEdited(msg);
    case "textTyping":
    case "textDone":
      return typeof msg.selector === "string" && msg.selector
        ? { type: msg.type, selector: msg.selector }
        : null;
    case "directEdit":
      return readDirectEdit(msg);
    default:
      return null;
  }
}
