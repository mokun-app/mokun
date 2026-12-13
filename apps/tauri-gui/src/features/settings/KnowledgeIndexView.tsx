/**
 * Index pane resource list — Swift `KnowledgeIndexView.swift`: the
 * folders the document index keeps searchable, with per-folder status and the
 * files it could not read. The switches sit above this view (schema pane
 * `index`). Renders `presentKnowledgeIndex` output only; the runtime owns
 * every number (`getProjectKnowledgeStatus` + the `folderIndexProgress`
 * scalar). Pause/Resume is the existing `setFolderIndexPaused` method.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  tileSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  readFolderIndexProgress,
  type FolderIndexProgressWire
} from "../../domain/folder-index-presentation.js";
import {
  presentKnowledgeIndex,
  type KnowledgeIndexActivity,
  type KnowledgeIndexRow,
  type KnowledgeIndexStatus
} from "../../domain/knowledge-index-presentation.js";
import { FolderIndexBar, FolderIssueText } from "../chat/FolderIndexStatus.js";
import { KnowledgeIndexManagement } from "./KnowledgeIndexManagement.js";
import { uiText } from "../../i18n/ui-text.js";

export interface KnowledgeIndexViewProps {
  mode: ThemeMode;
  load: () => Promise<KnowledgeIndexStatus | null>;
  /** Runtime `folderIndexProgress` scalar (rendered as-is). */
  progress: unknown;
  /** Last saved `projectKnowledgeEnabled`; a change reloads once the index opens or closes. */
  searchEnabled?: boolean | undefined;
  /** Native home directory; empty leaves paths unabbreviated. */
  homeDir: string;
  /** Persisted pause / resume; the status reloads once it is done. */
  onSetPaused: (paused: boolean) => void | Promise<unknown>;
  /** `clearProjectKnowledgeIndex`: true when the runtime did it; omitted = no maintenance buttons. */
  onClear?: ((rebuild: boolean) => Promise<boolean>) | undefined;
  /** Open (`reveal: false`) or reveal a path in the file manager; omitted = no buttons. */
  onOpenPath?: ((path: string, reveal: boolean) => void) | undefined;
  /** Capability-plane `revealInFileManagerLabel`; without it no reveal button. */
  revealLabel?: string | undefined;
  /** The shared chat space: the empty states speak of chats, not of a project's documents. */
  sharedChatSpace?: boolean | undefined;
}

/** Swift `reloadDebounceMilliseconds`: counts settle in batches. */
export const KNOWLEDGE_INDEX_RELOAD_DEBOUNCE_MS = 1500;

const LOAD_ERROR = uiText("settings.index.loadError");

/** The runtime's index status, reloaded when the switch or a pass changes it (one reload per burst). */
function useKnowledgeStatus(
  load: () => Promise<KnowledgeIndexStatus | null>,
  searchEnabled: boolean | undefined,
  live: FolderIndexProgressWire | null
): {
  status: KnowledgeIndexStatus | null;
  loadError: string | null;
  refresh: () => Promise<void>;
} {
  const [status, setStatus] = useState<KnowledgeIndexStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const reloadRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    let next: KnowledgeIndexStatus | null = null;
    try {
      next = await load();
    } catch {
      next = null;
    }
    if (!mountedRef.current) return;
    if (next) {
      setStatus(next);
      setLoadError(null);
    } else {
      setLoadError(LOAD_ERROR);
    }
  }, [load]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
      if (reloadRef.current) clearTimeout(reloadRef.current);
    };
  }, [refresh]);

  // The switch above saves through Settings and the runtime opens or closes the
  // index after; a pass changes counts as it goes. One reload per burst.
  const reloadKey = `${String(searchEnabled)}|${live?.stage ?? ""}|${live?.searchableFiles ?? ""}`;
  const lastKey = useRef(reloadKey);
  useEffect(() => {
    if (reloadKey === lastKey.current) return;
    lastKey.current = reloadKey;
    if (reloadRef.current) clearTimeout(reloadRef.current);
    reloadRef.current = setTimeout(() => void refresh(), KNOWLEDGE_INDEX_RELOAD_DEBOUNCE_MS);
  }, [reloadKey, refresh]);
  return { status, loadError, refresh };
}

export function KnowledgeIndexView({
  mode,
  load,
  progress,
  searchEnabled,
  homeDir,
  onSetPaused,
  onClear,
  onOpenPath,
  revealLabel,
  sharedChatSpace = false
}: KnowledgeIndexViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const live = readFolderIndexProgress(progress);
  const { status, loadError, refresh } = useKnowledgeStatus(load, searchEnabled, live);

  // Pause is persisted by the runtime: show what it now says.
  const setPaused = useCallback(
    async (paused: boolean): Promise<void> => {
      await Promise.resolve(onSetPaused(paused)).catch(() => undefined);
      await refresh();
    },
    [onSetPaused, refresh]
  );

  const presentation = status ? presentKnowledgeIndex(status, live, { home: homeDir }) : null;
  const note = (text: string): JSX.Element => (
    <span style={{ ...roleStyle("body", "inherit"), color: palette.inkSecondary }}>{text}</span>
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        height: "100%",
        minHeight: 0,
        overflowY: "auto",
        /* 32 = Swift `ShellModalMetrics.contentInset`; 4 top / 28 bottom. */
        padding: "4px 32px 28px",
        boxSizing: "border-box"
      }}
    >
      <span
        role="heading"
        aria-level={3}
        style={{ ...roleStyle("heading"), color: palette.ink, flexShrink: 0 }}
      >
        {uiText("settings.index.title")}
      </span>
      {presentation ? (
        <>
          {presentation.activity ? (
            <ActivityRow mode={mode} activity={presentation.activity} onSetPaused={setPaused} />
          ) : null}
          {onClear && presentation.empty !== "searchOff" ? (
            <KnowledgeIndexManagement
              mode={mode}
              summary={presentation.summary}
              onClear={onClear}
              onDone={refresh}
            />
          ) : null}
          {presentation.empty === "searchOff" ? (
            <EmptyState
              mode={mode}
              glyph="magnifying-glass"
              title={uiText("settings.index.searchOffTitle")}
              text={uiText(
                sharedChatSpace ? "settings.index.searchOffTextAll" : "settings.index.searchOffText"
              )}
            />
          ) : presentation.empty === "nothingIndexed" ? (
            <EmptyState
              mode={mode}
              glyph="magnifying-glass"
              title={uiText("settings.index.nothingTitle")}
              text={uiText("settings.index.nothingText")}
            />
          ) : (
            <div
              style={{
                flexShrink: 0,
                borderRadius: radii.card,
                background: palette.panelBackground,
                border: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
                overflow: "hidden"
              }}
            >
              {presentation.rows.map((row, index) => (
                <SourceRow
                  key={row.id}
                  mode={mode}
                  row={row}
                  divided={index > 0}
                  onOpenPath={onOpenPath}
                  revealLabel={revealLabel}
                />
              ))}
            </div>
          )}
        </>
      ) : loadError ? (
        note(loadError)
      ) : (
        <Spinner size="small" label={uiText("settings.index.loading")} tone="inherit" />
      )}
    </div>
  );
}

function ActivityRow({
  mode,
  activity,
  onSetPaused
}: {
  mode: ThemeMode;
  activity: KnowledgeIndexActivity;
  onSetPaused: (paused: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
            {activity.title}
          </span>
          <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
            {activity.subtitle}
          </span>
        </div>
        {activity.etaText ? (
          <span style={{ ...sizeStyle("bodySmall", "medium"), color: palette.inkMuted }}>
            {activity.etaText}
          </span>
        ) : null}
        {activity.canPause ? (
          <Button
            mode={mode}
            variant="secondary"
            size="compact"
            onClick={() => onSetPaused(!activity.isPaused)}
          >
            {activity.isPaused ? uiText("settings.index.resume") : uiText("settings.index.pause")}
          </Button>
        ) : null}
      </div>
      {activity.showsBar ? (
        <FolderIndexBar
          mode={mode}
          fraction={activity.fraction}
          label={uiText("settings.index.progress")}
        />
      ) : null}
      {activity.notices.length > 0 ? (
        <ul
          data-testid="knowledge-index-notices"
          style={{
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: 2,
            ...sizeStyle("bodySmall"),
            color: palette.warning
          }}
        >
          {activity.notices.map((notice) => (
            <li key={notice}>{notice}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const STATE_GLYPH = {
  ready: "check-circle",
  notIndexedYet: "circle-dashed",
  issues: "warning"
} as const;

/** One indexed folder: what it is, how much is searchable, and the files that failed. */
function SourceRow({
  mode,
  row,
  divided,
  onOpenPath,
  revealLabel
}: {
  mode: ThemeMode;
  row: KnowledgeIndexRow;
  divided: boolean;
  onOpenPath?: ((path: string, reveal: boolean) => void) | undefined;
  revealLabel?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [showErrors, setShowErrors] = useState(false);
  const state = row.state;
  const tint =
    state.kind === "ready"
      ? palette.success
      : state.kind === "issues"
        ? palette.warning
        : palette.inkMuted;
  const stateLabel =
    state.kind === "ready"
      ? uiText("settings.index.searchable")
      : state.kind === "issues"
        ? uiText("settings.index.unreadable", { count: state.count })
        : uiText("settings.index.notIndexed");
  const folderPath = row.folderPath;
  return (
    <div
      data-testid="knowledge-index-row"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "12px 14px",
        borderTop: divided ? `1px solid ${withAlpha(palette.borderSoft, 0.5)}` : undefined
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <span
          role="img"
          aria-label={stateLabel}
          style={{ display: "inline-flex", color: tint, paddingTop: 2 }}
        >
          <PhosphorGlyph id={STATE_GLYPH[state.kind]} size={iconSizes.title} />
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>
            <span
              style={{
                ...roleStyle("sectionTitle", "medium"),
                color: palette.ink,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {row.title}
            </span>
            <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted, flexShrink: 0 }}>
              {row.kindText}
            </span>
          </div>
          <span
            title={folderPath ?? row.detail}
            style={{ ...sizeStyle("body"), color: palette.inkSecondary, overflowWrap: "anywhere" }}
          >
            {row.detail}
          </span>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 2,
            flexShrink: 0
          }}
        >
          <span
            style={{
              ...sizeStyle("body"),
              color: palette.inkSecondary,
              fontVariantNumeric: "tabular-nums"
            }}
          >
            {row.countsText}
          </span>
          {row.indexedText ? (
            <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
              {row.indexedText}
            </span>
          ) : null}
        </div>
        {folderPath && onOpenPath && revealLabel ? (
          <ToolbarButton
            mode={mode}
            label={revealLabel}
            glyph="folder"
            size={tileSizes.md}
            onClick={() => onOpenPath(folderPath, true)}
          />
        ) : null}
      </div>
      {state.kind === "issues" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingInlineStart: 28 }}>
          <button
            type="button"
            className="cx-chrome-btn"
            aria-expanded={showErrors}
            onClick={() => setShowErrors((open) => !open)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              gap: 6,
              ...sizeStyle("bodySmall", "semibold"),
              color: palette.ink,
              margin: "0 -6px",
              padding: "2px 6px",
              borderRadius: radii.toolbarButton
            }}
          >
            <PhosphorGlyph id={showErrors ? "caret-down" : "caret-right"} size={iconSizes.tiny} />
            <span>{uiText("settings.index.unreadable", { count: state.count })}</span>
          </button>
          {showErrors ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {row.errors.map((error) => (
                <div
                  key={error.path + error.message}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <FolderIssueText
                    mode={mode}
                    file={error.file}
                    message={error.message}
                    messageLines={2}
                  />
                  {onOpenPath ? (
                    <ToolbarButton
                      mode={mode}
                      label={uiText("settings.index.openFile", { file: error.file })}
                      glyph="arrow-square-out"
                      size={tileSizes.sm}
                      onClick={() => onOpenPath(error.path, false)}
                    />
                  ) : null}
                </div>
              ))}
              {state.count > row.errors.length ? (
                <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
                  {uiText("settings.index.andMore", { count: state.count - row.errors.length })}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
