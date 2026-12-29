/**
 * Page-side functions, second half (see `page-functions.ts` for the rules):
 * comment pins, the Edit-mode preview stylesheet and the computed-style read.
 * No imports, like its sibling: the bundle script serialises each export of
 * both modules with the module helpers it uses.
 */

import type { PageOverlayColors } from "./overlay-colors.js";

/** What Edit mode shows for a picked element: its own text and its computed style. */
export interface PageElementStyle {
  /** The element's text when it holds text only (no child elements); otherwise absent. */
  text?: string;
  /** Own text nodes of a line with inline markup (see `ownTextRuns`); set by the agent, never by `readElementStyle`. */
  runs?: string[];
  style: Record<string, string>;
}

/** One numbered comment pin drawn over the page. */
export interface PageMarker {
  n: number;
  selector: string;
  label?: string;
}

/** The stylesheet of the pin layer: the numbered badge and the outline of its element. */
function markerStyle(colors: PageOverlayColors): HTMLStyleElement {
  const style = document.createElement("style");
  style.textContent =
    ".m{position:fixed;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:" +
    colors.pin +
    ";color:" +
    colors.pinInk +
    ";font:600 11px/20px -apple-system,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px " +
    colors.pinInk +
    ",0 2px 6px " +
    colors.pinShadow +
    ";}" +
    ".o{position:fixed;border:2px solid " +
    colors.pinOutline +
    ";border-radius:4px;box-sizing:border-box;}";
  return style;
}

interface MarkerItem {
  marker: PageMarker;
  outline: HTMLElement;
  badge: HTMLElement;
}

/**
 * The first element a pin's selector names. A pin picked inside an open shadow
 * root or a same-origin frame stores a selector relative to that tree, so the
 * walk mirrors `findElementBySelector`, leaving out the pin layer itself.
 */
function findPinned(
  tree: Document | ShadowRoot,
  selector: string,
  depth: number,
  layerHost: Element
): Element | null {
  let hit: Element | null = null;
  try {
    hit = tree.querySelector(selector);
  } catch {
    return null;
  }
  if (hit || depth > 8) return hit;
  const all = tree.querySelectorAll("*");
  for (let index = 0; index < all.length; index++) {
    const el = all[index]!;
    if (el === layerHost) continue;
    let inner: Element | null = null;
    if (el.shadowRoot) inner = findPinned(el.shadowRoot, selector, depth + 1, layerHost);
    if (!inner && (el.localName === "iframe" || el.localName === "frame")) {
      let doc: Document | null = null;
      try {
        doc = (el as HTMLIFrameElement).contentDocument;
      } catch {
        doc = null;
      }
      if (doc) inner = findPinned(doc, selector, depth + 1, layerHost);
    }
    if (inner) return inner;
  }
  return null;
}

interface VisibleBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The part of an element's box its ancestors leave in sight, or null: an app's other screen waits beside the
 * phone, a list row scrolled away lies outside its list. An ancestor the element is not laid out in cuts nothing.
 */
function visibleBox(el: Element): VisibleBox | null {
  const full = el.getBoundingClientRect();
  const box = { left: full.left, top: full.top, right: full.right, bottom: full.bottom };
  if (full.width + full.height === 0) return null;
  const own = getComputedStyle(el);
  if (own.visibility === "hidden") return null;
  let position = own.position;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    const style = getComputedStyle(up);
    const moved = style.transform !== "none";
    if (position === "fixed" && !moved) continue;
    if (position === "absolute" && !moved && style.position === "static") continue;
    position = style.position;
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const edge = up.getBoundingClientRect();
    box.left = Math.max(box.left, edge.left);
    box.top = Math.max(box.top, edge.top);
    box.right = Math.min(box.right, edge.right);
    box.bottom = Math.min(box.bottom, edge.bottom);
    if (box.right <= box.left || box.bottom <= box.top) return null;
  }
  return box;
}

/** Put each pin and outline on what is in sight of its element; a pin whose element is out of sight is hidden. */
function placeMarkers(
  items: readonly MarkerItem[],
  find: (selector: string) => Element | null
): void {
  for (const { marker, outline, badge } of items) {
    const el = find(marker.selector);
    const box = el ? visibleBox(el) : null;
    outline.style.display = badge.style.display = box ? "" : "none";
    if (!box) continue;
    Object.assign(outline.style, {
      left: box.left + "px",
      top: box.top + "px",
      width: box.right - box.left + "px",
      height: box.bottom - box.top + "px"
    });
    Object.assign(badge.style, {
      left: Math.max(0, box.right - 10) + "px",
      top: Math.max(0, box.top - 10) + "px"
    });
  }
}

/**
 * Run `place` after scrolling, resizing, DOM changes and the end of a movement, at most once a frame;
 * `changed` runs on a DOM change before it. Returns the undo.
 */
function followPage(place: () => void, changed: () => void): () => void {
  let frame = 0;
  const schedule = (): void => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    }
  };
  addEventListener("scroll", schedule, true);
  addEventListener("resize", schedule);
  addEventListener("transitionend", schedule, true);
  addEventListener("animationend", schedule, true);
  const observer = new MutationObserver(() => {
    changed();
    schedule();
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true
  });
  return () => {
    observer.disconnect();
    removeEventListener("scroll", schedule, true);
    removeEventListener("resize", schedule);
    removeEventListener("transitionend", schedule, true);
    removeEventListener("animationend", schedule, true);
    if (frame) cancelAnimationFrame(frame);
  };
}

/**
 * (Re)draw the numbered comment pins and keep each on its element through
 * scrolling, resizing and DOM changes. Idempotent — a repaint replaces the
 * previous layer; no markers removes it. The layer is an `aria-hidden` shadow
 * root that takes no pointer events.
 */
export function paintCommentMarkers(markers: PageMarker[], colors: PageOverlayColors): number {
  type LayerState = { sig: string; stop: () => void };
  const KEY = "__mokunPaneMarkers";
  const sig = JSON.stringify(markers);
  const previous = Reflect.get(window, KEY) as LayerState | undefined;
  if (previous && previous.sig === sig && document.getElementById("mokun-pane-markers")) {
    return markers.length;
  }
  if (previous) previous.stop();
  const old = document.getElementById("mokun-pane-markers");
  if (old) old.remove();
  if (!markers.length || !document.documentElement) {
    Reflect.set(window, KEY, undefined);
    return 0;
  }
  const host = document.createElement("div");
  host.id = "mokun-pane-markers";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict;";
  const root = host.attachShadow({ mode: "open" });
  root.appendChild(markerStyle(colors));
  const items = markers.map((marker) => {
    const outline = document.createElement("div");
    outline.className = "o";
    const badge = document.createElement("div");
    badge.className = "m";
    badge.textContent = String(marker.n);
    badge.title = marker.label || "";
    root.append(outline, badge);
    return { marker, outline, badge };
  });
  document.documentElement.appendChild(host);
  // A found element (or the miss) is kept until the document mutates, so
  // scrolling never rescans the page.
  const found = new Map<string, Element | null>();
  const find = (selector: string): Element | null => {
    if (found.has(selector)) return found.get(selector) ?? null;
    const hit = findPinned(document, selector, 0, host);
    found.set(selector, hit);
    return hit;
  };
  const place = (): void => placeMarkers(items, find);
  const stop = followPage(place, () => found.clear());
  place();
  const layer: LayerState = { sig, stop };
  Reflect.set(window, KEY, layer);
  return items.length;
}

/**
 * Show unsaved design edits (Edit mode / Tweaks): the CSS replaces one preview
 * `<style>` in the shown document only — the saved file carries the real
 * block. Null removes the preview.
 */
export function applyPreviewStyles(css: string | null): boolean {
  const ID = "mokun-design-edits-preview";
  let el = document.getElementById(ID);
  if (css == null) {
    if (el) el.remove();
    return true;
  }
  if (!el) {
    el = document.createElement("style");
    el.id = ID;
    (document.head || document.documentElement).appendChild(el);
  }
  el.textContent = css;
  return true;
}

/**
 * Show unsaved attribute tweaks on `<html>`: `attributes` is the whole set
 * being previewed (a name → value, null = removed). An attribute that left
 * the set gets its saved value back; null restores them all. Only the shown
 * document changes.
 */
export function applyPreviewAttributes(attributes: Record<string, string | null> | null): boolean {
  const KEY = "__mokunPreviewAttributes";
  const root = document.documentElement;
  if (!root) return false;
  // Name → the value the page had before the preview (null = it had none).
  const saved = (Reflect.get(window, KEY) as Record<string, string | null> | undefined) ?? {};
  const next = attributes || {};
  for (const name of Object.keys(saved)) {
    if (name in next) continue;
    const original = saved[name];
    if (original === null || original === undefined) root.removeAttribute(name);
    else root.setAttribute(name, original);
    delete saved[name];
  }
  for (const name of Object.keys(next)) {
    if (!/^data-[a-z0-9-]+$/.test(name)) continue;
    if (!(name in saved)) saved[name] = root.getAttribute(name);
    const value = next[name];
    if (value === null || value === undefined) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  Reflect.set(window, KEY, saved);
  return true;
}

/** Text (leaf elements only) and computed style of the element a selector names. */
export function readElementStyle(
  selector: string,
  properties: readonly string[]
): PageElementStyle | null {
  let el: Element | null = null;
  try {
    el = document.querySelector(selector);
  } catch {
    return null;
  }
  if (!el) return null;
  const computed = getComputedStyle(el);
  const style: Record<string, string> = {};
  for (const name of properties) style[name] = computed.getPropertyValue(name).trim();
  const own = (el.textContent || "").trim();
  return el.children.length === 0 && own.length > 0 ? { text: own, style } : { style };
}
