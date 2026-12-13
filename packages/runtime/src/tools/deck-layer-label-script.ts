/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): what a
 * picture layer says to someone who cannot see it. The name follows the
 * accessible-name rules of the markup alone (`aria-hidden`, a presentational
 * role, `aria-labelledby`, `aria-label`, an `<img alt>`, an `<svg><title>`)
 * and falls back to the text the unit shows that the text read could not place
 * natively (a rotated badge, a page counter). A picture is decorative only on
 * evidence: the markup says so, or the unit paints nothing but CSS (no image,
 * svg, canvas or other graphic content inside). A graphic with no name and no
 * such declaration is neither described nor decorative, so PowerPoint flags it
 * as missing alt text. Plain JS on purpose, evaluated in the page; needs `cs`
 * from `deck-page-script-common.ts`.
 */
export const DECK_LAYER_LABEL_SOURCE = String.raw`
  const LABEL_SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "DEFS"]);
  const ICON_GLYPHS = /[-]/g;
  const squash = (text) => text.replace(ICON_GLYPHS, "").replace(/\s+/g, " ").trim();

  const referencedText = (el) =>
    el.getAttribute("aria-labelledby").split(/\s+/)
      .map((id) => { const ref = document.getElementById(id); return ref ? ref.textContent : ""; })
      .join(" ");

  /** The accessible name of el: its own label, else what its content says; "" for the decorative and the silent. */
  const nameOf = (el) => {
    if (el.getAttribute("aria-hidden") === "true") return "";
    const role = el.getAttribute("role");
    if (role === "presentation" || role === "none") return "";
    if (el.hasAttribute("aria-labelledby")) {
      const named = squash(referencedText(el));
      if (named) return named;
    }
    const label = squash(el.getAttribute("aria-label") || "");
    if (label) return label;
    if (el.tagName === "IMG") {
      return squash(el.hasAttribute("alt") ? el.getAttribute("alt") : el.getAttribute("title") || "");
    }
    if (el.tagName.toLowerCase() === "svg") {
      const title = [...el.children].find((child) => child.tagName.toLowerCase() === "title");
      if (title) return squash(title.textContent);
    }
    const pieces = [];
    for (const node of el.childNodes) {
      if (node.nodeType === 3) pieces.push(node.nodeValue);
      else if (node.nodeType === 1 && !LABEL_SKIP.has(node.tagName.toUpperCase()) &&
        cs(node).display !== "none" && cs(node).visibility === "visible") pieces.push(nameOf(node));
    }
    return squash(pieces.join(" "));
  };

  const GRAPHICS = "img, picture, svg, canvas, video, iframe, object, embed";
  const presentational = (el) => ["presentation", "none"].includes(el.getAttribute("role"));
  /** Graphic content that the markup itself declares decorative. */
  const declaredDecorative = (el) =>
    Boolean(el.closest('[aria-hidden="true"]')) || presentational(el) ||
    (el.tagName === "IMG" && el.getAttribute("alt") === "");

  /** What an atomic unit's picture says: its description, and whether the evidence makes it decorative. */
  const labelOf = (el) => {
    if (el.closest('[aria-hidden="true"]') || presentational(el)) return { alt: "", decorative: true };
    const alt = nameOf(el);
    if (alt) return { alt, decorative: false };
    const graphics = [...(el.matches(GRAPHICS) ? [el] : []), ...el.querySelectorAll(GRAPHICS)];
    return { alt: "", decorative: graphics.every(declaredDecorative) };
  };
`;
