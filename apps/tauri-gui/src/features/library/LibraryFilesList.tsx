/** The files of a listing as rows — in one list, or under the chat each belongs to — with its empty states. */

import type { JSX } from "react";
import type { ProjectFilesActions } from "../../app/use-project-files-actions.js";
import { canOpenOutsideApp } from "../../domain/canvas-renderer.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PanelGroupLabel } from "../../ui/primitives/PanelList.js";
import { iconSizes, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { LibraryFileRow } from "./LibraryFileRow.js";
import {
  chatForEntry,
  groupLibraryByChat,
  libraryEntryKey,
  libraryOpenPlan,
  libraryMetaLine,
  type LibraryContext,
  type LibraryEntry,
  type LibraryProject,
  type LibraryScope,
  type ProjectFilesKind
} from "./library-model.js";

export interface LibraryFilesListProps {
  mode: ThemeMode;
  entries: readonly LibraryEntry[];
  visible: readonly LibraryEntry[];
  projects: readonly LibraryProject[];
  titles: ReadonlyMap<string, string>;
  scope: LibraryScope;
  kind: ProjectFilesKind;
  query: string;
  grouped: boolean;
  context: LibraryContext;
  files: ProjectFilesActions;
  projectName: (entry: LibraryEntry) => string | null;
  /** Projects that are the chats-without-a-project space: their files are saved to the Library. */
  sharedProjectIds?: ReadonlySet<string> | undefined;
  onOpen: (entry: LibraryEntry) => void;
  onGoToChat: (entry: LibraryEntry) => void;
  onReveal?: ((absolutePath: string) => void) | undefined;
  revealLabel?: string | undefined;
  /** The Open in Design action of an entry the runtime lists as openable. */
  onDesign?: ((entry: LibraryEntry) => (() => void) | undefined) | undefined;
  onDelete: (entry: LibraryEntry, sessionId: string) => void;
}

function Empty(props: LibraryFilesListProps): JSX.Element {
  const { mode, entries, query, kind } = props;
  if (entries.length === 0) {
    return (
      <EmptyState mode={mode} glyph="books" title={uiText("library.emptyTitle")}>
        {uiText("library.emptyText")}
      </EmptyState>
    );
  }
  if (query.trim()) {
    return (
      <EmptyState mode={mode} glyph="magnifying-glass" title={uiText("library.noMatches")}>
        {uiText("library.noMatch", { query: query.trim() })}
      </EmptyState>
    );
  }
  if (kind === "kept") {
    return (
      <EmptyState mode={mode} glyph="bookmark-simple" title={uiText("library.nothingKept")}>
        {uiText("library.nothingKeptText")}
      </EmptyState>
    );
  }
  return (
    <EmptyState mode={mode} glyph="magnifying-glass">
      {uiText("library.noKind")}
    </EmptyState>
  );
}

export function LibraryFilesList(props: LibraryFilesListProps): JSX.Element {
  const { mode, entries, visible, files, context } = props;
  const palette = paletteFor(mode);
  const showsProject = props.scope === "all";
  if (visible.length === 0) return <Empty {...props} />;

  const row = (entry: LibraryEntry, index: number): JSX.Element => {
    const plan = libraryOpenPlan(entry, [...entries], context);
    const onReveal = props.onReveal;
    // "Open" on a file the system must not launch only shows its folder: say so, once.
    const onlyReveals = plan.kind === "system" && !canOpenOutsideApp(entry.path);
    const openLabel =
      plan.kind !== "system" ? uiText("library.openInCanvas") : uiText("library.open");
    return (
      <LibraryFileRow
        key={libraryEntryKey(entry)}
        mode={mode}
        entry={entry}
        meta={libraryMetaLine(entry, props.titles, showsProject ? props.projectName(entry) : null)}
        loose={props.sharedProjectIds?.has(entry.projectId) === true}
        separated={index > 0}
        busy={files.pending !== null}
        removalChat={chatForEntry(entry, [...entries], context)}
        openLabel={
          onlyReveals ? (props.revealLabel ?? uiText("inspector.artifact.reveal")) : openLabel
        }
        onOpen={() => props.onOpen(entry)}
        onKeep={() => files.onKeep(entry)}
        onKeepAndContext={() => files.onKeepAndContext(entry)}
        onSetInContext={(inContext) => files.onSetInContext(entry, inContext)}
        onDelete={(sessionId) => props.onDelete(entry, sessionId)}
        onGoToChat={entry.sessionId ? () => props.onGoToChat(entry) : undefined}
        onReveal={onReveal && !onlyReveals ? () => onReveal(entry.absolutePath) : undefined}
        revealLabel={props.revealLabel}
        onOpenInDesign={entry.canOpenInDesign ? props.onDesign?.(entry) : undefined}
      />
    );
  };
  const frame = (children: JSX.Element[]): JSX.Element => (
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.cluster,
        overflow: "hidden"
      }}
    >
      {children}
    </ul>
  );
  const groups = props.grouped ? groupLibraryByChat(visible, props.titles) : null;
  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      {groups
        ? groups.map((group) => (
            <section
              key={group.sessionId ?? ""}
              aria-label={group.title}
              style={{ display: "grid", gap: 8 }}
            >
              <PanelGroupLabel
                mode={mode}
                title={group.title}
                count={group.entries.length.toLocaleString(formatLocale)}
              />
              {frame(group.entries.map(row))}
            </section>
          ))
        : frame(visible.map(row))}
      {visible.some((entry) => entry.area === "session") ? (
        <p
          style={{
            margin: 0,
            display: "flex",
            alignItems: "center",
            gap: 8,
            ...sizeStyle("caption"),
            color: palette.inkMuted
          }}
        >
          <PhosphorGlyph id="info" size={iconSizes.control} />
          {uiText("library.hint")}
        </p>
      ) : null}
    </div>
  );
}
