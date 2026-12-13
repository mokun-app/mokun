/**
 * Archive — a destination page (the sidebar list's last row): the archived
 * chats of every project, newest archive first (runtime `searchEverything`,
 * scope "archived"). A "Search archive" button opens the palette on that
 * scope, project chips narrow the list client-side, a row opens its chat
 * through the palette's routing, Restore acts on one chat and — with the
 * checkboxes — a bulk bar on several (Delete asks first: it is permanent).
 * `app/use-archive-commands.ts` owns the IO; `archive-page-model.ts` the logic.
 */

import { chatDisplayTitle } from "../../application/session-title.js";
import { useEffect, useState, type JSX, type ReactNode } from "react";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { DestinationPage } from "../shell/DestinationPage.js";
import { SidebarListSkeleton } from "./SidebarListSkeleton.js";
import { ArchivedProjectRows, type ArchivedProjects } from "./ArchivedProjectRows.js";
import type { SearchHit } from "../search/search-palette-model.js";
import {
  activeProjectFilter,
  archivedDateLabel,
  chatId,
  filterByProject,
  projectChips,
  pruneSelection,
  selectedChats,
  toggleSelected
} from "./archive-page-model.js";

export interface ArchivePageProps {
  mode: ThemeMode;
  /** Null until the first answer arrives. */
  chats: readonly SearchHit[] | null;
  loading: boolean;
  error: string | null;
  /** "⌘K" / "Ctrl+K" beside "Search archive". */
  shortcutLabel: string;
  onRetry: () => void;
  onOpen: (hit: SearchHit) => void;
  onRestore: (hits: readonly SearchHit[]) => Promise<void>;
  onDelete: (hits: readonly SearchHit[]) => Promise<void>;
  /** Opens the palette on the archive scope. */
  onSearch: () => void;
  /** The archived projects, listed above the chats; absent: none. */
  projects?: ArchivedProjects | undefined;
}

/** A block of the page: its title shows only where the page has more than one. */
function PageSection({
  mode,
  title,
  showsTitle,
  children
}: {
  mode: ThemeMode;
  title: string;
  showsTitle: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <section aria-label={title} style={{ display: "grid", gap: 12 }}>
      {showsTitle ? (
        <h2
          style={{
            margin: 0,
            ...sizeStyle("body", "semibold"),
            color: paletteFor(mode).ink
          }}
        >
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

function ProjectChips({
  mode,
  chats,
  active,
  onSelect
}: {
  mode: ThemeMode;
  chats: readonly SearchHit[];
  active: string | null;
  onSelect: (projectId: string | null) => void;
}): JSX.Element | null {
  const chips = projectChips(chats);
  if (chips.length === 0) return null;
  return (
    <div
      role="radiogroup"
      aria-label={uiText("archive.projectFilter")}
      style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
    >
      <Chip mode={mode} radio selected={active === null} onClick={() => onSelect(null)}>
        {uiText("archive.allProjects")}
      </Chip>
      {chips.map((chip) => (
        <Chip
          key={chip.id}
          mode={mode}
          radio
          selected={active === chip.id}
          onClick={() => onSelect(chip.id)}
        >
          {chip.name}
        </Chip>
      ))}
    </div>
  );
}

function ArchiveRow({
  mode,
  hit,
  selected,
  busy,
  onToggle,
  onOpen,
  onRestore
}: {
  mode: ThemeMode;
  hit: SearchHit;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onRestore: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const title = chatDisplayTitle(hit.title);
  return (
    <li
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        minHeight: 44,
        padding: "0 8px",
        borderRadius: radii.control,
        background: selected ? withAlpha(palette.accent, 0.1) : undefined
      }}
    >
      <input
        type="checkbox"
        className="cx-checkbox"
        checked={selected}
        aria-label={uiText("archive.select", { title })}
        onChange={onToggle}
      />
      <button
        type="button"
        onClick={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 2,
          minHeight: 44,
          textAlign: "start"
        }}
      >
        <span
          style={{
            ...sizeStyle("bodySmall", "medium"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {title}
        </span>
        <span
          style={{
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {[hit.projectName, archivedDateLabel(hit)].filter(Boolean).join(" · ")}
        </span>
      </button>
      <Button
        mode={mode}
        variant="secondary"
        size="compact"
        disabled={busy}
        onClick={onRestore}
        aria-label={`${uiText("archive.restore")}: ${title}`}
      >
        {uiText("archive.restore")}
      </Button>
    </li>
  );
}

function BulkBar({
  mode,
  count,
  busy,
  onRestore,
  onDelete
}: {
  mode: ThemeMode;
  count: number;
  busy: boolean;
  onRestore: () => void;
  onDelete: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    // Always laid out: a bar that appears on the first pick would push every row down.
    <div
      role="toolbar"
      aria-label={uiText("archive.bulkLabel")}
      aria-hidden={count === 0 || undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 8px",
        opacity: count > 0 ? 1 : 0,
        pointerEvents: count > 0 ? "auto" : "none"
      }}
    >
      <span style={{ flex: 1, ...sizeStyle("bodySmall", "medium"), color: palette.ink }}>
        {uiText("archive.selected", { count })}
      </span>
      <Button
        mode={mode}
        variant="secondary"
        size="compact"
        disabled={busy || count === 0}
        onClick={onRestore}
      >
        {uiText("archive.restore")}
      </Button>
      <Button
        mode={mode}
        variant="secondary"
        size="compact"
        disabled={busy || count === 0}
        onClick={onDelete}
      >
        {uiText("archive.delete")}
      </Button>
    </div>
  );
}

export function ArchivePage(props: ArchivePageProps): JSX.Element {
  const { mode, chats, projects, onRestore, onDelete } = props;
  const palette = paletteFor(mode);
  const [project, setProject] = useState<string | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const all = chats ?? [];
  const activeProject = activeProjectFilter(all, project);
  const visible = filterByProject(all, activeProject);
  const chosen = selectedChats(all, selection);
  const hasProjects = (projects?.items.length ?? 0) > 0;
  // With archived projects and no archived chat the page is the projects alone.
  const showsChats = !hasProjects || chats === null || all.length > 0;

  // A chat that left the listing (restored, deleted elsewhere) leaves the selection.
  useEffect(() => setSelection((current) => pruneSelection(current, all)), [chats]);

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <DestinationPage
      mode={mode}
      title={uiText("archive.title")}
      actions={
        <Button mode={mode} variant="secondary" size="medium" onClick={props.onSearch}>
          <PhosphorGlyph id="magnifying-glass" size={iconSizes.inline} />
          {uiText("archive.searchButton")}
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {props.shortcutLabel}
          </span>
        </Button>
      }
    >
      {projects && projects.items.length > 0 ? (
        <PageSection mode={mode} title={uiText("chatTree.projects")} showsTitle={showsChats}>
          <ArchivedProjectRows mode={mode} projects={projects} />
        </PageSection>
      ) : null}
      {showsChats ? (
        <PageSection mode={mode} title={uiText("chatTree.chats")} showsTitle={hasProjects}>
          {chats === null ? (
            props.error !== null && !props.loading ? (
              <EmptyState
                mode={mode}
                role="alert"
                glyph="warning"
                title={uiText("archive.loadFailed")}
                text={props.error}
                action={
                  <Button mode={mode} size="compact" onClick={props.onRetry}>
                    {uiText("archive.retry")}
                  </Button>
                }
              />
            ) : (
              <SidebarListSkeleton mode={mode} rows={4} label={uiText("archive.loading")} />
            )
          ) : all.length === 0 ? (
            <EmptyState mode={mode} glyph="archive" title={uiText("archive.emptyTitle")} />
          ) : (
            <>
              <ProjectChips mode={mode} chats={all} active={activeProject} onSelect={setProject} />
              <BulkBar
                mode={mode}
                count={chosen.length}
                busy={busy}
                onRestore={() => void run(() => onRestore(chosen))}
                onDelete={() => setConfirmDelete(true)}
              />
              <ul
                aria-label={uiText("archive.list")}
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2
                }}
              >
                {visible.map((hit) => (
                  <ArchiveRow
                    key={chatId(hit)}
                    mode={mode}
                    hit={hit}
                    selected={selection.has(chatId(hit))}
                    busy={busy}
                    onToggle={() => setSelection((current) => toggleSelected(current, chatId(hit)))}
                    onOpen={() => props.onOpen(hit)}
                    onRestore={() => void run(() => onRestore([hit]))}
                  />
                ))}
              </ul>
            </>
          )}
        </PageSection>
      ) : null}
      {confirmDelete ? (
        <AlertDialog
          mode={mode}
          title={uiText("archive.deleteTitle", { count: chosen.length })}
          message={uiText("archive.deleteMessage")}
          onDismiss={() => setConfirmDelete(false)}
          actions={[
            {
              label: uiText("archive.cancel"),
              role: "cancel",
              onSelect: () => setConfirmDelete(false)
            },
            {
              label: uiText("archive.deleteConfirm"),
              role: "destructive",
              actionId: "session.delete",
              onSelect: () => {
                setConfirmDelete(false);
                void run(() => onDelete(chosen));
              }
            }
          ]}
        />
      ) : null}
    </DestinationPage>
  );
}
