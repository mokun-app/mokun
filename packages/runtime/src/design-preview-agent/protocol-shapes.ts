/** What a pick reports about an element: the facts, the edit-mode style and the pin markers. */

import { record, type DesignPreviewRect, type DesignPreviewSize } from "./protocol-values.js";

/**
 * The element facts of a pick — the shape `parsePickedElement`
 * (`tools/browser-pane/browser-pane-pick-reference.ts`) validates, with
 * `role` / `name` read from ARIA attributes.
 */
export interface DesignPreviewElement {
  tag: string;
  role?: string;
  name?: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
  text: string;
  textTruncated: boolean;
  html: string;
  htmlTruncated: boolean;
  /** CSS px in the element's frame viewport. */
  rect: DesignPreviewRect;
  viewport: DesignPreviewSize;
  shadow: boolean;
  frameUrl?: string;
  /** `PICKED_STYLE_PROPERTIES` as the page computes them, left out where they hold the property's initial value. */
  computedStyles?: Record<string, string>;
  path: Array<{ tag: string; id?: string; idUnique?: boolean; nthOfType: number; ofType: number }>;
}

/**
 * Edit mode's view of the picked element: own text (leaf only), the own text nodes of a line with inline markup
 * (`runs`, in document order; then `text` is absent) and computed style.
 */
export interface DesignPreviewElementStyle {
  text?: string;
  runs?: string[];
  style: Record<string, string>;
}

export interface DesignPreviewMarker {
  /** The number the clients list the pin under (open pins in stored order, index + 1). */
  n: number;
  selector: string;
  label?: string;
}

/**
 * A picked image (the `<img>` itself, or the one of a picked `<picture>`): the
 * page's own attributes and computed fit. `alt` is absent when the attribute is,
 * and an empty string when the image is marked decorative. `srcset` says the
 * page picks the file by a source set (an `srcset` attribute or `<picture>`
 * sources); a replacement drops it.
 */
export interface DesignPreviewImage {
  /** The image's own selector — the one `editDesignPage` `kind: "image"` / `"attribute"` takes. */
  selector: string;
  /** The `src` attribute as the source writes it (empty when it has none). */
  src: string;
  /** The URL the page loaded, absolute. */
  currentSrc?: string;
  alt?: string;
  /** Computed `object-fit` (`fill` when none is set). */
  objectFit: string;
  srcset: boolean;
  inPicture: boolean;
}

/** The image facts of a picked message, read tolerantly (page data is untrusted); null when they are none. */
export function pickedImageOf(value: unknown): DesignPreviewImage | null {
  const raw = record(value);
  if (!raw || typeof raw.selector !== "string" || !raw.selector) return null;
  if (typeof raw.src !== "string" || typeof raw.objectFit !== "string") return null;
  return {
    selector: raw.selector,
    src: raw.src,
    ...(typeof raw.currentSrc === "string" ? { currentSrc: raw.currentSrc } : {}),
    ...(typeof raw.alt === "string" ? { alt: raw.alt } : {}),
    objectFit: raw.objectFit,
    srcset: raw.srcset === true,
    inPicture: raw.inPicture === true
  };
}
