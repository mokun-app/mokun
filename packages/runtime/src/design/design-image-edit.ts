/**
 * Edits of a picked image in the page source: a new file (`src`, the file
 * sits in the page's `images/` folder) and the alt text. Like a text edit, the
 * element is found by the picker's selector and only its own start tag changes
 * (plus, for an `<img>` in a `<picture>`, the `<source>` siblings that would
 * keep showing the old picture). The fit is a style edit (`object-fit`), not
 * handled here. Pure string functions.
 */

import { DESIGN_IMAGE_FOLDER, EDITABLE_ATTRIBUTES } from "./design-edit-properties.js";
import { parseEditSelector } from "../tools/artifact/design-edit-selector.js";
import { refuse, type DesignRefusal } from "./design-error.js";
import { rewriteStartTag } from "./design-html-attribute.js";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { selectElements } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";

export interface ImageEdit {
  kind: "image";
  selector: string;
  /** The file's path from the page: `images/<name>`. */
  src: string;
}

export interface AttributeEdit {
  kind: "attribute";
  selector: string;
  name: (typeof EDITABLE_ATTRIBUTES)[number];
  value: string;
}

export type ImageEditResult = { ok: true; html: string } | DesignRefusal;

/**
 * Longest alt text written.
 * @provenance cap
 */
const MAX_ALT_CHARS = 500;

const SRC_PATTERN = new RegExp(`^${DESIGN_IMAGE_FOLDER}/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`);

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The one element a selector names, or the refusal that says why not. */
function pickedElement(html: string, selector: string): HtmlElement | DesignRefusal {
  const compounds = parseEditSelector(selector);
  if (!compounds) return refuse("edit_not_styleable");
  const matches = selectElements(parseHtmlTree(html), compounds);
  return matches.length === 1 ? matches[0]! : refuse("edit_target_missing");
}

/** The `<img>` a pick stands for: the image itself, or the one inside a picked `<picture>`. */
function imageOf(element: HtmlElement): HtmlElement | null {
  if (element.tag === "img") return element;
  if (element.tag !== "picture") return null;
  const images = element.children.filter(
    (child): child is HtmlElement => child.kind === "element" && child.tag === "img"
  );
  return images.length === 1 ? images[0]! : null;
}

const startTag = (html: string, element: HtmlElement): string =>
  html.slice(element.start, element.contentStart);

/** Replace source ranges, last first, so earlier offsets stay valid. */
function replaceRanges(
  html: string,
  ranges: Array<{ start: number; end: number; text: string }>
): string {
  return ranges
    .slice()
    .sort((a, b) => b.start - a.start)
    .reduce((out, range) => out.slice(0, range.start) + range.text + out.slice(range.end), html);
}

export function editImage(html: string, edit: ImageEdit): ImageEditResult {
  if (!SRC_PATTERN.test(edit.src)) return refuse("edit_value_refused", { value: edit.src });
  const picked = pickedElement(html, edit.selector);
  if ("ok" in picked) return picked;
  const image = imageOf(picked);
  if (!image) return refuse("edit_not_an_image");
  // `srcset` and `sizes` would keep choosing the old file.
  let tag = rewriteStartTag(startTag(html, image), "img", "src", edit.src);
  tag = rewriteStartTag(tag, "img", "srcset", null);
  tag = rewriteStartTag(tag, "img", "sizes", null);
  const ranges = [{ start: image.start, end: image.contentStart, text: tag }];
  // A `<source>` of the picture wins over the `<img>`.
  const picture = image.parent;
  for (const sibling of picture?.tag === "picture" ? picture.children : []) {
    if (sibling.kind === "element" && sibling.tag === "source") {
      ranges.push({ start: sibling.start, end: sibling.contentStart, text: "" });
    }
  }
  return { ok: true, html: replaceRanges(html, ranges) };
}

export function editAttribute(html: string, edit: AttributeEdit): ImageEditResult {
  if (!EDITABLE_ATTRIBUTES.includes(edit.name)) {
    return refuse("edit_property_refused", { property: edit.name });
  }
  if (latinEquivalentLength(edit.value) > MAX_ALT_CHARS)
    return refuse("edit_value_refused", { value: edit.name });
  const picked = pickedElement(html, edit.selector);
  if ("ok" in picked) return picked;
  const image = imageOf(picked);
  if (!image) return refuse("edit_not_an_image");
  const tag = rewriteStartTag(startTag(html, image), "img", edit.name, escapeAttribute(edit.value));
  return {
    ok: true,
    html: html.slice(0, image.start) + tag + html.slice(image.contentStart)
  };
}
