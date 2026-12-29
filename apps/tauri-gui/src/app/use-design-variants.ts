/**
 * The two-versions state of the open design: the pair being compared, and the
 * page held on screen while a second version of it is written. A held page is
 * an ordinary pick ("New version ready" offers the newer one) whose frame also
 * ignores the drafts of other pages. Both end when the preview moves to
 * another page.
 */

import { useEffect, useState } from "react";
import { designPageId } from "../domain/design-catalog.js";
import type { DesignComparePage } from "./use-design-compare-frame.js";
import type { DesignPreviews } from "./use-design-previews.js";

export interface DesignVariants {
  /** The pages side by side; null while the compare view is closed. */
  pair: { base: DesignComparePage; otherId: string } | null;
  /** The shown page stays while another is written. */
  held: boolean;
  hold: () => void;
  compare: (base: DesignComparePage, otherId: string) => void;
  close: () => void;
}

export function useDesignVariants(
  previews: Pick<DesignPreviews, "selectedPageId" | "selectPage" | "newerAvailable" | "pageById">
): DesignVariants {
  const { selectedPageId } = previews;
  const [open, setOpen] = useState<{ base: DesignComparePage; otherId: string; at: string } | null>(
    null
  );
  const [heldId, setHeldId] = useState<string | null>(null);
  const stands =
    open !== null && open.at === selectedPageId && previews.pageById(open.otherId) !== undefined;
  // A pair the preview left does not come back with the page.
  useEffect(() => {
    if (open && !stands) setOpen(null);
  }, [open, stands]);

  const hold = (): void => {
    if (!selectedPageId) return;
    // Picking again would count pages written since the pick as seen.
    if (!previews.newerAvailable) previews.selectPage(selectedPageId);
    setHeldId(selectedPageId);
  };
  return {
    pair:
      open && stands
        ? {
            base: previews.pageById(designPageId(open.base)) ?? open.base,
            otherId: open.otherId
          }
        : null,
    held: heldId !== null && heldId === selectedPageId,
    hold,
    compare: (base, otherId) => {
      if (!selectedPageId) return;
      hold();
      setOpen({ base, otherId, at: selectedPageId });
    },
    close: () => setOpen(null)
  };
}
