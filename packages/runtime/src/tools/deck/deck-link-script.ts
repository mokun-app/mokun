/**
 * Page-script source (spliced into `deck-slide-text-script.ts` and
 * `deck-slide-layer-script.ts`): the hyperlink a deck element sits in. The page
 * only reports what the browser resolved; which targets PowerPoint may link to
 * is decided on the export side (`artifact-export-pptx-links.ts`). Plain JS on
 * purpose, evaluated in the page; needs the `slides` array of the including script.
 */

/** A link as the page reports it: one of `url` (absolute) or `slide` (one-based slide of the deck). */
export interface DeckLink {
  url?: string;
  slide?: number;
  /** The anchor's `title`, shown as the link's tooltip. */
  title?: string;
}

export const DECK_LINK_SOURCE = String.raw`
  const linkCache = new Map();
  /** Index of the slide holding the element a fragment names, or -1. */
  const slideOfFragment = (hash) => {
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch (error) { /* keep the raw spelling */ }
    const target = id ? document.getElementById(id) || document.getElementsByName(id)[0] : null;
    return target ? slides.findIndex((slide) => slide === target || slide.contains(target)) : -1;
  };

  /** The link el sits in (its nearest anchor with an href), or undefined when it has none a deck can keep. */
  const linkOf = (el) => {
    const anchor = el.closest("a[href]");
    if (!anchor) return undefined;
    if (linkCache.has(anchor)) return linkCache.get(anchor);
    let link;
    try {
      const url = new URL(anchor.getAttribute("href"), document.baseURI);
      const here = new URL(location.href);
      if (url.href.split("#")[0] === here.href.split("#")[0]) {
        const at = url.hash.length > 1 ? slideOfFragment(url.hash) : -1;
        if (at >= 0) link = { slide: at + 1 };
      } else if (!(/^https?:$/.test(here.protocol) && url.origin === here.origin)) {
        link = { url: url.href };
      }
      const title = (anchor.getAttribute("title") || "").trim();
      if (link && title) link.title = title;
    } catch (error) {
      link = undefined;
    }
    linkCache.set(anchor, link);
    return link;
  };
`;
