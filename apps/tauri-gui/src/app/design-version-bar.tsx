/**
 * What the preview bar offers about a second version: the page field menu's
 * rows, "Compare" beside "New version ready", and the dialog that asks for one.
 */

import { useState, type JSX } from "react";
import { designPageId } from "../domain/design-catalog.js";
import { DesignSecondVersionDialog } from "../features/design/DesignSecondVersionDialog.js";
import { versionMenuEntries } from "../features/design/design-version-menus.js";
import { uiText } from "../i18n/ui-text.js";
import type { MenuEntry } from "../ui/primitives/Menu.js";
import type { DesignPreviewBarInput } from "./design-preview-bar-node.js";
import { designBlockedReason } from "./use-design-live-views.js";

export function useDesignVersionBar(input: DesignPreviewBarInput): {
  entries: MenuEntry[];
  /** "Compare" for the page that arrived meanwhile; null without one. */
  onCompareNewest: (() => void) | null;
  dialog: JSX.Element | null;
} {
  const { previews, shownTarget, selected, variants, actions } = input;
  const [asking, setAsking] = useState(false);
  const compare = (otherId: string): void => {
    if (!shownTarget || !selected) return;
    input.panel.close();
    // A file a link led to has no listed title of its own.
    const title = shownTarget.ref === selected.ref ? selected.title : undefined;
    variants.compare({ ...shownTarget, title }, otherId);
  };
  const newest = previews.units
    .flatMap((unit) => unit.pages)
    .reduce<typeof selected>(
      (best, page) => (!best || page.modifiedAt > best.modifiedAt ? page : best),
      null
    );
  const waits = input.working
    ? uiText("design.menus.versionWaits")
    : designBlockedReason(input.versions.shown !== null, input.drafting);
  return {
    entries: shownTarget
      ? versionMenuEntries({
          units: previews.units,
          selectedPageId: previews.selectedPageId,
          waits,
          onSecondVersion: () => setAsking(true),
          onCompare: compare
        })
      : [],
    onCompareNewest:
      previews.newerAvailable && newest && designPageId(newest) !== previews.selectedPageId
        ? () => compare(designPageId(newest))
        : null,
    dialog:
      asking && shownTarget ? (
        <DesignSecondVersionDialog
          mode={input.theme}
          onClose={() => setAsking(false)}
          onCreate={(differ, message) => {
            setAsking(false);
            variants.hold();
            actions.request("variant", shownTarget, undefined, {
              differ,
              ...(message ? { message } : {})
            });
          }}
        />
      ) : null
  };
}
