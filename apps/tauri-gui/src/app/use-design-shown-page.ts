/**
 * The page the Design preview shows (follow-up "links between pages"): the
 * picked page, or the file a link inside it led to. The native frame reports
 * what it actually shows (`useDesignFrame` `onFollow`); a design page of the
 * same chat becomes the pick — the frame is already there, nothing reloads —
 * and any other file of the folder stays the shown page while the pick is
 * unchanged — but only a page of the pick's own folder (all the frame's token
 * reaches); a followed ref is page data, so anything else is ignored. Pins,
 * select, Edit, History and Ask in chat act on the shown page's ref; a
 * new pick (bar, board, Present, "View" newest) leaves the linked file.
 */

import { useMemo, useState } from "react";
import { designPageId, type DesignPreviewPage } from "../domain/design-catalog.js";
import { isPageInFolder } from "../domain/design-frame-url.js";
import type { DesignPreviews } from "./use-design-previews.js";

/** The page on screen, as every page-level hook takes it. */
export interface DesignShownPageView {
  sessionId: string;
  ref: string;
  /** Known for design pages only (a linked file has none: it reloads on its own edits). */
  modifiedAt?: number;
  title: string;
}

export interface DesignShownPage {
  page: DesignShownPageView | null;
  /** The shown page is a linked file, not one of the design's pages. */
  linked: boolean;
  /** The frame shows `ref` (a file of the pick's chat folder) after a link. */
  follow: (ref: string) => void;
  /** `previews` whose picks also leave a linked file. */
  previews: DesignPreviews;
}

const fileName = (ref: string): string => ref.slice(ref.lastIndexOf("/") + 1) || ref;

export function useDesignShownPage(input: {
  previews: DesignPreviews;
  selected: DesignPreviewPage | null;
}): DesignShownPage {
  const { previews, selected } = input;
  // A linked file, valid while the pick it was reached from is still the pick.
  const [linked, setLinked] = useState<{ from: string; ref: string } | null>(null);
  const from = selected ? designPageId(selected) : null;
  const linkedRef =
    selected && linked && linked.from === from && linked.ref !== selected.ref ? linked.ref : null;

  // One object per shown page and file state (page-level hooks key callbacks on it).
  const page = useMemo<DesignShownPageView | null>(
    () =>
      !selected
        ? null
        : linkedRef
          ? { sessionId: selected.sessionId, ref: linkedRef, title: fileName(linkedRef) }
          : {
              sessionId: selected.sessionId,
              ref: selected.ref,
              modifiedAt: selected.modifiedAt,
              title: selected.title ?? selected.ref
            },
    [selected?.sessionId, selected?.ref, selected?.modifiedAt, selected?.title, linkedRef]
  );

  const follow = (ref: string): void => {
    if (!selected || !isPageInFolder(selected.ref, ref)) return;
    const designPage = previews.units
      .flatMap((unit) => unit.pages)
      .find((candidate) => candidate.sessionId === selected.sessionId && candidate.ref === ref);
    if (designPage) {
      setLinked(null);
      if (designPageId(designPage) !== previews.selectedPageId) {
        previews.selectPage(designPageId(designPage));
      }
      return;
    }
    setLinked({ from: designPageId(selected), ref });
  };

  return {
    page,
    linked: linkedRef !== null,
    follow,
    previews: {
      ...previews,
      selectPage: (pageId) => {
        setLinked(null);
        previews.selectPage(pageId);
      },
      followNewest: () => {
        setLinked(null);
        previews.followNewest();
      }
    }
  };
}
