/**
 * The page-side functions of element picking, comment pins and the Edit-mode
 * preview — one source for both places that run them:
 *
 * - the design preview agent (`agent.ts`), bundled into the native Design
 *   preview (Mac WKWebView, Tauri iframe), calls them directly;
 * - the browser pane (headless Chromium over CDP) evaluates the same functions
 *   by source: `scripts/build-whiteboard-editor.mjs` serialises each export
 *   into `tools/design-preview-agent-bundle.generated.ts`.
 *
 * (`page-overlays.ts` holds the second half: pins, preview styles, style reads.)
 * So this module has NO imports: an exported function reaches only its own body
 * and the helpers of this module, which the bundle script inlines into its
 * source. A catch never stays empty (`error-observability.inventory.test.ts`).
 */

import type { PageOverlayColors } from "./overlay-colors.js";

/** The deepest element at a viewport point and its box in top-level viewport CSS px. */
export interface PageHit {
  el: Element;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Facts of one element, validated later by `parsePickedElement` (untrusted page data). */
export interface PageElementFacts {
  tag: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
  text: string;
  textTruncated: boolean;
  html: string;
  htmlTruncated: boolean;
  rect: { x: number; y: number; width: number; height: number };
  viewport: { width: number; height: number };
  shadow: boolean;
  frameUrl?: string;
  /** Computed values of the requested properties that differ from a default. */
  computedStyles?: Record<string, string>;
  path: Array<{ tag: string; id?: string; idUnique?: boolean; nthOfType: number; ofType: number }>;
}

/**
 * Deepest element at a viewport point — through open shadow roots and
 * same-origin iframes — with its box in top-level viewport px.
 */
export function hitTestPoint(x: number, y: number): PageHit | null {
  let el: Element | null = document.elementFromPoint(x, y);
  let offsetX = 0;
  let offsetY = 0;
  while (el) {
    const shadow: ShadowRoot | null = el.shadowRoot;
    if (shadow) {
      const inner = shadow.elementFromPoint(x, y);
      if (inner && inner !== el) {
        el = inner;
        continue;
      }
    }
    if (el.localName === "iframe" || el.localName === "frame") {
      let doc: Document | null = null;
      try {
        doc = (el as HTMLIFrameElement).contentDocument;
      } catch {
        doc = null;
      }
      if (doc) {
        const frameBox = el.getBoundingClientRect();
        const dx = frameBox.left + el.clientLeft;
        const dy = frameBox.top + el.clientTop;
        const nested = doc.elementFromPoint(x - dx, y - dy);
        if (nested) {
          x -= dx;
          y -= dy;
          offsetX += dx;
          offsetY += dy;
          el = nested;
          continue;
        }
      }
    }
    break;
  }
  if (!el) return null;
  const box = el.getBoundingClientRect();
  return {
    el,
    left: box.left + offsetX,
    top: box.top + offsetY,
    width: box.width,
    height: box.height
  };
}

/**
 * Draw (or move) one outline over the page: a closed-shadow, `aria-hidden`
 * element that takes no pointer events, so hit tests, the page's layout and
 * its accessibility tree never see it. `slot` names the outline (hover and
 * selection are two); `fill` tints its inside (hover). Null hides it.
 */
export function drawElementOutline(
  slot: string,
  hit: { left: number; top: number; width: number; height: number } | null,
  fill: boolean,
  colors: PageOverlayColors
): boolean {
  type OutlineState = { host: HTMLElement; box: HTMLElement };
  let state = Reflect.get(window, slot) as OutlineState | undefined;
  if (!state || !state.host.isConnected) {
    const host = document.createElement("mokun-pick-overlay");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;" +
      "border:0;z-index:2147483647;pointer-events:none;display:block";
    const root = host.attachShadow({ mode: "closed" });
    const box = document.createElement("div");
    box.style.cssText =
      "position:fixed;box-sizing:border-box;pointer-events:none;" +
      "border:2px solid " +
      colors.selection +
      ";border-radius:2px;" +
      (fill ? "background:" + colors.hoverFill : "background:transparent");
    root.appendChild(box);
    document.documentElement.appendChild(host);
    state = { host, box };
    Object.defineProperty(window, slot, { value: state, configurable: true, writable: true });
  }
  const show = !!hit && hit.width > 0 && hit.height > 0;
  state.box.style.display = show ? "block" : "none";
  if (!hit || !show) return false;
  state.box.style.left = hit.left + "px";
  state.box.style.top = hit.top + "px";
  state.box.style.width = hit.width + "px";
  state.box.style.height = hit.height + "px";
  return true;
}

/** Remove an outline `drawElementOutline` drew (a navigated page took it along already). */
export function clearElementOutline(slot: string): boolean {
  const state = Reflect.get(window, slot) as { host: HTMLElement } | undefined;
  if (state) {
    state.host.remove();
    Reflect.set(window, slot, undefined);
  }
  return true;
}

/**
 * The steps from an element up to the body, or to the first ancestor whose id
 * is unique in its tree.
 */
function ancestorPath(
  el: Element,
  win: Window,
  root: Document | ShadowRoot
): PageElementFacts["path"] {
  const MAX_STEPS = 40;
  const path: PageElementFacts["path"] = [];
  let node: Element | null = el;
  while (node && node.nodeType === 1 && path.length < MAX_STEPS) {
    const tag = node.localName;
    const step: PageElementFacts["path"][number] = { tag, nthOfType: 1, ofType: 1 };
    if (node.id) {
      step.id = node.id;
      try {
        step.idUnique =
          root.querySelectorAll("#" + (win as Window & typeof globalThis).CSS.escape(node.id))
            .length === 1;
      } catch {
        step.idUnique = false;
      }
    }
    const parent: Element | null = node.parentElement;
    if (parent) {
      let same = 0;
      for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === tag) {
          same++;
          if (child === node) step.nthOfType = same;
        }
      }
      step.ofType = same;
    }
    path.push(step);
    if (step.idUnique || tag === "body") break;
    node = parent;
  }
  return path;
}

/** The computed values of `properties` that are not empty or an unset initial value. */
function setStyles(
  computed: CSSStyleDeclaration,
  properties: readonly string[]
): Record<string, string> {
  const styles: Record<string, string> = {};
  for (const name of properties) {
    const value = computed.getPropertyValue(name).trim();
    const unset =
      value === "" ||
      value === "none" ||
      value === "normal" ||
      value === "auto" ||
      value === "0px" ||
      value === "rgba(0, 0, 0, 0)" ||
      value.startsWith("0px none");
    if (!unset) styles[name] = value;
  }
  return styles;
}

/** Whether the window is a frame inside another; one that may not look at its parent is. */
function isInFrame(win: Window): boolean {
  let inFrame = false;
  try {
    inFrame = win.top !== win;
  } catch {
    inFrame = true;
  }
  return inFrame;
}

/**
 * Plain facts of an element (validated in the runtime — page data is untrusted).
 * `styleProperties` adds the element's computed values of those properties,
 * leaving out an empty one and the initial value of a property that is not
 * set (`none`, `normal`, `auto`, `0px`, a transparent color).
 */
export function describeElement(
  target: Node | null,
  styleProperties?: readonly string[]
): PageElementFacts | null {
  const el: Element | null =
    target && target.nodeType === 1 ? (target as Element) : target ? target.parentElement : null;
  if (!el) return null;
  const MAX_HTML = 2000;
  const MAX_TEXT = 600;
  const MAX_ATTR = 200;
  const KEEP = [
    "type",
    "name",
    "href",
    "src",
    "alt",
    "placeholder",
    "title",
    "aria-label",
    "role",
    "for",
    "action",
    "data-testid",
    "data-test",
    "data-test-id"
  ];
  const clip = (value: unknown, max: number): string => {
    const text =
      typeof value === "string"
        ? value
        : typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : "";
    return text.length > max ? text.slice(0, max) : text;
  };
  const attributes: Record<string, string> = {};
  for (const key of KEEP) {
    const value = el.getAttribute(key);
    if (value != null && value !== "") attributes[key] = clip(value, MAX_ATTR);
  }
  const inner = (el as HTMLElement).innerText;
  const raw = typeof inner === "string" ? inner : el.textContent || "";
  const text = raw.replace(/\s+/g, " ").trim();
  const html = el.outerHTML || "";
  const win: Window = (el.ownerDocument && el.ownerDocument.defaultView) || window;
  const root: Document | ShadowRoot = (el.getRootNode ? el.getRootNode() : el.ownerDocument) as
    Document | ShadowRoot;
  const path = ancestorPath(el, win, root);
  const rect = el.getBoundingClientRect();
  const facts: PageElementFacts = {
    tag: el.localName,
    classes: Array.prototype.slice.call(el.classList || [], 0, 12) as string[],
    attributes,
    text: clip(text, MAX_TEXT),
    textTruncated: text.length > MAX_TEXT,
    html: clip(html, MAX_HTML),
    htmlTruncated: html.length > MAX_HTML,
    rect: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    },
    viewport: { width: win.innerWidth, height: win.innerHeight },
    shadow: root !== el.ownerDocument,
    path
  };
  if (el.id) facts.id = el.id;
  if (isInFrame(win)) facts.frameUrl = win.location.href;
  if (styleProperties && styleProperties.length > 0) {
    const styles = setStyles(win.getComputedStyle(el), styleProperties);
    if (Object.keys(styles).length > 0) facts.computedStyles = styles;
  }
  return facts;
}

/**
 * Role and accessible name from the element's ARIA attributes (the native
 * preview has no accessibility tree to ask): explicit `role`, then
 * `aria-labelledby` text, `aria-label`, an image's `alt`, `title`.
 */
export function ariaOf(target: Element): { role?: string; name?: string } {
  const out: { role?: string; name?: string } = {};
  const role = (target.getAttribute("role") || "").trim().split(/\s+/)[0] || "";
  if (role && role !== "generic" && role !== "none" && role !== "presentation") out.role = role;
  let name = "";
  const labelledBy = (target.getAttribute("aria-labelledby") || "").trim();
  if (labelledBy) {
    const doc = target.ownerDocument;
    name = labelledBy
      .split(/\s+/)
      .map((id) => {
        const label = doc.getElementById(id);
        return label ? label.textContent || "" : "";
      })
      .join(" ");
  }
  if (!name.trim()) name = target.getAttribute("aria-label") || "";
  if (!name.trim() && target.localName === "img") name = target.getAttribute("alt") || "";
  if (!name.trim()) name = target.getAttribute("title") || "";
  const collapsed = name.replace(/\s+/g, " ").trim();
  if (collapsed) out.name = collapsed;
  return out;
}

/**
 * The first element a selector names: the document first, then open shadow
 * roots and same-origin iframes (a pick inside them stores a selector relative
 * to that tree). An invalid selector is no match.
 */
export function findElementBySelector(selector: string): Element | null {
  const find = (root: Document | ShadowRoot, depth: number): Element | null => {
    let hit: Element | null = null;
    try {
      hit = root.querySelector(selector);
    } catch {
      return null;
    }
    if (hit || depth > 8) return hit;
    const all = root.querySelectorAll("*");
    for (let index = 0; index < all.length; index++) {
      const el = all[index]!;
      let inner: Element | null = null;
      if (el.shadowRoot) inner = find(el.shadowRoot, depth + 1);
      if (!inner && (el.localName === "iframe" || el.localName === "frame")) {
        let doc: Document | null = null;
        try {
          doc = (el as HTMLIFrameElement).contentDocument;
        } catch {
          doc = null;
        }
        if (doc) inner = find(doc, depth + 1);
      }
      if (inner) return inner;
    }
    return null;
  };
  return find(document, 0);
}
