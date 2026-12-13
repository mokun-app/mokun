/**
 * The files of a project as one list (Swift `LibraryPage` + `LibraryFileList`): a file a chat made
 * shows "Save to project", which moves it into the project; a saved file shows "In project"; "Always in context" lets
 * every chat know it. The Library page lists every project (a Project column), a project's home its
 * own, and the home adds files by picker or drop and shows the recently-deleted store. The runtime
 * owns the listing and its order; `use-library-commands.ts` the IO.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import type { ProjectFilesActions } from "../../app/use-project-files-actions.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  useOpenInDesignTarget,
  type OpenInDesignPort,
  type OpenInDesignTarget
} from "../chat/OpenInDesignPanel.js";
import { useChatFileDrop } from "../chat/use-chat-file-drop.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { DestinationPage } from "../shell/DestinationPage.js";
import { LibraryDeletedList } from "./LibraryDeletedList.js";
import { LibraryFilesList } from "./LibraryFilesList.js";
import { LibraryFilterBar, LibraryQuietRow } from "./LibraryFilterBar.js";
import {
  filterLibrary,
  libraryChatTitles,
  libraryFileName,
  libraryFilters,
  libraryProjectName,
  type LibraryContext,
  type LibraryEntry,
  type LibraryFilter,
  type LibraryListing,
  type ProjectFilesKind
} from "./library-model.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { LibraryNotLoaded } from "./LibraryNotLoaded.js";
import { LibraryProjectChips } from "./LibraryProjectChips.js";
import {
  libraryInProject,
  libraryProjectChips,
  type LibraryProjectFilter
} from "./library-projects.js";

export interface LibraryPageProps {
  mode: ThemeMode;
  /** Null until the first answer arrives. */
  listing: LibraryListing | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** Displayed chat + the project it belongs to (Canvas / removal addressing). */
  context: LibraryContext;
  loader: ArtifactPreviewLoader | null;
  /** Canvas beside the chat, another chat's Canvas, or the system opener (`libraryOpenPlan`). */
  onOpen: (entry: LibraryEntry) => void;
  onGoToChat: (entry: LibraryEntry) => void;
  /** The chats-without-a-project projects: a file there is saved to the Library, not to a project. */
  sharedProjectIds?: ReadonlySet<string> | undefined;
  /** What a file does: Save to project, In context, Delete, the deleted store, adding files. */
  files: ProjectFilesActions;
  onReveal?: ((absolutePath: string) => void) | undefined;
  revealLabel?: string | undefined;
  /** The all-projects page only: the project chips and the project the list is narrowed to. */
  projectFilter?: LibraryProjectFilter | undefined;
  /** Offers Open in Design on the pages the runtime lists as openable. */
  openInDesign?: OpenInDesignPort | undefined;
}

/** The page a library row opens in Design: its owning chat and ref. */
function designTargetOf(entry: LibraryEntry): OpenInDesignTarget | null {
  return entry.sessionId
    ? { sessionId: entry.sessionId, ref: entry.path, pageName: libraryFileName(entry) }
    : null;
}

/** A row's "Open in Design" action: offers the row's page, or nothing for a file no chat owns. */
function designOpener(
  offer: (target: OpenInDesignTarget) => void
): (entry: LibraryEntry) => (() => void) | undefined {
  return (entry) => {
    const target = designTargetOf(entry);
    return target ? () => offer(target) : undefined;
  };
}

/** The listing failed to refresh: its error and a retry, above the list it still shows. */
function LibraryErrorRow(props: {
  mode: ThemeMode;
  error: string;
  onRetry: () => void;
}): JSX.Element {
  return (
    <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ ...sizeStyle("caption"), color: paletteFor(props.mode).danger }}>
        {props.error}
      </span>
      <Button mode={props.mode} size="compact" onClick={props.onRetry}>
        {uiText("library.retry")}
      </Button>
    </div>
  );
}

/** The confirm of "Delete": it is the project's only copy, so it says who loses it and how to bring it back. */
function KeptFileDeleteDialog(props: {
  mode: ThemeMode;
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={props.mode}
      title={uiText("library.deleteTitle", { name: props.name })}
      message={uiText("library.deleteMessage")}
      onDismiss={props.onCancel}
      actions={[
        { label: uiText("library.cancel"), role: "cancel", onSelect: props.onCancel },
        {
          label: uiText("library.delete"),
          role: "destructive",
          actionId: "library.remove",
          onSelect: props.onConfirm
        }
      ]}
    />
  );
}

/** Over the list while files are dragged in from the OS. */
function DropOverlay({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: `2px dashed ${palette.accentFill}`,
        borderRadius: radii.panel,
        background: palette.panelBackground,
        opacity: 0.92,
        color: palette.accent,
        ...sizeStyle("body", "semibold")
      }}
    >
      {uiText("library.dropToAdd")}
    </div>
  );
}

/** The listing of a library — its filters, list, deleted store and confirm — without a page around it. */
export function LibraryBody(props: LibraryPageProps & { allCountInTab?: boolean }): JSX.Element {
  const { mode, listing, openInDesign, files } = props;
  const palette = paletteFor(mode);
  const [kind, setKind] = useState<ProjectFilesKind>("all");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [query, setQuery] = useState("");
  const [grouped, setGrouped] = useState(false);
  const [showsDeleted, setShowsDeleted] = useState(false);
  const [deletion, setDeletion] = useState<{ entry: LibraryEntry; sessionId: string } | null>(null);
  const design = useOpenInDesignTarget(mode, openInDesign);
  const dropRef = useRef<HTMLDivElement>(null);
  const drop = useChatFileDrop(dropRef, files.onDropGrants !== undefined, {
    onFiles: () => undefined,
    onReject: () => undefined,
    ...(files.onDropGrants ? { onGrants: files.onDropGrants } : {})
  });

  const allEntries = listing?.entries ?? [];
  const projects = listing?.projects ?? [];
  // A selected project the listing no longer has narrows nothing (it would hide every file).
  const chosen = props.projectFilter?.selected ?? null;
  const selected = projects.some((project) => project.id === chosen) ? chosen : null;
  const chips = props.projectFilter ? libraryProjectChips(allEntries, projects, selected) : [];
  // Kind counts, the type menu and the list follow the selected project; the chips do not.
  const entries = libraryInProject(allEntries, selected);
  const titles = libraryChatTitles(allEntries);
  const filters = libraryFilters(entries);
  const activeFilter = filters.includes(filter) ? filter : "all";
  const visible = filterLibrary(entries, activeFilter, query, projects, kind);
  const deletedShown = showsDeleted && files.deleted.length > 0;
  // An emptied store goes back to the files; the next delete lists them, not the store.
  const deletedCount = files.deleted.length;
  useEffect(() => {
    if (deletedCount === 0) setShowsDeleted(false);
  }, [deletedCount]);

  return (
    <div ref={dropRef} style={{ display: "grid", gap: 16, position: "relative" }}>
      {listing === null ? (
        <LibraryNotLoaded
          mode={mode}
          error={props.error}
          loading={props.loading}
          onRetry={props.onRetry}
        />
      ) : (
        <>
          <LibraryFilterBar
            mode={mode}
            entries={entries}
            filters={filters}
            filter={activeFilter}
            kind={kind}
            query={query}
            showsDeleted={deletedShown}
            adding={files.adding}
            allCountInTab={props.allCountInTab === true}
            onKind={setKind}
            onFilter={setFilter}
            onQuery={setQuery}
            onAddFiles={files.onAddFiles}
          />
          {props.projectFilter ? (
            <LibraryProjectChips
              mode={mode}
              chips={chips}
              filter={props.projectFilter}
              sharedProjectIds={props.sharedProjectIds}
            />
          ) : null}
          {props.error !== null ? (
            <LibraryErrorRow mode={mode} error={props.error} onRetry={props.onRetry} />
          ) : null}
          {files.differingCopies > 0 ? (
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("library.differing", {
                count: files.differingCopies,
                formatted: files.differingCopies.toLocaleString(formatLocale)
              })}
            </span>
          ) : null}
          {deletedShown ? (
            <LibraryDeletedList
              mode={mode}
              files={files.deleted}
              chatTitles={titles}
              busy={files.pending !== null}
              onRestore={files.onRestore}
              onPurge={files.onPurge}
            />
          ) : (
            <LibraryFilesList
              mode={mode}
              entries={entries}
              visible={visible}
              projects={projects}
              titles={titles}
              scope={listing.scope}
              kind={kind}
              query={query}
              grouped={grouped}
              context={props.context}
              files={files}
              projectName={(entry) => libraryProjectName(entry, projects)}
              sharedProjectIds={props.sharedProjectIds}
              onOpen={props.onOpen}
              onGoToChat={props.onGoToChat}
              onReveal={props.onReveal}
              revealLabel={props.revealLabel}
              onDesign={openInDesign ? designOpener(design.offer) : undefined}
              onDelete={(entry, sessionId) => setDeletion({ entry, sessionId })}
            />
          )}
          <LibraryQuietRow
            mode={mode}
            grouped={grouped}
            deletedCount={files.deleted.length}
            showsDeleted={deletedShown}
            onGrouped={setGrouped}
            onToggleDeleted={() => setShowsDeleted((shown) => !shown)}
          />
          {listing.truncated && !deletedShown ? (
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("library.truncated", {
                count: entries.length,
                formatted: entries.length.toLocaleString(formatLocale)
              })}
            </span>
          ) : null}
        </>
      )}
      {drop.dragActive ? <DropOverlay mode={mode} /> : null}
      {deletion ? (
        <KeptFileDeleteDialog
          mode={mode}
          name={libraryFileName(deletion.entry)}
          onCancel={() => setDeletion(null)}
          onConfirm={() => {
            const { entry, sessionId } = deletion;
            setDeletion(null);
            void files.onDelete(entry, sessionId);
          }}
        />
      ) : null}
      {design.dialog}
    </div>
  );
}

export function LibraryPage(props: LibraryPageProps): JSX.Element {
  return (
    <DestinationPage mode={props.mode} title={uiText("library.title")}>
      <LibraryBody {...props} />
    </DestinationPage>
  );
}
