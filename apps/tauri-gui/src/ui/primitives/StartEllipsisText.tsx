/**
 * One-line text that is cut at its start ("…/deep/folder/file.ts") so the end
 * of a path stays readable. The box runs right to left to put the ellipsis in
 * front; the text sits in an isolate that picks its own direction, so slashes
 * and dots keep their places instead of hopping to the far edge.
 */

import type { CSSProperties, JSX } from "react";
import { localeDirection } from "../../i18n/document-language.js";
import { activeUiLocale } from "../../i18n/ui-text.js";

// In the right-to-left box `end` is the physical left, where a left-to-right
// UI reads; a right-to-left UI reads from the right, the box's `start`.
const ALIGN: CSSProperties["textAlign"] =
  localeDirection(activeUiLocale) === "rtl" ? "start" : "end";

export function StartEllipsisText({
  children,
  style,
  title
}: {
  children: string;
  style?: CSSProperties | undefined;
  title?: string | undefined;
}): JSX.Element {
  return (
    <span
      title={title}
      style={{
        display: "block",
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
        direction: "rtl",
        textAlign: ALIGN,
        ...style
      }}
    >
      <bdi>{children}</bdi>
    </span>
  );
}
