/**
 * The branch above the file tree (Code). A chat in its own worktree: the
 * branch as a button whose menu merges or discards it. A chat in the project
 * folder of a git repository: the branch's name. Anything else: nothing.
 * The dialogs outlive the row, which changes as soon as the worktree is gone.
 */

import { useRef, useState, type JSX } from "react";
import type { SessionSummary } from "../../application/session-store.js";
import {
  mergeCountsText,
  nothingToMerge,
  type WorktreeSummaryOutcome
} from "../../domain/session-worktree.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SessionWorktreeDiscardDialogs } from "../sessions/SessionWorktreeDiscardDialogs.js";
import { useWorktreeDiscard, type DiscardSend } from "../sessions/use-worktree-discard.js";
import { MergeWorktreeDialog } from "../sessions/MergeWorktreeDialog.js";
import { useWorktreeMerge, type WorktreeMergePort } from "../sessions/use-worktree-merge.js";

/** The menu's width: a sub-line with both counts fits one line. @provenance design */
const MENU_WIDTH = 260;

export interface WorktreeBranchPort extends WorktreeMergePort {
  discard: DiscardSend;
  sessionOf: (sessionId: string) => SessionSummary | undefined;
}

export interface WorktreeBranchRowProps {
  mode: ThemeMode;
  sessionId: string;
  /** The checked-out branch of the folder the chat works in; null: not a git repository. */
  branch: string | null;
  /** The chat works in a worktree of its own. */
  worktree: boolean;
  running: boolean;
  port: WorktreeBranchPort;
}

interface OpenMenu {
  x: number;
  y: number;
  read: WorktreeSummaryOutcome;
}

function mergeEntry(
  read: WorktreeSummaryOutcome,
  running: boolean,
  onMerge: () => void
): MenuEntry {
  const empty = read.ok && nothingToMerge(read.summary);
  const subtitle = !read.ok
    ? read.reason
    : empty
      ? uiText("sessions.worktree.nothingToMerge")
      : mergeCountsText(read.summary);
  return {
    kind: "item",
    id: "merge",
    label: read.ok
      ? uiText("sessions.worktree.mergeInto", { base: read.summary.base })
      : uiText("sessions.worktree.mergeUnknown"),
    icon: "git-branch",
    tile: { subtitle },
    disabled: running || !read.ok || empty,
    onSelect: onMerge
  };
}

function menuEntries(
  read: WorktreeSummaryOutcome,
  running: boolean,
  actions: { merge: () => void; discard: () => void }
): MenuEntry[] {
  return [
    mergeEntry(read, running, actions.merge),
    {
      kind: "item",
      id: "discard",
      label: uiText("sessions.worktree.discardMore"),
      icon: "x-circle",
      destructive: true,
      disabled: running,
      onSelect: actions.discard
    },
    ...(running
      ? [
          {
            kind: "header" as const,
            id: "why",
            label: uiText("sessions.worktree.runningFirst"),
            note: true
          }
        ]
      : [])
  ];
}

const ROW_STYLE = { display: "flex", padding: "0 12px 6px", minWidth: 0, flexShrink: 0 } as const;
const NAME_STYLE = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
} as const;

export function WorktreeBranchRow(props: WorktreeBranchRowProps): JSX.Element {
  const { mode, sessionId, branch, worktree, running, port } = props;
  const palette = paletteFor(mode);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const asking = useRef(false);
  const merge = useWorktreeMerge(sessionId, port);
  const discard = useWorktreeDiscard(port.discard);

  const toggle = async (): Promise<void> => {
    if (menu) return setMenu(null);
    const rect = button.current?.getBoundingClientRect();
    if (!rect || asking.current) return;
    asking.current = true;
    const read = await port.load(sessionId);
    asking.current = false;
    setMenu({ x: rect.left, y: rect.bottom + 4, read });
  };
  const beginDiscard = (): void => {
    const session = port.sessionOf(sessionId);
    discard.begin({
      ...(session ?? { id: sessionId, title: null, updatedAt: 0 }),
      ...(!session?.gitBranch && branch ? { gitBranch: branch } : {})
    });
  };

  return (
    <>
      {branch === null ? null : (
        <div style={{ ...ROW_STYLE, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {worktree ? (
            <button
              ref={button}
              type="button"
              className="cx-chip"
              aria-haspopup="menu"
              aria-expanded={menu !== null}
              title={uiText("sessions.worktree.branchTooltip", { branch })}
              onClick={() => void toggle()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minWidth: 0,
                padding: "2px 4px",
                color: palette.ink
              }}
            >
              <PhosphorGlyph id="git-branch" size={iconSizes.inline} />
              <b style={NAME_STYLE}>{branch}</b>
              <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
            </button>
          ) : (
            <span style={{ ...NAME_STYLE, padding: "2px 4px" }}>{branch}</span>
          )}
        </div>
      )}
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("sessions.worktree.menuLabel")}
          x={menu.x}
          y={menu.y}
          width={MENU_WIDTH}
          anchorRef={button}
          onClose={() => setMenu(null)}
          entries={menuEntries(menu.read, running, {
            merge: () => {
              if (menu.read.ok) merge.open(menu.read.summary);
            },
            discard: beginDiscard
          })}
        />
      ) : null}
      <MergeWorktreeDialog mode={mode} flow={merge} />
      <SessionWorktreeDiscardDialogs mode={mode} flow={discard} />
    </>
  );
}
