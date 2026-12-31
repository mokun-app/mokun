/**
 * The changes column beside the chat (Swift `ChangesPanel`): one place for what the last answer
 * did and, in a code project, for everything not committed yet. The header carries the counts, the
 * expand-all toggle, the switch between the two and the close button.
 */

import { useEffect, useState, type JSX } from "react";
import {
  useUndoneFiles,
  type ChangesReview,
  type ChangesScope,
  type UncommittedFocus
} from "../../application/changes-review.js";
import type { WorkspaceChanges } from "../../application/inspector-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, roleStyle, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  changeTotals,
  useFollowChanges,
  WorkspaceChangesContent
} from "../inspector/WorkspaceChangesStates.js";
import { AnswerChanges } from "./AnswerChanges.js";
import { ChangedFileList } from "./ChangedFileCard.js";
import { CommitHistory, type CommitHistoryProps } from "./CommitHistory.js";
import { EarlierNotice } from "./ChangesEarlierNotice.js";
import { allExpanded, toggleAllExpanded, toggleExpandedPath } from "./files-review-expansion.js";
import { DiffStatBadges } from "./TurnFilesChangedParts.js";
import { UncommittedFileCards } from "./UncommittedFileCards.js";
import type { ChangesReviewActions } from "./use-changes-review.js";

/** What only a code project has: its uncommitted files, its commits, and the switch between the views. */
export interface UncommittedSide {
  scope: ChangesScope;
  onScope: (scope: ChangesScope) => void;
  changes: WorkspaceChanges;
  focus: UncommittedFocus | null;
  onOpenFile: (path: string) => void;
  /** The branch's commits, and where a question about one goes. */
  history: Omit<CommitHistoryProps, "mode">;
}

interface PanelProps {
  mode: ThemeMode;
  chat: string | null;
  /** Null while this chat has changed nothing. */
  review: ChangesReview | null;
  actions: ChangesReviewActions;
  uncommitted?: UncommittedSide | undefined;
  /** Present when a newer answer has changed files since the one shown. */
  onShowLatest?: (() => void) | undefined;
  onClose: () => void;
}

const NO_PATHS: ReadonlySet<string> = new Set();

/** Which cards of the view in front are folded; another view starts with all open. */
function useCollapsed(view: string, focus: UncommittedFocus | null) {
  const [state, setState] = useState({ view, paths: NO_PATHS });
  const collapsed = state.view === view ? state.paths : NO_PATHS;
  useEffect(() => {
    if (!focus) return;
    setState((prev) => {
      if (!prev.paths.has(focus.path)) return prev;
      const paths = new Set(prev.paths);
      paths.delete(focus.path);
      return { ...prev, paths };
    });
  }, [focus]);
  return {
    isOpen: (path: string) => !collapsed.has(path),
    toggle: (path: string) => setState({ view, paths: toggleExpandedPath(collapsed, path) }),
    set: (paths: ReadonlySet<string>) => setState({ view, paths })
  };
}

export function ChangesReviewPanel(props: PanelProps): JSX.Element {
  const { mode, review, uncommitted } = props;
  const scope = uncommitted?.scope ?? "answer";
  const undone = useUndoneFiles(review?.checkpointRunId ?? null);
  const live = (review?.files ?? []).filter((file) => !undone.has(file.path));
  const paths = {
    answer: live.map((file) => file.path),
    uncommitted: (uncommitted?.changes.files ?? []).map((file) => file.path),
    commits: []
  }[scope];
  const folding = useCollapsed(
    `${scope}:${scope === "answer" ? (review?.id ?? "") : ""}`,
    scope === "uncommitted" ? (uncommitted?.focus ?? null) : null
  );
  const expanded = new Set(paths.filter(folding.isOpen));
  return (
    <section
      aria-label={uiText("chat.filesChanged.changes")}
      data-changes-review=""
      style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}
    >
      <PanelHeader
        {...props}
        allOpen={allExpanded(paths, expanded)}
        canFold={paths.length > 1}
        onToggleAll={() => {
          const next = toggleAllExpanded(paths, expanded);
          folding.set(new Set(paths.filter((path) => !next.has(path))));
        }}
        summary={
          scope === "uncommitted" ? (
            <UncommittedSummary mode={mode} changes={uncommitted!.changes} />
          ) : scope === "answer" && review ? (
            <AnswerSummary
              mode={mode}
              live={live}
              undoneCount={review.files.length - live.length}
            />
          ) : null
        }
      />
      {scope === "answer" && props.onShowLatest ? (
        <EarlierNotice mode={mode} onShowLatest={props.onShowLatest} />
      ) : null}
      <Divider mode={mode} />
      {scope === "commits" ? (
        <CommitHistory mode={mode} {...uncommitted!.history} />
      ) : scope === "uncommitted" ? (
        <UncommittedChanges mode={mode} chat={props.chat} side={uncommitted!} folding={folding} />
      ) : review ? (
        <AnswerChanges
          key={review.id}
          mode={mode}
          chat={props.chat}
          review={review}
          actions={props.actions}
          isOpen={folding.isOpen}
          onToggle={folding.toggle}
        />
      ) : (
        <EmptyState mode={mode} glyph="seal-check" text={uiText("changesReview.noneInChat")} />
      )}
    </section>
  );
}

function PanelHeader({
  mode,
  uncommitted,
  summary,
  canFold,
  allOpen,
  onToggleAll,
  onClose
}: PanelProps & {
  summary: JSX.Element | null;
  canFold: boolean;
  allOpen: boolean;
  onToggleAll: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const toggleLabel = uiText(
    allOpen ? "chat.filesChanged.collapseAll" : "chat.filesChanged.expandAll"
  );
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: 16,
        flexShrink: 0
      }}
    >
      <div style={{ flex: 1, minWidth: "min-content", display: "grid", gap: 2 }}>
        <h2 style={{ margin: 0, ...roleStyle("body", "semibold"), color: palette.ink }}>
          {uiText("chat.filesChanged.changes")}
        </h2>
        {/* The switch keeps its place: the count takes only what the title leaves. */}
        <div style={{ width: 0, minWidth: "100%", overflow: "hidden", whiteSpace: "nowrap" }}>
          {summary}
        </div>
      </div>
      {canFold ? (
        <ToolbarButton
          mode={mode}
          glyph={allOpen ? "arrows-in" : "arrows-out"}
          label={toggleLabel}
          onClick={onToggleAll}
        />
      ) : null}
      {uncommitted ? <ScopeSwitch mode={mode} side={uncommitted} /> : null}
      <ToolbarButton mode={mode} glyph="x" label={uiText("shell.modal.close")} onClick={onClose} />
    </div>
  );
}

function ScopeSwitch({ mode, side }: { mode: ThemeMode; side: UncommittedSide }): JSX.Element {
  const segment = (value: ChangesScope, label: string, help: string) => ({
    value,
    label,
    title: label,
    help
  });
  return (
    <SegmentedControl<ChangesScope>
      mode={mode}
      label={uiText("chat.filesChanged.changes")}
      segments={[
        segment(
          "answer",
          uiText("changesReview.lastAnswer"),
          uiText("changesReview.lastAnswerTip")
        ),
        segment(
          "uncommitted",
          uiText("changesReview.uncommitted"),
          uiText("changesReview.uncommittedTip")
        ),
        segment("commits", uiText("commitHistory.tab"), uiText("commitHistory.tabTip"))
      ]}
      value={side.scope}
      onChange={side.onScope}
    />
  );
}

function summaryStyle(mode: ThemeMode) {
  return {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    ...sizeStyle("caption", "medium"),
    color: paletteFor(mode).inkMuted
  } as const;
}

function AnswerSummary({
  mode,
  live,
  undoneCount
}: {
  mode: ThemeMode;
  live: ChangesReview["files"];
  undoneCount: number;
}): JSX.Element {
  const additions = live.reduce((sum, file) => sum + file.additions, 0);
  const deletions = live.reduce((sum, file) => sum + file.deletions, 0);
  return (
    <span style={summaryStyle(mode)}>
      <span>{uiText("chat.filesChanged.fileCount", { count: live.length })}</span>
      {undoneCount > 0 ? (
        <span>· {uiText("chat.filesChanged.undoneCount", { count: undoneCount })}</span>
      ) : null}
      <DiffStatBadges mode={mode} additions={additions} deletions={deletions} />
    </span>
  );
}

function UncommittedSummary({
  mode,
  changes
}: {
  mode: ThemeMode;
  changes: WorkspaceChanges;
}): JSX.Element | null {
  if (changes.files.length === 0) return null;
  return (
    <span style={summaryStyle(mode)}>
      <span>{uiText("inspector.changes.count", { count: changes.files.length })}</span>
      <DiffStatBadges mode={mode} {...changeTotals(changes.files)} />
    </span>
  );
}

function UncommittedChanges({
  mode,
  chat,
  side,
  folding
}: {
  mode: ThemeMode;
  chat: string | null;
  side: UncommittedSide;
  folding: ReturnType<typeof useCollapsed>;
}): JSX.Element {
  useFollowChanges(side.changes);
  return (
    <WorkspaceChangesContent mode={mode} changes={side.changes}>
      <ChangedFileList focus={side.focus}>
        <UncommittedFileCards
          mode={mode}
          changes={side.changes}
          isOpen={folding.isOpen}
          onToggle={folding.toggle}
          onOpenFile={side.onOpenFile}
          commenting={{ chat }}
        />
      </ChangedFileList>
    </WorkspaceChangesContent>
  );
}
