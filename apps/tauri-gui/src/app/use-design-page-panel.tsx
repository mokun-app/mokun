/**
 * The openers of the Design tab's page panel (Swift `DesignTabStore+PagePanel.swift`): which tab
 * the one docked panel (`features/design/DesignPagePanel.tsx`) shows, whether it is open, and its
 * width. The rules are `application/design-page-panel.ts`; this holds the state. Whether the panel
 * is open is the user's choice per design for the app session, else the layout's default.
 */

import { useCallback, useState } from "react";
import { defaultStorage, type StorageLike } from "../application/storage.js";
import {
  pagePanelChoiceSet,
  pagePanelDesignShown,
  pagePanelInitial,
  pagePanelOpen,
  pagePanelShown,
  pagePanelWidth,
  readPagePanelPrefs,
  writePagePanelWidth,
  type DesignPageTab,
  type PagePanelChoices
} from "../application/design-page-panel.js";

export interface DesignPagePanel {
  /** The panel is on screen: open, and not collapsed by fill mode. */
  shown: boolean;
  /** The tab it shows (or shows next time it opens). */
  tab: DesignPageTab;
  setTab: (tab: DesignPageTab) => void;
  /** The pane tells the panel how wide the preview row is. */
  reportRow: (width: number | null) => void;
  /** Esc: a shown Comments or History tab returns to Change; false when Change is shown. */
  leaveSideTab: () => boolean;
  /** The panel toggle (the bar's, the shortcut): opens on the tab it last showed. */
  toggle: () => void;
  /** Present takes the window: the panel closes. */
  close: () => void;
  /** The stored width; null: the standard one. */
  storedWidth: number | null;
  setWidth: (width: number | null) => void;
}

export function useDesignPagePanel(input: {
  /** The open design; null while none is open. */
  designId: string | null;
  /** A page is shown: only then does the panel open by itself. */
  hasPage: boolean;
  /** The preview fills the window. */
  fills: boolean;
  leaveFill: () => void;
  storage?: StorageLike | null;
}): DesignPagePanel {
  const { designId, hasPage, fills, leaveFill } = input;
  const storage = input.storage === undefined ? defaultStorage() : input.storage;
  const [state, setState] = useState(pagePanelInitial);
  const [choices, setChoices] = useState<PagePanelChoices>({});
  const [rowWidth, setRowWidth] = useState<number | null>(null);
  const [storedWidth, setStoredWidth] = useState(() => readPagePanelPrefs(storage).width);
  // Another design opens on Change (derived while rendering, so no frame shows the old tab).
  if (state.designId !== designId) setState(pagePanelDesignShown(state, designId));

  const open =
    designId !== null &&
    pagePanelOpen(choices[designId], {
      rowWidth,
      panelWidth: pagePanelWidth(storedWidth, null),
      hasPage
    });
  const shown = pagePanelShown(open, fills);
  const choose = useCallback(
    (wanted: boolean): void => {
      if (designId !== null) setChoices((prev) => pagePanelChoiceSet(prev, designId, wanted));
    },
    [designId]
  );
  const close = useCallback((): void => choose(false), [choose]);
  return {
    shown,
    tab: state.tab,
    setTab: (tab) => setState((prev) => ({ ...prev, tab })),
    reportRow: setRowWidth,
    leaveSideTab: () => {
      if (!shown || state.tab === "change") return false;
      setState((prev) => ({ ...prev, tab: "change" }));
      return true;
    },
    toggle: () => {
      if (shown) return close();
      leaveFill();
      choose(true);
    },
    close,
    storedWidth,
    setWidth: (width) => {
      setStoredWidth(width);
      writePagePanelWidth(storage, width);
    }
  };
}
