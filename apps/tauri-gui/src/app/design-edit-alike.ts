/**
 * How a style request reaches every element of the picked one's kind (`editDesignPage` `alike`): it
 * carries all the changes made since the pick, so that an element left as it is stays so as a whole,
 * and what the picked element set itself before them. Pure.
 */

import type { DesignEditRequest } from "./design-edit-requests.js";
import type { EditPreviews } from "./use-design-edit-previews.js";

/** The wider scope of one selection; null: only the picked element. */
export interface AlikeWrite {
  /** Every style change of this selection, the unwritten drafts included. */
  changes: Readonly<Record<string, string>>;
  /** Those already in the page: what a preview adds to the draft it shows. */
  landed: Readonly<Record<string, string>>;
  previous: Readonly<Record<string, string>>;
}

export function asAlike(
  change: DesignEditRequest,
  alike: AlikeWrite | null,
  base: "changes" | "landed" = "changes"
): DesignEditRequest {
  if (!alike || change.kind !== "style") return change;
  return {
    ...change,
    props: { ...alike[base], ...change.props },
    alike: true,
    previous: { ...alike.previous }
  };
}

/** The previews of a selection, showing its style on every element of its kind while `alike`. */
export function alikePreviews(previews: EditPreviews, alike: AlikeWrite | null): EditPreviews {
  if (!alike) return previews;
  return {
    ...previews,
    send: (source, change, waitMs) =>
      previews.send(source, asAlike(change, alike, "landed"), waitMs)
  };
}
