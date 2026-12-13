/**
 * What the selection card calls a picked element. The preview agent labels a
 * pick `tag · shown text` (the model's heading); the user reads the tag as a
 * plain word ("Heading · Welcome"). The table is
 * `contracts/design-element-names.json` (pinned by its test, mirrored in Swift
 * `DesignElementName`); a label that does not start with a tag stays as it is.
 */

import { uiText } from "../i18n/ui-text.js";

type ElementKind = "heading" | "text" | "button" | "image" | "link" | "element";

const KIND_OF_TAG: Readonly<Record<string, ElementKind>> = {
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  p: "text",
  blockquote: "text",
  button: "button",
  img: "image",
  picture: "image",
  svg: "image",
  a: "link"
};

/** The tag, an optional `#id`, then the end, the ` · ` before the shown text, or a ` +N` count. */
const TAG_PREFIX = /^([a-z][a-z0-9]*)(?:#[^\s·]+)?(?=$| · | \+\d+$)/;

export function elementKindOfTag(tag: string): ElementKind {
  return KIND_OF_TAG[tag] ?? "element";
}

function kindWord(kind: ElementKind): string {
  switch (kind) {
    case "heading":
      return uiText("design.element.heading");
    case "text":
      return uiText("design.element.text");
    case "button":
      return uiText("design.element.button");
    case "image":
      return uiText("design.element.image");
    case "link":
      return uiText("design.element.link");
    case "element":
      return uiText("design.element.element");
  }
}

/** `h1 · Welcome` reads "Heading · Welcome", `button#buy` "Button"; any other label is returned unchanged. */
export function plainElementLabel(label: string): string {
  const match = TAG_PREFIX.exec(label);
  if (!match?.[1]) return label;
  return kindWord(elementKindOfTag(match[1])) + label.slice(match[0].length);
}

/** The element's kind word alone ("Heading" for `h1 · Welcome`): the panel's title, where the text stands under it. */
export function plainElementName(label: string): string {
  const match = TAG_PREFIX.exec(label);
  return match?.[1] ? kindWord(elementKindOfTag(match[1])) : label;
}
