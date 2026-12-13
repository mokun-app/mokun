/**
 * Inspector Overview (Chat and Code) — Swift `ChatOverviewPanel`: a table of contents of the
 * session: Plan, Files, the project library and Sources as flat collapsible sections with a count in the header (an empty one is
 * left out). An empty chat gets a hero card. Removing a library entry always asks first; so does
 * Open in Design, which picks the design's project.
 *
 * Selecting a tile drills into its `ArtifactDetail` behind an "‹ Overview" back row; HTML also
 * opens in the Canvas. The drill-in is the inspector store's artifact selection, so anything that
 * selects a deliverable (the Canvas open path) reveals it here too.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import {
  isChatFileRef,
  sessionArtifacts,
  type ArtifactEntry
} from "../../application/artifact-catalog.js";
import { canOpenInCanvas } from "../../domain/canvas-renderer.js";
import type { TodoItemView } from "../../domain/todo.js";
import { basename } from "../../domain/workspace-path.js";
import { useOpenInDesignTarget, type OpenInDesignPort } from "../chat/OpenInDesignPanel.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { ArtifactDetailActions } from "./ArtifactDetail.js";
import { OverviewDetail, RemoveLibraryDialog } from "./ChatOverviewDetail.js";
import { FilterField, type TileGridActions } from "./ChatOverviewFiles.js";
import { OverviewEmptyHero } from "./ChatOverviewParts.js";
import { PanelStack } from "../../ui/primitives/PanelList.js";
import { overviewSectionBody, overviewSectionTitle } from "./ChatOverviewBodies.js";
import { OverviewSection } from "./ChatOverviewSections.js";
import { OVERVIEW_FILTER_THRESHOLD, type OverviewSource } from "./chat-overview-model.js";
import { overviewSectionHeadings } from "./overview-sections.js";
import { useOverviewSections } from "./use-overview-sections.js";

export interface ChatOverviewPanelProps extends ArtifactDetailActions {
  mode: ThemeMode;
  artifacts: ArtifactEntry[];
  todos: TodoItemView[];
  /** The run is live (effective todo status). */
  generating: boolean;
  sources: OverviewSource[];
  /** Drilled-in file (inspector store selection); null shows the overview. */
  selectedPath: string | null;
  onSelect: (path: string | null) => void;
  /** The overview is on screen for this catalog (clears the unread dot). */
  onViewed?: (() => void) | undefined;
  /** Offers Open in Design on the pages the runtime lists as openable. */
  openInDesign?: OpenInDesignPort | undefined;
}

/** The tile grid's callbacks; Open in Design only where the runtime lists the page as openable. */
function tileGridActions(
  detail: ArtifactDetailActions,
  onActivate: (entry: ArtifactEntry) => void,
  offerDesign: ReturnType<typeof useOpenInDesignTarget>["offer"],
  canOpenInDesign: boolean
): TileGridActions {
  const { sessionId } = detail;
  return {
    canvasPath: detail.canvasPath ?? null,
    sessionId,
    loader: detail.loader,
    onActivate,
    onOpen: detail.onOpen,
    onReveal: detail.onReveal,
    revealLabel: detail.revealLabel,
    onPromote: detail.onPromote,
    onOpenInDesign:
      canOpenInDesign && sessionId
        ? (entry: ArtifactEntry) =>
            offerDesign({ sessionId, ref: entry.path, pageName: basename(entry.path) })
        : undefined,
    onRemoveFromLibrary: detail.onRemoveFromLibrary
  };
}

/** The overview is on screen for this catalog: the unread dot clears. */
function useViewed(onViewed: (() => void) | undefined, catalog: ArtifactEntry[]): void {
  const viewed = useRef(onViewed);
  viewed.current = onViewed;
  useEffect(() => {
    viewed.current?.();
  }, [catalog]);
}

export function ChatOverviewPanel({
  mode,
  artifacts,
  todos,
  generating,
  sources,
  selectedPath,
  onSelect,
  onViewed,
  openInDesign,
  onRemoveFromLibrary,
  ...shared
}: ChatOverviewPanelProps): JSX.Element {
  const [query, setQuery] = useState("");
  const [showAllSources, setShowAllSources] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<ArtifactEntry | null>(null);
  const design = useOpenInDesignTarget(mode, openInDesign);
  const sections = useOverviewSections(shared.sessionId ?? null);
  const selected = artifacts.find((entry) => entry.path === selectedPath) ?? null;
  const detail = {
    ...shared,
    ...(onRemoveFromLibrary
      ? {
          onRemoveFromLibrary: (path: string) =>
            setConfirmRemove(artifacts.find((entry) => entry.path === path) ?? null)
        }
      : {})
  };

  useViewed(onViewed, artifacts);

  useEffect(() => {
    setQuery("");
    setShowAllSources(false);
    setConfirmRemove(null);
    design.close();
  }, [detail.sessionId]);

  const activate = (entry: ArtifactEntry): void => {
    // Whatever the Canvas renders opens there — uploads included (Swift parity).
    if (canOpenInCanvas(entry.path) && isChatFileRef(entry.path)) {
      detail.onOpenCanvas?.(entry.path);
    }
    onSelect(entry.path);
  };

  const removeDialog =
    confirmRemove && onRemoveFromLibrary ? (
      <RemoveLibraryDialog
        mode={mode}
        name={confirmRemove.displayName}
        onCancel={() => setConfirmRemove(null)}
        onConfirm={() => {
          setConfirmRemove(null);
          onRemoveFromLibrary(confirmRemove.path);
        }}
      />
    ) : null;

  if (selected) {
    return (
      <>
        <OverviewDetail mode={mode} entry={selected} onBack={() => onSelect(null)} {...detail} />
        {removeDialog}
      </>
    );
  }

  const chatFiles = sessionArtifacts(artifacts);
  const headings = overviewSectionHeadings({
    planSteps: todos.length,
    files: chatFiles.length,
    library: artifacts.length - chatFiles.length,
    sources: sources.length
  });
  const filter =
    artifacts.length > OVERVIEW_FILTER_THRESHOLD ? (
      <FilterField mode={mode} value={query} onChange={setQuery} />
    ) : null;
  const tileActions = tileGridActions(detail, activate, design.offer, Boolean(openInDesign));
  const bodyContext = {
    mode,
    todos,
    generating,
    chatFiles,
    artifacts,
    sources,
    query,
    filter,
    tileActions,
    showAllSources,
    onToggleSources: () => setShowAllSources((value) => !value)
  };
  return (
    <div
      className="cx-fade-in"
      style={{
        display: "flex",
        flexDirection: "column",
        padding: "8px 14px 16px",
        boxSizing: "border-box"
      }}
    >
      <PanelStack mode={mode}>
        {headings.map(({ id, count }) => (
          <OverviewSection
            key={id}
            mode={mode}
            title={overviewSectionTitle(id)}
            count={count}
            open={sections.isOpen(id)}
            onToggle={() => sections.toggle(id)}
          >
            {overviewSectionBody(id, bodyContext)}
          </OverviewSection>
        ))}
      </PanelStack>
      {headings.length === 0 ? <OverviewEmptyHero mode={mode} /> : null}
      {removeDialog}
      {design.dialog}
    </div>
  );
}
