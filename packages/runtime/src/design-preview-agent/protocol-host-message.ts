/** The tolerant decoder of host → agent messages. */

import {
  DESIGN_ALIKE_MAX_ELEMENTS,
  DESIGN_TWEAK_ATTRIBUTE_PATTERN
} from "../design/design-edit-properties.js";
import type { DesignPreviewMarker } from "./protocol-shapes.js";
import {
  finite,
  messageRecord,
  point,
  record,
  runsOf,
  shareOf,
  TEXT_LIMIT,
  type Loose
} from "./protocol-values.js";
import type { DesignPreviewHostMessage, DesignPreviewMode } from "./protocol.js";

const MODES: readonly DesignPreviewMode[] = ["none", "reference", "edit", "comment"];

/** The pins to draw; an entry without a number or selector is skipped. */
function readSetMarkers(msg: Loose): DesignPreviewHostMessage | null {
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

function readSetAlsoChanged(msg: Loose): DesignPreviewHostMessage | null {
  if (!Array.isArray(msg.selectors)) return null;
  const selectors = msg.selectors.filter(
    (entry): entry is string => typeof entry === "string" && entry !== ""
  );
  return { type: "setAlsoChanged", selectors: selectors.slice(0, DESIGN_ALIKE_MAX_ELEMENTS) };
}

/** What to type into; a null selector ends the typing. */
function readSetTextEditing(msg: Loose): DesignPreviewHostMessage | null {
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
    case "setMarkers":
      return readSetMarkers(msg);
    case "setSelection":
      return typeof msg.selector === "string" && msg.selector
        ? { type: "setSelection", selector: msg.selector }
        : { type: "setSelection", selector: null };
    case "setAlsoChanged":
      return readSetAlsoChanged(msg);
    case "setPreviewStyles":
      return { type: "setPreviewStyles", css: typeof msg.css === "string" ? msg.css : null };
    case "setPreviewAttributes":
      return { type: "setPreviewAttributes", attributes: previewAttributes(msg.attributes) };
    case "scrollTo": {
      const share = shareOf(msg.share);
      if (share !== null) return { type: "scrollTo", share };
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
    case "setTextEditing":
      return readSetTextEditing(msg);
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
