/**
 * The page panel's content, put together from the preview's hooks (Swift `DesignPagePanelTabs`):
 * Change shows the picked element's fields or, with no pick, the page's own style; Comments and
 * History are the comments and the earlier versions.
 */

import type { ComponentProps, ReactNode } from "react";
import type { DesignPageTab } from "../application/design-page-panel.js";
import type { DesignCatalogPreviewLoader } from "./use-design-catalog-previews.js";
import { isCurrentDesignSystem } from "../domain/design-catalog.js";
import type { DesignPanelDock } from "../features/design/DesignPagePanel.js";
import { DesignPageSelection, DesignPageStyle } from "../features/design/DesignPageContent.js";
import { DesignVersionsPanel } from "../features/design/DesignVersionsPanel.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { designCommentsPanel, formatDesignTime } from "./design-preview-panels.js";
import type { DesignComments } from "./use-design-comments.js";
import type { DesignEdit } from "./use-design-edit.js";
import type { DesignImageControls } from "./use-design-image-controls.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";
import type { DesignSelect } from "./use-design-select.js";
import type { DesignProjectPage } from "./use-design-tab.js";
import type { DesignVersions } from "./use-design-versions.js";

export interface DesignPanelFacts {
  theme: ThemeMode;
  panel: DesignPagePanel;
  select: DesignSelect;
  comments: DesignComments;
  edits: DesignEdit;
  /** What the picked image's controls do. */
  image: DesignImageControls;
  versions: DesignVersions;
  /** "Copied from …": how the page's history starts; null for a page that is no copy. */
  copiedFrom?: string | null;
  /** A chat run is in flight. */
  working: boolean;
  /** Why the verbs that act on the page wait (an earlier version or a draft is shown); null: none. */
  lock: string | null;
  /** The shown page's name as the bar's page field reads it; null without a page. */
  pageLabel: string | null;
  /** The design systems the open project follows and may switch to; absent before the project is known. */
  systems: DesignProjectPage["systems"] | null | undefined;
  /** The specimen pictures of the systems. */
  loader: DesignCatalogPreviewLoader;
}

/** What the page view lists: the library's systems, the one the design follows marked. */
function styleSystems(
  systems: DesignPanelFacts["systems"],
  loader: DesignCatalogPreviewLoader
): ComponentProps<typeof DesignPageStyle>["systems"] {
  if (!systems) return null;
  return {
    list: systems.list,
    selected:
      systems.list.find((system) => isCurrentDesignSystem(system, systems.design))?.id ?? null,
    onSelect: systems.onPick,
    loader
  };
}

function contentOf(tab: DesignPageTab, facts: DesignPanelFacts): ReactNode {
  const { theme, select } = facts;
  switch (tab) {
    case "change":
      return select.selection ? (
        <DesignPageSelection
          mode={theme}
          edit={facts.edits}
          image={facts.image}
          ask={select.unreachable ? select.quickEdit : undefined}
        />
      ) : (
        <DesignPageStyle
          mode={theme}
          edit={facts.edits}
          pageLabel={facts.pageLabel}
          picksOnClick={select.mode === "edit"}
          lock={facts.lock}
          systems={styleSystems(facts.systems, facts.loader)}
        />
      );
    case "comments":
      return designCommentsPanel(theme, facts.comments, {
        working: facts.working,
        embedded: true
      });
    case "history":
      return (
        <DesignVersionsPanel
          mode={theme}
          versions={facts.versions}
          formatTime={formatDesignTime}
          copiedFrom={facts.copiedFrom}
          embedded
        />
      );
  }
}

export function designPanelDock(facts: DesignPanelFacts): DesignPanelDock {
  const { panel } = facts;
  return {
    shown: panel.shown,
    tabs: {
      value: panel.tab,
      openComments: facts.comments.pins.pins.filter((pin) => !pin.resolved).length,
      onChange: panel.setTab
    },
    storedWidth: panel.storedWidth,
    onWidth: panel.setWidth,
    onRowWidth: panel.reportRow,
    content: panel.shown ? contentOf(panel.tab, facts) : null
  };
}
