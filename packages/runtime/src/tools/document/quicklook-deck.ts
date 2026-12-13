/**
 * Quick Look renders a .pptx deck with stale drawables: slide n's HTML gets
 * the PDF shape attachments of slide n−2 appended (cascading — slide 5 also
 * carries slide 1's). Shape names and ids do not matter, and Quick Look also
 * legitimately shares one attachment across slides for identical drawables,
 * so the deck HTML cannot be cleaned afterwards. Instead each slide is
 * previewed from its own one-slide copy of the package and the slides are
 * joined into one print page here.
 */

import { OoxmlPackage } from "../office-edit/ooxml-package.js";
import { SLIDE_ID_RE, stripSlideNaming } from "../office-edit/pptx-slide-list.js";

const SLIDE_ID_LIST_RE = /<((?:\w+:)?)sldIdLst>([\s\S]*?)<\/\1sldIdLst>/;
const PRESENTATION_PART = "ppt/presentation.xml";

export interface SlideSplitDeck {
  slideCount: number;
  /** A copy of the deck whose presentation lists only slide `index` (0-based); other parts are stored as they are. */
  slideCopy(index: number): Buffer;
}

/** Null when the file is not an OOXML deck with a slide list. */
export async function openSlideSplitDeck(filePath: string): Promise<SlideSplitDeck | null> {
  const pkg = await OoxmlPackage.open(filePath);
  const xml = pkg.text(PRESENTATION_PART);
  const list = xml ? SLIDE_ID_LIST_RE.exec(xml) : null;
  if (!xml || !list) return null;
  const ids = list[2]!.match(SLIDE_ID_RE) ?? [];
  const withoutSections = stripSlideNaming(xml);
  return {
    slideCount: ids.length,
    slideCopy(index) {
      const one = withoutSections.replace(
        SLIDE_ID_LIST_RE,
        (_m, prefix: string) => `<${prefix}sldIdLst>${ids[index]}</${prefix}sldIdLst>`
      );
      pkg.setText(PRESENTATION_PART, one);
      // Stored, not deflated: the copy lives for one qlmanage call.
      return pkg.toBuffer({ level: 0 });
    }
  };
}

/**
 * Join one-slide previews (attachments already inlined) into one deck page.
 * The head (deck-wide CSS, slide size) comes from the first preview; each
 * preview's body styles name classes `s0…sN` of their own, so they are
 * scoped to that slide's section with a prelude-less `@scope`.
 */
export function joinSlidePreviews(previews: string[]): string {
  const head = /<head>[\s\S]*?<\/head>/.exec(previews[0] ?? "")?.[0] ?? "<head></head>";
  const sections = previews.map((preview) => {
    const body = /<body[^>]*>([\s\S]*?)<\/body>/.exec(preview)?.[1] ?? "";
    return `<section>${body.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, "$1@scope{$2}$3")}</section>`;
  });
  return `<html>${head}<body>${sections.join("")}</body></html>`;
}
