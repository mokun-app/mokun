/**
 * The one Settings window — replica of `SettingsView.swift` +
 * `SettingsView+Layout.swift` + `SettingsView+ProjectGroup.swift`. Search
 * field over two sidebar groups: the app-wide categories ("Applies to all
 * projects and chats."), then "This project · <name>" with the open project's
 * panes (`SettingsProjectGroup.tsx`). While a search is active the lists show
 * only matching entries with hit badges, and the detail lists matching rows
 * above the stacked matching panes. A paired category carries an "All
 * projects | This project" switch. Below a 720 px dialog the lists collapse
 * into a menu. App panes arrive as caller slots keyed by category id.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import type { CSSProperties, JSX, ReactNode } from "react";
import { useRef } from "react";
import {
  SHELL_MODAL_METRICS,
  shellModalShowsSidebar
} from "../../application/derived/shell-modal-metrics.js";
import type { CustomizePaneId } from "../../application/shell-modal.js";
import {
  appLanding,
  destinationFromKey,
  destinationKey,
  pairedCategory,
  pairedPane,
  projectLanding,
  projectScopeLine,
  type SettingsLanding,
  type SettingsScope
} from "../../application/settings-destination.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import {
  SettingsPaneCard,
  SettingsPaneTitleContext
} from "../../ui/primitives/SettingsPaneCard.js";
import { PageHeader } from "../../ui/primitives/PageHeader.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import {
  ShellModalCloseButton,
  ShellModalCompactPicker,
  ShellModalSidebar,
  ShellModalSidebarRow
} from "../shell/ShellModal.js";
import { findSettingsNavEntry, type SettingsCategoryId } from "./settings-categories.js";
import { SettingsDeepLink } from "./settings-controls.js";
import { SETTINGS_PAGE_MAX_WIDTH, SETTINGS_SECTION_GAP } from "./settings-metrics.js";
import {
  customizeSearchHits,
  settingsCategoriesMatching,
  settingsSearchHits,
  type SettingsSearchHit
} from "./settings-search-index.js";
import { requestProviderPane } from "../providers/provider-pane-intent.js";
import {
  ProjectEmptyNote,
  ProjectGroupRows,
  ProjectPaneBody,
  ScopeSwitch,
  openProjectPane,
  projectSearchPanes,
  type SettingsProjectModel
} from "./SettingsProjectGroup.js";
import { SettingsSearchResults } from "./SettingsSearchResults.js";
import { uiText } from "../../i18n/ui-text.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

export interface SettingsCategory {
  id: string;
  label: string;
  glyph: string;
  searchTerms: readonly string[];
}

export interface SettingsViewProps {
  mode: ThemeMode;
  categories: SettingsCategory[];
  /** The page and, on a paired page, the segment shown. */
  landing: SettingsLanding;
  onLand: (landing: SettingsLanding) => void;
  query: string;
  onQueryChange: (query: string) => void;
  sections: Record<string, ReactNode>;
  /** Panes that own their scrolling (Providers) instead of the stacked scroll. */
  fullBleed?: readonly string[];
  /** Pages whose own body already says what the subtitle would. */
  noSubtitle?: readonly string[];
  /** Search results beyond the static rows: the connected providers by name. */
  extraHits?: ReadonlyArray<SettingsSearchHit>;
  /** The open project: its name, the panes the surface offers and their content. */
  project: SettingsProjectModel;
  onClose: () => void;
}

const COMPACT_HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  ...paddingBox("14px 0", "20px", "64px")
};

function categorySubtitle(id: string | undefined, quiet: readonly string[]): string | undefined {
  return id && !quiet.includes(id) ? findSettingsNavEntry(id)?.description : undefined;
}

/** A result that names a spot on a page opens it there with the search cleared; the others scroll to their page. */
function openSearchHit(
  hit: SettingsSearchHit,
  land: (landing: SettingsLanding) => void,
  jumpTo: (category: string) => void
): void {
  if (!hit.target) {
    jumpTo(hit.category);
    return;
  }
  requestProviderPane(hit.target);
  land(appLanding(hit.category));
}

export function SettingsView({
  mode,
  categories,
  landing,
  onLand,
  query,
  onQueryChange,
  sections,
  fullBleed = [],
  noSubtitle = [],
  extraHits,
  project,
  onClose
}: SettingsViewProps): JSX.Element {
  const [frameRef, frameWidth] = useElementWidth<HTMLDivElement>();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const showsSidebar = frameWidth === null || shellModalShowsSidebar(frameWidth);
  const searching = query.trim().length > 0;
  const { destination, scope } = landing;
  const offeredPanes = project.panes.map((pane) => pane.id);
  const groupPanes = project.panes.filter((pane) => pairedCategory(pane.id) === null);
  const hits = searching
    ? settingsSearchHits(
        query,
        categories.map((entry) => entry.id as SettingsCategoryId),
        extraHits
      )
    : [];
  const projectHits = searching ? customizeSearchHits(query, projectSearchPanes(project)) : [];
  const matched = searching ? settingsCategoriesMatching(query, categories) : categories;
  // A hit on a project pane folded into a category brings that category along.
  const pairedByHit = new Set(projectHits.map((hit) => pairedCategory(hit.pane)));
  const matches = searching
    ? [
        ...matched,
        ...categories.filter((entry) => pairedByHit.has(entry.id) && !matched.includes(entry))
      ]
    : matched;
  const active =
    destination.kind === "app"
      ? (categories.find((entry) => entry.id === destination.category) ?? categories[0])
      : undefined;
  const standalone =
    !searching && destination.kind === "project"
      ? project.panes.find((entry) => entry.id === destination.pane)
      : undefined;
  const pairPaneId = active ? pairedPane(active.id) : null;
  const pairPane =
    pairPaneId && offeredPanes.includes(pairPaneId)
      ? project.panes.find((entry) => entry.id === pairPaneId)
      : undefined;
  const pairContent = pairPane ? project.content[pairPane.id] : undefined;
  const showsSwitch = !searching && pairPane !== undefined;
  const thisProjectSegment = showsSwitch && scope === "thisProject";
  const shown = searching ? matches : active ? [active] : [];
  const projectPane = standalone ?? (thisProjectSegment ? pairPane : undefined);
  const land = (next: SettingsLanding): void => {
    onQueryChange("");
    onLand(next);
  };
  const jumpTo = (id: string): void => {
    onLand(appLanding(id));
    const target = scrollRef.current?.querySelector(`[data-settings-pane="${id}"]`);
    if (target && "scrollIntoView" in target) {
      (target as HTMLElement).scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  const hitCount = (id: string): number =>
    hits.filter((hit) => hit.category === id).length +
    projectHits.filter((hit) => pairedCategory(hit.pane) === id).length;
  const paneHitCounts = new Map<CustomizePaneId, number>(
    groupPanes.map((pane) => [pane.id, projectHits.filter((hit) => hit.pane === pane.id).length])
  );
  const searchField = (
    <SearchField
      mode={mode}
      size="large"
      fluid={!showsSidebar}
      aria-label={uiText("settings.view.searchLabel")}
      value={query}
      placeholder={uiText("settings.view.search")}
      onChange={(event) => onQueryChange(event.target.value)}
      onClear={() => onQueryChange("")}
      clearLabel={uiText("settings.view.clearSearch")}
      style={showsSidebar ? {} : { flex: 1 }}
    />
  );

  const scopeLine = projectScopeLine(project.name);
  const pageTitle = searching
    ? uiText("settings.view.results")
    : (standalone?.title ?? active?.label ?? uiText("settings.view.settings"));
  const pageSubtitle = searching
    ? undefined
    : projectPane
      ? uiText("settings.projectGroup.subtitle", {
          subtitle: projectPane.subtitle,
          scope: scopeLine
        })
      : categorySubtitle(active?.id, noSubtitle);

  const fillsDetail = !searching && active !== undefined && fullBleed.includes(active.id);

  const switchNode = showsSwitch ? (
    <ScopeSwitch
      mode={mode}
      name={project.name}
      scope={scope}
      onChange={(next: SettingsScope) => onLand({ ...landing, scope: next })}
    />
  ) : null;

  const categoryBody = (category: SettingsCategory): ReactNode => {
    if (fullBleed.includes(category.id)) {
      // A full-bleed pane never stacks into search: link to it instead.
      return (
        <SettingsPaneCard mode={mode} title={category.label}>
          <SettingsDeepLink
            mode={mode}
            label={uiText("settings.view.open", { category: category.label })}
            glyph={category.glyph}
            onClick={() => land(appLanding(category.id))}
          />
        </SettingsPaneCard>
      );
    }
    if (!thisProjectSegment || category.id !== active?.id) return sections[category.id] ?? null;
    return project.name === null ? (
      <ProjectEmptyNote mode={mode} />
    ) : (
      (pairContent?.settings ?? null)
    );
  };

  const detail = standalone ? (
    <SettingsPaneTitleContext.Provider value={standalone.title}>
      <ProjectPaneBody
        key={standalone.id}
        mode={mode}
        name={project.name}
        content={project.content[standalone.id]}
      />
    </SettingsPaneTitleContext.Provider>
  ) : (
    <SettingsPaneTitleContext.Provider value={searching ? null : (active?.label ?? null)}>
      {fillsDetail && active ? (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          {sections[active.id] ?? null}
        </div>
      ) : (
        <div
          ref={scrollRef}
          key={searching ? "search" : (active?.id ?? "none")}
          data-settings-scroll=""
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: SETTINGS_SECTION_GAP,
            padding: `4px ${SHELL_MODAL_METRICS.contentInset}px 40px`
          }}
        >
          {searching ? (
            <SettingsSearchResults
              mode={mode}
              categories={categories}
              hits={hits}
              projectHits={projectHits}
              projectName={project.name}
              onOpenHit={(hit) => openSearchHit(hit, land, jumpTo)}
              onOpenProjectHit={(hit) => openProjectPane(project, hit.pane, land)}
            />
          ) : null}
          {shown.map((category) => (
            <div
              key={category.id}
              data-settings-pane={category.id}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: SETTINGS_SECTION_GAP,
                width: "100%",
                maxWidth: SETTINGS_PAGE_MAX_WIDTH
              }}
            >
              {category.id === active?.id ? switchNode : null}
              {categoryBody(category)}
            </div>
          ))}
          {searching && matches.length === 0 && projectHits.length === 0 ? (
            <div style={{ marginTop: 40 }}>
              <EmptyState
                mode={mode}
                glyph="magnifying-glass"
                title={uiText("settings.view.noMatchesTitle")}
                text={uiText("settings.view.noMatches")}
              />
            </div>
          ) : null}
        </div>
      )}
    </SettingsPaneTitleContext.Provider>
  );

  return (
    <div
      ref={frameRef}
      style={{ display: "flex", flex: 1, minHeight: 0, minWidth: 0, position: "relative" }}
    >
      <ShellModalCloseButton mode={mode} onClose={onClose} />
      {showsSidebar ? (
        <ShellModalSidebar
          mode={mode}
          label={searching ? uiText("settings.view.matches") : uiText("settings.view.settings")}
          accessory={searchField}
        >
          {matches.map((category) => (
            <ShellModalSidebarRow
              key={category.id}
              mode={mode}
              title={category.label}
              glyph={category.glyph}
              selected={category.id === active?.id}
              badgeCount={searching ? hitCount(category.id) : 0}
              onSelect={() => (searching ? jumpTo(category.id) : onLand(appLanding(category.id)))}
            />
          ))}
          <ProjectGroupRows
            mode={mode}
            name={project.name}
            panes={groupPanes}
            destination={destination}
            hitCounts={paneHitCounts}
            searching={searching}
            onSelect={(pane) => land(projectLanding(pane))}
          />
        </ShellModalSidebar>
      ) : null}
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {showsSidebar ? null : (
          <div style={COMPACT_HEADER_STYLE}>
            <ShellModalCompactPicker
              mode={mode}
              label={uiText("settings.view.category")}
              value={destinationKey(destination)}
              options={[
                ...categories.map((entry) => ({
                  value: destinationKey({ kind: "app", category: entry.id }),
                  label: entry.label,
                  glyph: entry.glyph
                })),
                ...(project.name === null
                  ? []
                  : groupPanes.map((pane) => ({
                      value: destinationKey({ kind: "project", pane: pane.id }),
                      label: pane.title,
                      glyph: pane.glyph
                    })))
              ]}
              onSelect={(key) => {
                const next = destinationFromKey(key);
                if (next)
                  onLand(
                    next.kind === "app" ? appLanding(next.category) : projectLanding(next.pane)
                  );
              }}
            />
            {searchField}
          </div>
        )}
        <PageHeader mode={mode} title={pageTitle} subtitle={pageSubtitle} />
        {detail}
      </div>
    </div>
  );
}
