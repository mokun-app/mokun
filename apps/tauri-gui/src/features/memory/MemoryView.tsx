/**
 * Memory management — layout replica of `MemoryView.swift` + `MemoryViewRows.swift`,
 * hosted inside the shell modal (which owns the title): record-count line
 * (refresh + clear actions), category
 * filter chips with per-category colors, a flat search bar, and card rows
 * (category pill, topic + content + #tags, confidence + relative date,
 * hover-revealed edit/delete). Debounced search (300ms), inline edit,
 * delete and clear-all ask first in a modal alert.
 * Header, filter chrome and rows live in `MemoryHeader`, `MemoryFilterBar`
 * and `MemoryViewRows`; pure helpers in `memory-model.ts`.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { paletteFor, withAlpha, type ThemeMode, radii } from "../../ui/theme/tokens.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { uiText } from "../../i18n/ui-text.js";
import { EditForm, MemoryRow } from "./MemoryViewRows.js";
import { MemoryHeader } from "./MemoryHeader.js";
import { MemoryFilterBar } from "./MemoryFilterBar.js";
import {
  MEMORY_SEARCH_DEBOUNCE_MS,
  memoryCategoryCounts,
  type MemoryActions,
  type MemoryDraft,
  type MemoryEntry
} from "./memory-model.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export {
  MEMORY_SEARCH_DEBOUNCE_MS,
  memoryCategoryColor,
  memoryCategoryCounts,
  memoryRelativeDate,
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

type LoadedMemories = Awaited<ReturnType<MemoryActions["list"]>>;

const NOTHING_LOADED: LoadedMemories = { memories: [], total: 0 };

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

/** The list for the search box, re-read a moment after typing stops; nothing while memory is off. */
function useDebouncedMemories(
  actions: MemoryActions,
  query: string,
  memoryDisabled: boolean,
  set: {
    setLoaded: (loaded: LoadedMemories) => void;
    setLoading: (loading: boolean) => void;
    setError: (error: string | null) => void;
  }
): void {
  const { setLoaded, setLoading, setError } = set;
  useEffect(() => {
    if (memoryDisabled) {
      setLoaded(NOTHING_LOADED);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      void actions
        .list(query)
        .then((result) => {
          if (cancelled) return;
          setLoaded(result);
          setError(null);
        })
        .catch(() => {
          if (!cancelled) setError(uiText("memory.view.loadFailed"));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, MEMORY_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [actions, query, memoryDisabled, setLoaded, setLoading, setError]);
}

export function MemoryView({ mode, actions, memoryEnabled = true }: MemoryViewProps): JSX.Element {
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<LoadedMemories>(NOTHING_LOADED);
  const { memories: entries, total, byCategory } = loaded;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const confirm = useConfirmAlert(mode);
  const memoryDisabled = memoryEnabled === false;
  const removeEntry = (id: string): void => {
    setDeletingId(id);
    void actions
      .remove(id)
      .then((ok) => ok && reload(query))
      .finally(() => setDeletingId(null));
  };

  useDebouncedMemories(actions, query, memoryDisabled, { setLoaded, setLoading, setError });

  const reload = (search: string): void => {
    setLoading(true);
    actions
      .list(search)
      .then((result) => {
        setLoaded(result);
        setError(null);
      })
      .catch(() => setError(uiText("memory.view.loadFailed")))
      .finally(() => setLoading(false));
  };

  const visible = selectedCategory
    ? entries.filter((entry) => entry.category === selectedCategory)
    : entries;

  const categoryCounts = memoryCategoryCounts(entries, byCategory);

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <MemoryHeader
        mode={mode}
        memoryDisabled={memoryDisabled}
        total={total}
        loading={loading}
        loadStats={actions.stats}
        onAdd={() => setAdding(true)}
        onExport={() => {
          void actions
            .exportMarkdown()
            .catch(() => false)
            .then((ok) => setError(ok ? null : uiText("memory.header.exportFailed")));
        }}
        onRefresh={() => reload(query)}
        onClear={() =>
          confirm.ask(clearAllRequest(() => void actions.clearAll().then(() => reload(query))))
        }
      />

      {memoryDisabled ? (
        <EmptyState
          mode={mode}
          glyph="brain"
          title={uiText("memory.view.offTitle")}
          text={uiText("memory.view.offText")}
        />
      ) : (
        <>
          <MemoryFilterBar
            mode={mode}
            total={total}
            categoryCounts={categoryCounts}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            query={query}
            onQueryChange={setQuery}
          />

          {error ? (
            <InlineError mode={mode} size="body" margin="8px 32px">
              {error}
            </InlineError>
          ) : null}

          {adding ? (
            <div style={{ padding: "0 16px" }}>
              <EditForm
                mode={mode}
                onCancel={() => setAdding(false)}
                onSave={(fields) => {
                  void actions
                    .add(fields)
                    .catch(() => false)
                    .then((ok) => {
                      if (!ok) return setError(uiText("memory.row.saveFailed"));
                      setAdding(false);
                      reload(query);
                    });
                }}
              />
            </div>
          ) : null}

          <MemoryListArea
            mode={mode}
            entries={entries}
            visible={visible}
            loading={loading}
            hideEmpty={adding}
            filtered={Boolean(query || selectedCategory)}
            editingId={editingId}
            deletingId={deletingId}
            onEdit={setEditingId}
            onSave={(entry, fields) => {
              void actions.save(entry.id, fields).then((ok) => {
                if (ok) {
                  setEditingId(null);
                  reload(query);
                }
              });
            }}
            onDelete={(entry) => confirm.ask(deleteRequest(entry, () => removeEntry(entry.id)))}
          />
        </>
      )}
      {confirm.element}
    </div>
  );
}

/** The list (Swift `listArea`): skeleton while the first page loads, the empty state, or the rows. */
function MemoryListArea({
  mode,
  entries,
  visible,
  loading,
  hideEmpty,
  filtered,
  editingId,
  deletingId,
  onEdit,
  onSave,
  onDelete
}: {
  mode: ThemeMode;
  entries: readonly MemoryEntry[];
  visible: readonly MemoryEntry[];
  loading: boolean;
  /** The add form stands where the empty state would. */
  hideEmpty: boolean;
  filtered: boolean;
  editingId: string | null;
  deletingId: string | null;
  onEdit: (id: string | null) => void;
  onSave: (entry: MemoryEntry, fields: MemoryDraft) => void;
  onDelete: (entry: MemoryEntry) => void;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (loading && entries.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 16px" }}>
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            aria-hidden="true"
            className="cx-skeleton cx-fade-in"
            style={{
              height: 56,
              borderRadius: radii.control,
              background: withAlpha(palette.panelMuted, 0.6)
            }}
          />
        ))}
      </div>
    );
  }
  if (visible.length === 0) {
    return hideEmpty ? null : <MemoryEmpty mode={mode} filtered={filtered} />;
  }
  return (
    <ul
      aria-label={uiText("memory.view.listLabel")}
      style={{
        listStyle: "none",
        margin: 0,
        padding: "12px 16px",
        overflowY: "auto",
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        gap: 8
      }}
    >
      {visible.map((entry) =>
        editingId === entry.id ? (
          <li key={entry.id} style={{ listStyle: "none" }}>
            <EditForm
              mode={mode}
              entry={entry}
              onCancel={() => onEdit(null)}
              onSave={(fields) => onSave(entry, fields)}
            />
          </li>
        ) : (
          <MemoryRow
            key={entry.id}
            mode={mode}
            entry={entry}
            isDeleting={deletingId === entry.id}
            onEdit={() => onEdit(entry.id)}
            onDelete={() => onDelete(entry)}
          />
        )
      )}
    </ul>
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
