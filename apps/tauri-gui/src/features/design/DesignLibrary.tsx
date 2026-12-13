/**
 * The start page's lower half: Projects / Design systems / Templates. Projects
 * are the design projects (grid of covers or a list, sorted and starred —
 * `DesignProjectsView`); Design systems are the pack's and the imported ones
 * as specimen cards; Templates is a gallery of every pack template with its
 * picture, filtered by type. Picking a system or template sets the composer
 * above — nothing here creates anything by itself.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { DesignCoverView, DesignPackView } from "../../domain/design-catalog.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { DesignChoiceChip } from "./DesignChoiceChip.js";
import {
  DESIGN_PROJECT_SORTS,
  DesignProjectsView,
  sortDesignProjects,
  type DesignProjectLayout,
  type DesignProjectSort
} from "./DesignProjectsView.js";
import { matchingDesignProjects } from "./design-project-search.js";
import {
  DESIGN_SEARCH_FROM,
  matchingDesignSystems,
  matchingDesignTemplates
} from "../../domain/design-catalog.js";
import {
  persistDesignProjectLayout,
  persistDesignProjectSort,
  readDesignProjectLayout,
  readDesignProjectSort
} from "../../application/design-library-prefs.js";
import { useRadioRoving } from "./use-radio-roving.js";
import { Button } from "../../ui/primitives/Button.js";
import { DesignSystemSections } from "./DesignSystemSections.js";
import {
  DESIGN_SYSTEM_EXPLAINER,
  DesignSystemImportButtons,
  type DesignSystemImporter
} from "./DesignSystemPicker.js";
import { DesignTemplateCard } from "./DesignTemplateCard.js";
import { uiText } from "../../i18n/ui-text.js";

type LibraryTab = "projects" | "systems" | "templates";

function libraryTabs(): Array<{ value: LibraryTab; label: string; title: string }> {
  const tab = (value: LibraryTab, text: string) => ({ value, label: text, title: text });
  return [
    tab("projects", uiText("designFolders.library.designs")),
    tab("systems", uiText("design.common.designSystems")),
    tab("templates", uiText("design.library.templates"))
  ];
}

export function DesignLibrary(props: {
  mode: ThemeMode;
  pack: DesignPackView;
  projects: ChatProjectSummary[];
  covers: Readonly<Record<string, DesignCoverView | null>>;
  loader?: DesignCatalogPreviewLoader | undefined;
  onOpen: (projectId: string) => void;
  onProjectMenu?: ((project: ChatProjectSummary, x: number, y: number) => void) | undefined;
  onToggleStar?: ((project: ChatProjectSummary) => void) | undefined;
  designSystem: string | null;
  onSelectSystem: (id: string | null) => void;
  onImport?: DesignSystemImporter | undefined;
  onRemoveSystem?: ((id: string) => void) | undefined;
  onRenameSystem?: ((id: string, title: string) => Promise<boolean>) | undefined;
  importing: boolean;
  /** "Set up design system" (the guided form); absent without one. */
  onSetUpSystem?: (() => void) | undefined;
  /** A template picked here: its type and itself go into the composer. */
  onUseTemplate: (outputType: string, templateId: string) => void;
}): JSX.Element {
  const { mode, pack } = props;
  const palette = paletteFor(mode);
  const [tab, setTab] = useState<LibraryTab>("projects");
  const [query, setQuery] = useState("");
  const { layout, setLayout, sort, setSort } = useStoredProjectView();
  const [sortAt, setSortAt] = useState<{ x: number; y: number } | null>(null);
  const [systemQuery, setSystemQuery] = useState("");
  const [templateQuery, setTemplateQuery] = useState("");
  const shownSystems = matchingDesignSystems(pack.designSystems, systemQuery);
  const shownProjects = sortDesignProjects(matchingDesignProjects(props.projects, query), sort);
  const typeTitle = (id: string | undefined): string =>
    pack.outputTypes.find((type) => type.id === id)?.title ?? "";
  const caption = { ...sizeStyle("caption"), color: palette.inkMuted } as const;
  return (
    <section aria-label={uiText("design.library.label")} style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <SegmentedControl
          mode={mode}
          label={uiText("design.library.library")}
          segments={libraryTabs()}
          value={tab}
          onChange={setTab}
        />
        <span style={{ flex: 1 }} />
        {tab === "projects" && props.projects.length > 1 ? (
          <>
            <SearchField
              mode={mode}
              onClear={() => setQuery("")}
              aria-label={uiText("design.library.searchDesigns")}
              placeholder={uiText("design.library.searchDesigns")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              style={{ width: 160 }}
            />
            <ToolbarButton
              mode={mode}
              label={uiText("design.library.sortDesigns")}
              glyph="list-bullets"
              text={DESIGN_PROJECT_SORTS.find((entry) => entry.value === sort)?.label ?? ""}
              menu
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setSortAt(sortAt ? null : { x: box.left, y: box.bottom + 4 });
              }}
            />
            {sortAt ? (
              <ContextMenu
                mode={mode}
                label={uiText("design.library.sortDesigns")}
                x={sortAt.x}
                y={sortAt.y}
                initialFocus="first"
                entries={DESIGN_PROJECT_SORTS.map((entry) => ({
                  kind: "item" as const,
                  id: entry.value,
                  label: entry.label,
                  icon: entry.value === sort ? "check" : undefined,
                  onSelect: () => {
                    setSortAt(null);
                    setSort(entry.value);
                  }
                }))}
                onClose={() => setSortAt(null)}
              />
            ) : null}
            <span
              role="group"
              aria-label={uiText("design.library.layout")}
              style={{ display: "inline-flex", gap: 2 }}
            >
              <ToolbarButton
                mode={mode}
                label={uiText("design.library.grid")}
                glyph="squares-four"
                pressed={layout === "grid"}
                onClick={() => setLayout("grid")}
              />
              <ToolbarButton
                mode={mode}
                label={uiText("design.library.list")}
                glyph="list"
                pressed={layout === "list"}
                onClick={() => setLayout("list")}
              />
            </span>
          </>
        ) : null}
        {tab === "systems" && pack.designSystems.length >= DESIGN_SEARCH_FROM ? (
          <SearchField
            mode={mode}
            onClear={() => setSystemQuery("")}
            aria-label={uiText("design.library.searchSystemsLabel")}
            placeholder={uiText("design.library.searchSystems")}
            value={systemQuery}
            onChange={(event) => setSystemQuery(event.target.value)}
            style={{ width: 180 }}
          />
        ) : null}
        {tab === "templates" && pack.templates.length >= DESIGN_SEARCH_FROM ? (
          <SearchField
            mode={mode}
            onClear={() => setTemplateQuery("")}
            aria-label={uiText("design.library.searchTemplates")}
            placeholder={uiText("design.library.searchTemplates")}
            value={templateQuery}
            onChange={(event) => setTemplateQuery(event.target.value)}
            style={{ width: 180 }}
          />
        ) : null}
        {tab === "systems" && props.onSetUpSystem ? (
          <Button mode={mode} size="compact" variant="primary" onClick={props.onSetUpSystem}>
            {uiText("design.library.setUpSystem")}
          </Button>
        ) : null}
        {tab === "systems" && props.onImport ? (
          <DesignSystemImportButtons
            mode={mode}
            importing={props.importing}
            onImport={props.onImport}
          />
        ) : null}
      </div>

      {tab === "projects" ? (
        props.projects.length === 0 ? (
          <EmptyState
            mode={mode}
            glyph="palette"
            title={uiText("design.library.firstTitle")}
            text={uiText("design.library.firstText")}
          />
        ) : shownProjects.length === 0 ? (
          <span style={caption}>{uiText("design.library.noMatch", { query })}</span>
        ) : (
          <DesignProjectsView
            mode={mode}
            projects={shownProjects}
            covers={props.covers}
            layout={layout}
            typeTitle={(project) => typeTitle(project.design?.outputType)}
            onOpen={props.onOpen}
            onMenu={props.onProjectMenu}
            onToggleStar={props.onToggleStar}
          />
        )
      ) : null}

      {tab === "systems" ? (
        <div style={{ display: "grid", gap: 10 }}>
          <span style={caption}>{DESIGN_SYSTEM_EXPLAINER}</span>
          {pack.designSystems.length === 0 ? (
            <EmptyState
              mode={mode}
              glyph="palette"
              title={uiText("design.library.noSystemsTitle")}
              text={uiText("design.library.noSystemsText")}
            />
          ) : (
            <>
              {shownSystems.length === 0 ? (
                <span style={caption}>
                  {uiText("design.picker.noMatch", { query: systemQuery })}
                </span>
              ) : null}
              <DesignSystemSections
                mode={mode}
                large
                label={uiText("design.common.designSystems")}
                loader={props.loader}
                systems={shownSystems}
                selected={props.designSystem}
                onSelect={(id) => props.onSelectSystem(id === props.designSystem ? null : id)}
                onRemove={props.onRemoveSystem}
                onRename={props.onRenameSystem}
              />
            </>
          )}
        </div>
      ) : null}

      {tab === "templates" ? (
        <DesignTemplatesTab
          mode={mode}
          pack={pack}
          loader={props.loader}
          system={props.designSystem}
          query={templateQuery}
          onUseTemplate={props.onUseTemplate}
        />
      ) : null}
    </section>
  );
}

/** The Projects view's order and layout, remembered per viewer. */
function useStoredProjectView(): {
  layout: DesignProjectLayout;
  setLayout: (next: DesignProjectLayout) => void;
  sort: DesignProjectSort;
  setSort: (next: DesignProjectSort) => void;
} {
  const [layout, setLayoutState] = useState<DesignProjectLayout>(readDesignProjectLayout);
  const [sort, setSortState] = useState<DesignProjectSort>(readDesignProjectSort);
  return {
    layout,
    sort,
    setLayout: (next) => {
      setLayoutState(next);
      persistDesignProjectLayout(next);
    },
    setSort: (next) => {
      setSortState(next);
      persistDesignProjectSort(next);
    }
  };
}

/** Every pack template as a card, filtered by type chips and the toolbar's search. */
function DesignTemplatesTab(props: {
  mode: ThemeMode;
  pack: DesignPackView;
  loader: DesignCatalogPreviewLoader | undefined;
  /** The page's chosen design system: the tiles show each template in it. */
  system: string | null;
  query: string;
  onUseTemplate: (outputType: string, templateId: string) => void;
}): JSX.Element {
  const { mode, pack } = props;
  const palette = paletteFor(mode);
  const [templateType, setTemplateType] = useState<string | null>(null);
  const roving = useRadioRoving<HTMLDivElement>(true);
  const typesWithTemplates = pack.outputTypes.filter((type) =>
    pack.templates.some((entry) => entry.outputType === type.id)
  );
  const shown = matchingDesignTemplates(
    pack.templates.filter((entry) => templateType === null || entry.outputType === templateType),
    props.query
  );
  const typeOf = (id: string): DesignPackView["outputTypes"][number] | undefined =>
    pack.outputTypes.find((type) => type.id === id);
  if (pack.templates.length === 0) {
    return (
      <EmptyState
        mode={mode}
        glyph="squares-four"
        title={uiText("design.library.noTemplatesTitle")}
        text={uiText("design.library.noTemplatesText")}
      />
    );
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div
        role="radiogroup"
        aria-label={uiText("design.library.templateType")}
        ref={roving.ref}
        onKeyDown={roving.onKeyDown}
        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
      >
        <DesignChoiceChip
          mode={mode}
          selected={templateType === null}
          onClick={() => setTemplateType(null)}
        >
          {uiText("design.library.all")}
        </DesignChoiceChip>
        {typesWithTemplates.map((type) => (
          <DesignChoiceChip
            key={type.id}
            mode={mode}
            selected={templateType === type.id}
            {...(type.description ? { title: type.description } : {})}
            onClick={() => setTemplateType(type.id)}
          >
            {type.title}
          </DesignChoiceChip>
        ))}
      </div>
      {shown.length === 0 ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("design.library.noTemplateMatch", { query: props.query })}
        </span>
      ) : null}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: 12
        }}
      >
        {shown.map((entry) => (
          <DesignTemplateCard
            key={`${entry.outputType}/${entry.id}`}
            mode={mode}
            role="button"
            loader={props.loader}
            template={entry}
            glyph={typeOf(entry.outputType)?.icon ?? "palette"}
            system={props.system}
            selected={false}
            caption={typeOf(entry.outputType)?.title ?? ""}
            onSelect={() => props.onUseTemplate(entry.outputType, entry.id)}
          />
        ))}
      </div>
    </div>
  );
}
