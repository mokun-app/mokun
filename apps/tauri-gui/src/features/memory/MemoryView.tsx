/**
 * Memory management — layout replica of `MemoryView.swift` + `MemoryViewRows.swift`: the toolbar (search,
 * add, menu), one filter chip per category, and the memories in one card per date group. A search shows its
 * matches in one card in the runtime's order. Edit and add happen inline; delete and clear-all ask first in
 * a modal alert. Reads and paging live in `use-memory-list`, toolbar, chips and rows in `MemoryHeader`,
 * `MemoryFilterBar` and `MemoryViewRows`, pure helpers in `memory-model.ts`.
 */

import type { JSX } from "react";
import { useLayoutEffect, useState } from "react";
import {
  paletteFor,
  headerMetrics,
  withAlpha,
  type ThemeMode,
  radii
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsCard, SettingsSectionHeader } from "../../ui/primitives/SettingsPaneCard.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { EditForm, MemoryRow } from "./MemoryViewRows.js";
import { MemoryHeader } from "./MemoryHeader.js";
import { MemoryFilterBar } from "./MemoryFilterBar.js";
import { useMemoryList, type MemoryList } from "./use-memory-list.js";
import {
  memoryCategoryCounts,
  memorySections,
  type MemoryActions,
  type MemoryDraft,
  type MemoryEntry
} from "./memory-model.js";

/** Below this list width a row's title stands over its text (Swift `MemoryListMetrics`). @provenance design */
const STACKED_BELOW = 560;
const PAGE_INSET = headerMetrics.pageInset;

export {
  MEMORY_SEARCH_DEBOUNCE_MS,
  memoryCategoryColor,
  memoryCategoryCounts,
  readMemoryByCategory,
  readMemoryEntry,
  type MemoryActions,
  type MemoryEntry
} from "./memory-model.js";

export interface MemoryViewProps {
  mode: ThemeMode;
  actions: MemoryActions;
  /**
   * Runtime `memoryEnabled`: false in the Mokun Chat space until its memory
   * opt-in is on (projects always have memory). Turning it on loads the list.
   */
  memoryEnabled?: boolean;
}

function deleteRequest(entry: MemoryEntry, onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "memory.delete",
    title: uiText("memory.row.deleteConfirmTitle"),
    message: uiText("memory.row.deleteConfirmMessage", {
      topic: entry.topic || uiText("memory.row.untitled")
    }),
    confirmLabel: uiText("memory.row.deleteConfirmButton"),
    onConfirm
  };
}

function clearAllRequest(onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "memory.clearAll",
    title: uiText("memory.header.clearConfirmTitle"),
    message: uiText("memory.header.clearConfirmMessage"),
    confirmLabel: uiText("memory.header.clearConfirmButton"),
    onConfirm
  };
}

/** The memory writes of the view: each one re-reads the list, a failed one says so. */
function useMemoryWrites(actions: MemoryActions, list: MemoryList) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  return {
    editingId,
    setEditingId,
    adding,
    setAdding,
    deletingId,
    add: (fields: MemoryDraft): void => {
      void actions
        .add(fields)
        .catch(() => false)
        .then((ok) => {
          if (!ok) return list.setError(uiText("memory.row.saveFailed"));
          setAdding(false);
          list.reload();
        });
    },
    save: (entry: MemoryEntry, fields: MemoryDraft): void => {
      void actions
        .save(entry.id, fields)
        .catch(() => false)
        .then((ok) => {
          if (!ok) return list.setError(uiText("memory.row.saveFailed"));
          setEditingId(null);
          list.reload();
        });
    },
    remove: (id: string): void => {
      setDeletingId(id);
      void actions
        .remove(id)
        .catch(() => false)
        .then((ok) => (ok ? list.reload() : list.setError(uiText("app.errors.remove"))))
        .finally(() => setDeletingId(null));
    },
    exportMarkdown: (): void => {
      void actions
        .exportMarkdown()
        .catch(() => false)
        .then((ok) => list.setError(ok ? null : uiText("memory.header.exportFailed")));
    },
    clearAll: (): void => {
      void actions.clearAll().then(list.reload, (cause: unknown) => {
        list.setError(unknownErrorMessage(cause, uiText("app.errors.clear")));
      });
    }
  };
}

export function MemoryView({ mode, actions, memoryEnabled = true }: MemoryViewProps): JSX.Element {
  const list = useMemoryList(actions, !memoryEnabled);
  const writes = useMemoryWrites(actions, list);
  const confirm = useConfirmAlert(mode);
  const { memories, byCategory, total } = list.loaded;
  if (!memoryEnabled) {
    return (
      <EmptyState
        mode={mode}
        glyph="brain"
        title={uiText("memory.view.offTitle")}
        text={uiText("memory.view.offText")}
      />
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: `8px ${PAGE_INSET}px 4px`,
          flexShrink: 0
        }}
      >
        <MemoryHeader
          mode={mode}
          query={list.query}
          onQueryChange={list.setQuery}
          empty={total === 0}
          loading={list.loading}
          loadStats={actions.stats}
          onAdd={() => writes.setAdding(true)}
          onExport={writes.exportMarkdown}
          onRefresh={list.reload}
          onClear={() => confirm.ask(clearAllRequest(writes.clearAll))}
        />
        <MemoryFilterBar
          mode={mode}
          counts={memoryCategoryCounts(memories, byCategory, list.category)}
          selected={list.category}
          onSelect={list.selectCategory}
        />
      </div>

      {list.error ? (
        <InlineError mode={mode} size="body" margin={`8px ${PAGE_INSET}px`}>
          {list.error}
        </InlineError>
      ) : null}

      {writes.adding ? (
        <div style={{ padding: `12px ${PAGE_INSET}px 0`, flexShrink: 0 }}>
          <SettingsCard mode={mode}>
            <EditForm mode={mode} onCancel={() => writes.setAdding(false)} onSave={writes.add} />
          </SettingsCard>
        </div>
      ) : null}

      <MemoryListArea
        mode={mode}
        list={list}
        writes={writes}
        onDelete={(entry) => confirm.ask(deleteRequest(entry, () => writes.remove(entry.id)))}
      />
      {confirm.element}
    </div>
  );
}

interface MemoryListAreaProps {
  mode: ThemeMode;
  list: MemoryList;
  writes: ReturnType<typeof useMemoryWrites>;
  onDelete: (entry: MemoryEntry) => void;
}

/** The list (Swift `listArea`): a skeleton while nothing is there yet, the empty state, or the sections. */
function MemoryListArea({ mode, list, writes, onDelete }: MemoryListAreaProps): JSX.Element | null {
  const { memories, search } = list.loaded;
  const visible = list.category
    ? memories.filter((entry) => entry.category === list.category)
    : memories;
  if (visible.length === 0) {
    if (list.loading) return <MemorySkeleton mode={mode} />;
    // The add form stands where the empty state would.
    if (writes.adding) return null;
    return <MemoryEmpty mode={mode} filtered={Boolean(list.query || list.category)} />;
  }
  return (
    <MemorySections
      mode={mode}
      list={list}
      writes={writes}
      onDelete={onDelete}
      sections={memorySections(visible, search.length > 0)}
    />
  );
}

function MemorySections({
  mode,
  list,
  writes,
  onDelete,
  sections
}: MemoryListAreaProps & { sections: ReturnType<typeof memorySections> }): JSX.Element {
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const [ref, width] = useElementWidth<HTMLDivElement>();
  // Another search or category is another list: it starts at its top.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [ref, list.loaded.search, list.category]);
  const toggle = (id: string): void =>
    setOpenIds((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const row = (entry: MemoryEntry): JSX.Element =>
    writes.editingId === entry.id ? (
      <EditForm
        key={entry.id}
        mode={mode}
        entry={entry}
        onCancel={() => writes.setEditingId(null)}
        onSave={(fields) => writes.save(entry, fields)}
      />
    ) : (
      <MemoryRow
        key={entry.id}
        mode={mode}
        entry={entry}
        open={openIds.has(entry.id)}
        stacked={width !== null && width < STACKED_BELOW}
        isDeleting={writes.deletingId === entry.id}
        onToggle={() => toggle(entry.id)}
        onEdit={() => writes.setEditingId(entry.id)}
        onDelete={() => onDelete(entry)}
      />
    );
  return (
    <div
      ref={ref}
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 24,
        padding: `12px ${PAGE_INSET}px 24px`
      }}
    >
      {sections.map(({ group, entries }) => (
        <section
          key={group ?? "matches"}
          style={{ display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}
        >
          {group ? (
            <SettingsSectionHeader mode={mode} title={uiText(`sessions.group.${group}`)} />
          ) : null}
          <div
            role="list"
            aria-label={group ? uiText(`sessions.group.${group}`) : uiText("memory.view.listLabel")}
          >
            <SettingsCard mode={mode}>{entries.map(row)}</SettingsCard>
          </div>
        </section>
      ))}
      {list.hasMore ? (
        <div style={{ display: "flex", justifyContent: "center", flexShrink: 0 }}>
          <Button mode={mode} variant="secondary" disabled={list.loading} onClick={list.showMore}>
            {uiText("memory.view.showMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function MemorySkeleton({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: `12px ${PAGE_INSET}px` }}
    >
      {[0, 1, 2, 3].map((row) => (
        <div
          key={row}
          aria-hidden="true"
          className="cx-skeleton cx-fade-in"
          style={{
            height: 56,
            borderRadius: radii.control,
            background: withAlpha(paletteFor(mode).panelMuted, 0.6)
          }}
        />
      ))}
    </div>
  );
}

/** No rows: "No results" under a search or filter, otherwise how to start a memory. */
function MemoryEmpty({ mode, filtered }: { mode: ThemeMode; filtered: boolean }): JSX.Element {
  return filtered ? (
    <EmptyState mode={mode}>{uiText("memory.view.noResults")}</EmptyState>
  ) : (
    <EmptyState
      mode={mode}
      title={uiText("memory.view.empty")}
      text={uiText("memory.view.emptyHint")}
    />
  );
}
