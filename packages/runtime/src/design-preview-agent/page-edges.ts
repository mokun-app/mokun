/**
 * A shown design page stops dead at its top, left and right edges and keeps
 * the native rubber band only at the bottom. WebKit has no per-edge elasticity
 * and `overscroll-behavior` is per axis, so the vertical axis flips with the
 * scroll position: `none` in the upper half of the range (the top edge cannot
 * bounce), `auto` in the lower half (the bottom edge can). The rule sits in a
 * constructed sheet so it never shows up in the page's DOM (agent reads, the
 * element picker) and needs no `<head>` yet; the listeners are passive so
 * scrolling stays on the compositor.
 */

type VerticalElasticity = "none" | "auto";

/** A page without vertical overflow counts as at its top. */
function verticalElasticity(scroller: Element | null): VerticalElasticity {
  if (!scroller) return "none";
  const range = scroller.scrollHeight - scroller.clientHeight;
  return range > 0 && scroller.scrollTop * 2 > range ? "auto" : "none";
}

export function installPageEdges(win: Window): void {
  const doc = win.document;
  if (typeof CSSStyleSheet !== "function" || !doc.adoptedStyleSheets) return;
  const sheet = new CSSStyleSheet();
  let current: VerticalElasticity | null = null;
  const update = () => {
    const next = verticalElasticity(doc.scrollingElement);
    if (next === current) return;
    current = next;
    sheet.replaceSync(
      `html, body { overscroll-behavior-x: none !important; overscroll-behavior-y: ${next} !important; }`
    );
  };
  update();
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  win.addEventListener("scroll", update, { passive: true });
  win.addEventListener("resize", update, { passive: true });
}
