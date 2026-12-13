/**
 * What a point on the page names for the user in sticky edit mode: the element
 * a hover outlines and a click picks. The page's backdrop (the root, the body,
 * a deck's stage or slide, or a box that only repeats one of them) names
 * nothing, so pointing at empty space outlines nothing and a click there
 * deselects. A box the user cannot see (no own text, no paint) hands the point
 * to the nearest ancestor they can: a card's empty corner names the card.
 */

/** @provenance design sub-pixel rounding between nested boxes of one size. */
const SAME_BOX_PX = 1;

/** Elements that show something by themselves, painted or not. */
const SEEN_TAGS = new Set([
  "img",
  "svg",
  "video",
  "audio",
  "canvas",
  "picture",
  "iframe",
  "object",
  "embed",
  "input",
  "textarea",
  "select",
  "button",
  "hr",
  "progress",
  "meter"
]);

/** The element a point at `hit` names, or null for the page's backdrop. */
export function pointedElement(hit: Element): Element | null {
  const chain: Element[] = [];
  for (let el: Element | null = hit; el; el = el.parentElement) chain.push(el);
  const doc = hit.ownerDocument;
  const backdrop = chain.map(() => false);
  for (let i = chain.length - 1; i >= 0; i--) {
    const el = chain[i]!;
    const parent = chain[i + 1];
    backdrop[i] =
      isOwnBackdrop(el, doc) || (parent !== undefined && backdrop[i + 1]! && sameBox(el, parent));
  }
  for (let i = 0; i < chain.length; i++) {
    if (backdrop[i]) return null;
    if (isSeen(chain[i]!)) return chain[i]!;
  }
  // A chain that ends without a backdrop (inside a shadow root) keeps what was hit.
  return hit;
}

function isOwnBackdrop(el: Element, doc: Document): boolean {
  return (
    el === doc.documentElement ||
    el === doc.body ||
    el.hasAttribute("data-deck") ||
    el.hasAttribute("data-slide")
  );
}

function sameBox(a: Element, b: Element): boolean {
  const x = a.getBoundingClientRect();
  const y = b.getBoundingClientRect();
  return (
    Math.abs(x.left - y.left) <= SAME_BOX_PX &&
    Math.abs(x.top - y.top) <= SAME_BOX_PX &&
    Math.abs(x.right - y.right) <= SAME_BOX_PX &&
    Math.abs(x.bottom - y.bottom) <= SAME_BOX_PX
  );
}

function isSeen(el: Element): boolean {
  if (SEEN_TAGS.has(el.localName)) return true;
  for (const node of el.childNodes) {
    if (node.nodeType === 3 && /\S/.test(node.textContent ?? "")) return true;
  }
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !style || paints(style);
}

function paints(style: CSSStyleDeclaration): boolean {
  if (style.backgroundImage !== "none" || style.boxShadow !== "none") return true;
  if (isVisibleColor(style.backgroundColor)) return true;
  return (["Top", "Right", "Bottom", "Left"] as const).some(
    (side) =>
      parseFloat(style[`border${side}Width`]) > 0 &&
      style[`border${side}Style`] !== "none" &&
      isVisibleColor(style[`border${side}Color`])
  );
}

/** A computed color that shows: not `transparent` and not of alpha 0. */
function isVisibleColor(color: string): boolean {
  if (color === "transparent" || color === "") return false;
  const parts =
    /\(([^)]*)\)/
      .exec(color)?.[1]
      ?.split(/[\s,/]+/)
      .filter(Boolean) ?? [];
  return parts.length < 4 || parseFloat(parts[3]!) !== 0;
}
