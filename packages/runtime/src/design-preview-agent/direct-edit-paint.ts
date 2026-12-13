/**
 * Draws the parts of direct manipulation (`direct-edit-geometry.ts`) over the
 * page: one closed-shadow, `aria-hidden` layer that takes no pointer events,
 * so hit tests, the page's layout and its accessibility tree never see it.
 * Presses are matched against the parts' geometry, never against this DOM.
 */

import { ALIGN_BUTTONS, type Part } from "./direct-edit-geometry.js";
import { DIRECT_EDIT_COLORS } from "./overlay-colors.js";

const HOST = "__mokunDirectEditOverlay";

const { selection: BLUE, margin: MARGIN, padding: PADDING, face: FACE } = DIRECT_EDIT_COLORS;

/** Rectangles of a 16 × 16 glyph per align button: the line the items align to, then the items. */
const GLYPHS: Record<string, string> = {
  "x:start": "2,2,1.5,12 4,4,9,3 4,9,5,3",
  "x:center": "7.25,2,1.5,12 3,4,10,3 5,9,6,3",
  "x:end": "12.5,2,1.5,12 3,4,9,3 7,9,5,3",
  "y:start": "2,2,12,1.5 4,4,3,9 9,4,3,5",
  "y:center": "2,7.25,12,1.5 4,3,3,10 9,5,3,6",
  "y:end": "2,12.5,12,1.5 4,3,3,9 9,7,3,5",
  "x:distribute": "2,2,1.5,12 12.5,2,1.5,12 6.5,4,3,8",
  "y:distribute": "2,2,12,1.5 2,12.5,12,1.5 4,6.5,8,3"
};

const glyph = (axis: string, mode: string): string =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="${BLUE}">${(
    GLYPHS[`${axis}:${mode}`] ?? ""
  )
    .split(" ")
    .map((rect) => {
      const [x, y, w, h] = rect.split(",");
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".5"/>`;
    })
    .join("")}</svg>`;

function styleOf(part: Part): string {
  const box = `position:fixed;box-sizing:border-box;left:${part.x}px;top:${part.y}px;width:${part.w}px;height:${part.h}px;`;
  switch (part.shape) {
    case "square":
      return `${box}background:${FACE};border:1.5px solid ${BLUE};border-radius:2px;`;
    case "pill":
      return `${box}background:${part.id.startsWith("margin") ? MARGIN : PADDING};border-radius:3px;`;
    case "button":
      return `${box}display:flex;align-items:center;justify-content:center;background:${FACE};border:1px solid ${DIRECT_EDIT_COLORS.rim};border-radius:5px;box-shadow:0 1px 3px ${DIRECT_EDIT_COLORS.shadow};`;
    case "line":
      return `${box}background:${BLUE};border-radius:2px;`;
    case "ghost":
      return `${box}border:1.5px dashed ${BLUE};background:${DIRECT_EDIT_COLORS.ghostFill};border-radius:3px;`;
    case "badge":
      return `${box}width:auto;height:auto;padding:1px 6px;background:${DIRECT_EDIT_COLORS.tooltip};color:${FACE};border-radius:4px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;`;
  }
}

function buttonGlyph(part: Part): string {
  const entry = ALIGN_BUTTONS.find(([axis, mode]) => part.id === `align:${axis}:${mode}`);
  return entry ? glyph(entry[0], entry[1]) : "";
}

/** Replace the layer's content with `parts`; no parts removes the layer. */
export function paintDirectParts(doc: Document, parts: readonly Part[]): void {
  const win = doc.defaultView;
  if (!win) return;
  let layer = Reflect.get(win, HOST) as { host: HTMLElement; root: ShadowRoot } | undefined;
  if (parts.length === 0) {
    if (layer) layer.host.remove();
    Reflect.set(win, HOST, undefined);
    return;
  }
  if (!layer || !layer.host.isConnected) {
    const host = doc.createElement("mokun-direct-overlay");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;display:block";
    layer = { host, root: host.attachShadow({ mode: "closed" }) };
    doc.documentElement.appendChild(host);
    Reflect.set(win, HOST, layer);
  }
  const nodes = parts.map((part) => {
    const node = doc.createElement("div");
    node.style.cssText = `${styleOf(part)}pointer-events:none;`;
    if (part.shape === "badge") node.textContent = part.text ?? "";
    if (part.shape === "button") node.innerHTML = buttonGlyph(part);
    return node;
  });
  layer.root.replaceChildren(...nodes);
}
