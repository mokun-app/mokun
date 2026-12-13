/**
 * What the page says about a picked image, so a host shows an image's controls
 * (replace, fit, alt text) from facts instead of guessing from the tag: the
 * `<img>` itself, or the one inside a picked `<picture>`. Reads the page's own
 * attributes and the computed fit; nothing here changes the page.
 */

import {
  parsePickedElement,
  pickedElementSelector
} from "../tools/browser-pane/browser-pane-pick-reference.js";
import { ariaOf, describeElement, findElementBySelector } from "./page-functions.js";
import type { DesignPreviewImage } from "./protocol-shapes.js";

/** The `<img>` a pick stands for, or null when the picked element is no image. */
export function imageOfPick(el: Element | null): HTMLImageElement | null {
  if (!el) return null;
  if (el.localName === "img") return el as HTMLImageElement;
  if (el.localName !== "picture") return null;
  const images = Array.from(el.children).filter((child) => child.localName === "img");
  return images.length === 1 ? (images[0] as HTMLImageElement) : null;
}

/** The facts of `img`, whose own selector is `selector` (what `editDesignPage` addresses). */
export function readPickedImage(img: HTMLImageElement, selector: string): DesignPreviewImage {
  const alt = img.getAttribute("alt");
  return {
    selector,
    src: img.getAttribute("src") ?? "",
    ...(img.currentSrc ? { currentSrc: img.currentSrc } : {}),
    ...(alt !== null ? { alt } : {}),
    objectFit: getComputedStyle(img).objectFit || "fill",
    srcset: img.hasAttribute("srcset") || img.parentElement?.localName === "picture",
    inPicture: img.parentElement?.localName === "picture"
  };
}

/** `{ image }` for the element `selector` names when it is an image (with the image's own selector), else nothing. */
export function pickedImageFact(selector: string): { image?: DesignPreviewImage } {
  const picked = findElementBySelector(selector);
  const img = imageOfPick(picked);
  if (!img) return {};
  if (img === picked) return { image: readPickedImage(img, selector) };
  const own = parsePickedElement(describeElement(img), ariaOf(img));
  return own ? { image: readPickedImage(img, pickedElementSelector(own.path)) } : {};
}
