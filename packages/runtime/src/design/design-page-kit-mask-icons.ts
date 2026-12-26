import { maskUrlTokens, styleRules } from "../utils/css-rules.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { iconSized, isSvgSource } from "./design-page-kit-icon-size.js";
import { allElements, selectElements } from "../tools/artifact/design-html-select.js";
import type { HtmlElement } from "../utils/html-tree.js";
import { localTokenFileRef } from "./design-system-tokens.js";

/**
 * Icons a deck page shows through a CSS mask: an element whose `mask-image`
 * (or the `mask` shorthand, either with the `-webkit-` prefix) names a file, in
 * its `style` attribute or in a rule of a page `<style>` the picker's selector
 * grammar can place (`design-edit-selector.ts`). Each file is reported like an
 * `<img>` of it (`DeckPageFacts.pictures`): the local reference, whether it is
 * an svg, whether the element declares an icon size.
 */

export interface MaskedPicture {
  ref: string | null;
  svg: boolean;
  small: boolean;
}

/** At-rules whose rules still apply to the page's elements. */
const ENTERED_AT_RULES = /^@(?:layer|media|supports)\b/i;

/** The declarations that apply to each element: matching rules in source order. */
function ruleDeclarations(html: string, root: HtmlElement): Map<HtmlElement, string[]> {
  const declared = new Map<HtmlElement, string[]>();
  for (const sheet of allElements(root).filter((el) => el.tag === "style")) {
    const css = html.slice(sheet.contentStart, sheet.contentEnd);
    for (const rule of styleRules(css, (prelude) => ENTERED_AT_RULES.test(prelude))) {
      for (const selector of rule.selectors) {
        const compounds = parseEditSelector(selector);
        for (const el of compounds ? selectElements(root, compounds) : []) {
          declared.set(el, [...(declared.get(el) ?? []), rule.body]);
        }
      }
    }
  }
  return declared;
}

/** The files the last mask declaration of a cascade names, in order. */
const maskFiles = (cascade: string): string[] =>
  (maskUrlTokens(cascade).at(-1) ?? []).map((token) => token.file);

/** Every file the page's elements show through a mask. */
export function maskedPictures(html: string, root: HtmlElement): MaskedPicture[] {
  const declared = ruleDeclarations(html, root);
  return allElements(root).flatMap((el) => {
    const cascade = [...(declared.get(el) ?? []), el.attrs.get("style") ?? ""].join(";");
    return maskFiles(cascade).map((file) => ({
      ref: localTokenFileRef(file),
      svg: isSvgSource(file),
      small: iconSized(el, undefined, cascade)
    }));
  });
}
