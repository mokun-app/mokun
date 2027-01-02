/**
 * Git strip above the composer (code surface): repository and branch, the
 * branch's pull request with its CI state,
 * and one split button whose primary action follows the repository state
 * (`domain/git-strip.ts`). The runtime turns an action into an ordinary
 * agent request (queued while a run is going); a refused action reports its
 * reason in the composer's notice line.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useRef, useState, type CSSProperties, type JSX } from "react";
import {
  gitStripMenuItems,
  readGitStrip,
  prIsLive,
  resolveGitStripPrimary,
  truncateMiddle,
  unfinishedLabel,
  type GitStripAction,
  type GitStripMerge,
  type GitStripPrimary,
  type GitStripView,
  type PullRequestCareOptions
} from "../../domain/git-strip.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ContextMenu, MENU_METRICS, type MenuEntry } from "../../ui/primitives/Menu.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { GitCommitCard } from "./GitCommitCard.js";
import { PullRequestCareControl, type SetPullRequestCare } from "./PullRequestCareControl.js";
import type { GitCommitPort } from "./use-git-commit.js";
import { WorktreeStripBar, type StripWorktree } from "./WorktreeStripBar.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

export type WorkbenchReply = { ok: true; sessionId?: string } | { ok: false; reason: string };

export interface GitStripPort {
  run: (action: GitStripAction) => Promise<WorkbenchReply>;
  openUrl: (url: string) => void;
  /** Looks after the branch's pull request with these options; null ends it. */
  setCare: (options: PullRequestCareOptions | null) => Promise<WorkbenchReply>;
  commit: GitCommitPort;
  /** The chat works in a worktree of its own: what brings it into the project folder. */
  worktree?: StripWorktree | undefined;
}

const CONTROL_HEIGHT = 26;

function CheckGlyph({ mode, strip }: { mode: ThemeMode; strip: GitStripView }): JSX.Element | null {
  const palette = paletteFor(mode);
  const pullRequest = strip.pullRequest;
  const state = pullRequest?.checks.state ?? "none";
  if (pullRequest?.conflicted && prIsLive(pullRequest) && state !== "failing") {
    const label = uiText("chat.git.conflicted");
    return (
      <span
        aria-label={label}
        title={label}
        style={{ display: "inline-flex", color: palette.warning }}
      >
        <PhosphorGlyph id="warning" size={iconSizes.caption} />
      </span>
    );
  }
  if (state === "none") return null;
  if (state === "pending") {
    return <Spinner size="mini" label={uiText("chat.git.checksRunning")} tone="muted" />;
  }
  const passing = state === "passing";
  return (
    <span
      aria-label={passing ? uiText("chat.git.checksPassing") : uiText("chat.git.checksFailing")}
      style={{ display: "inline-flex", color: passing ? palette.success : palette.danger }}
    >
      <PhosphorGlyph id={passing ? "check" : "x"} size={iconSizes.caption} />
    </span>
  );
}

function PrimaryButton({
  mode,
  primary,
  busy,
  onAction,
  onOpenUrl,
  onMerge
}: Pick<GitStripBarProps, "mode" | "busy" | "onAction" | "onOpenUrl" | "onMerge"> & {
  primary: GitStripPrimary;
}): JSX.Element {
  const locked = primary.kind === "action" && (busy || primary.disabled === true);
  return (
    <button
      type="button"
      className="cx-chrome-btn"
      disabled={locked}
      onClick={() => {
        if (primary.kind === "open") onOpenUrl(primary.url);
        else if (primary.kind === "merge") onMerge?.();
        else onAction(primary.action);
      }}
      style={{
        height: "100%",
        padding: "0 10px",
        ...sizeStyle("caption", "semibold"),
        color: paletteFor(mode).ink,
        borderRadius: 0,
        opacity: locked ? 0.5 : 1
      }}
    >
      {primary.label}
    </button>
  );
}

function PullRequestChip({
  mode,
  strip,
  frame,
  onOpenUrl
}: Pick<GitStripBarProps, "mode" | "strip" | "onOpenUrl"> & {
  frame: CSSProperties;
}): JSX.Element | null {
  const pr = strip.pullRequest;
  if (!pr) return null;
  const title = pr.title
    ? `${pr.title} (#${pr.number})`
    : uiText("chat.git.pullRequest", { number: pr.number });
  return (
    <button
      type="button"
      className="cx-chrome-btn"
      title={strip.careElsewhere ? `${title}\n${uiText("chat.git.careElsewhere")}` : title}
      aria-label={uiText("chat.git.openPullRequest", { number: pr.number })}
      onClick={() => onOpenUrl(pr.url)}
      style={{
        ...frame,
        gap: 6,
        padding: "0 8px",
        color: paletteFor(mode).inkSecondary,
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption")
      }}
    >
      <PhosphorGlyph id="git-pull-request" size={iconSizes.caption} />#{pr.number}
      <CheckGlyph mode={mode} strip={strip} />
    </button>
  );
}

/** Repository, branch and, in the middle of one, the operation git has not finished. */
function RepositoryLabel({ mode, strip }: Pick<GitStripBarProps, "mode" | "strip">): JSX.Element {
  const palette = paletteFor(mode);
  const { unfinished } = strip;
  const branch = strip.branch ?? unfinished?.branch ?? "detached";
  const shrinking = { overflow: "hidden", textOverflow: "ellipsis", flexShrink: 1 } as const;
  return (
    <span
      title={`${strip.repoName} · ${branch}`}
      style={{
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption"),
        display: "inline-flex",
        gap: 8,
        minWidth: 0,
        flex: 1,
        color: palette.inkSecondary,
        whiteSpace: "nowrap",
        overflow: "hidden"
      }}
    >
      <span style={shrinking}>{strip.repoName}</span>
      <span style={{ color: palette.inkMuted, flexShrink: 0 }}>{truncateMiddle(branch)}</span>
      {unfinished ? (
        <span
          title={unfinished.kind === "rebase" ? uiText("app.domain.git.rebaseFirst") : undefined}
          style={{ ...shrinking, color: palette.warning }}
        >
          {unfinishedLabel(unfinished)}
        </span>
      ) : null}
    </span>
  );
}

export interface GitStripBarProps {
  mode: ThemeMode;
  strip: GitStripView;
  busy: boolean;
  onAction: (action: GitStripAction) => void;
  onOpenUrl: (url: string) => void;
  onSetCare: SetPullRequestCare;
  merge?: GitStripMerge | null;
  onMerge?: (() => void) | undefined;
}

export function GitStripBar({
  mode,
  strip,
  busy,
  onAction,
  onOpenUrl,
  onSetCare,
  merge,
  onMerge
}: GitStripBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const chevronRef = useRef<HTMLButtonElement | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const primary = resolveGitStripPrimary(strip, merge);
  const pr = strip.pullRequest;
  const items = gitStripMenuItems(strip, merge);
  const entries: MenuEntry[] = items.map((item) => ({
    kind: "item",
    id: item.id,
    label: item.label,
    disabled: item.disabled || (busy && item.id !== "view_pr"),
    onSelect: () => {
      if (item.id === "view_pr") {
        if (pr) onOpenUrl(pr.url);
      } else if (item.id === "merge_worktree") onMerge?.();
      else onAction(item.id);
    }
  }));
  const bordered = {
    height: CONTROL_HEIGHT,
    boxSizing: "border-box",
    border: `1px solid ${withAlpha(palette.borderSoft, 0.95)}`,
    borderRadius: radii.toolbarButton,
    display: "inline-flex",
    alignItems: "center"
  } as const;
  return (
    <div
      role="group"
      aria-label={uiText("chat.git.repository")}
      data-git-strip=""
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: CONTROL_HEIGHT + 12,
        boxSizing: "border-box",
        ...paddingBox("6px", "12px", "6px"),
        marginBottom: 6,
        borderRadius: radii.cluster,
        background: withAlpha(palette.panelMuted, 0.72)
      }}
    >
      <RepositoryLabel mode={mode} strip={strip} />
      <PullRequestChip mode={mode} strip={strip} frame={bordered} onOpenUrl={onOpenUrl} />
      <PullRequestCareControl
        key={strip.root}
        mode={mode}
        strip={strip}
        frame={bordered}
        onSet={onSetCare}
      />
      <span style={{ ...bordered, overflow: "hidden" }}>
        <PrimaryButton
          mode={mode}
          primary={primary}
          busy={busy}
          onAction={onAction}
          onOpenUrl={onOpenUrl}
          onMerge={onMerge}
        />
        <span
          aria-hidden="true"
          style={{
            width: 1,
            alignSelf: "stretch",
            background: withAlpha(palette.borderSoft, 0.95)
          }}
        />
        <button
          ref={chevronRef}
          type="button"
          className="cx-chrome-btn"
          aria-label={uiText("chat.git.moreActions")}
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
          onClick={() => {
            if (menuAt) {
              setMenuAt(null);
              return;
            }
            const rect = chevronRef.current?.getBoundingClientRect();
            const height =
              entries.length * MENU_METRICS.itemHeight + MENU_METRICS.listPadding * 2 + 2;
            setMenuAt({ x: rect?.left ?? 0, y: Math.max(8, (rect?.top ?? 0) - height - 4) });
          }}
          style={{
            height: "100%",
            width: 24,
            borderRadius: 0,
            color: palette.inkSecondary,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          <PhosphorGlyph id="caret-down" size={iconSizes.tiny} />
        </button>
      </span>
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("chat.git.actions")}
          x={menuAt.x}
          y={menuAt.y}
          entries={entries}
          anchorRef={chevronRef}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
    </div>
  );
}

export interface GitStripSlotProps {
  mode: ThemeMode;
  /** Runtime `gitStrip` scalar (decoded here). */
  value: unknown;
  /** The chat whose worktree the strip can merge. */
  sessionId?: string | null;
  port: GitStripPort;
  /** Failure reason for the composer's notice line (null clears it). */
  onNotice: (notice: string | null) => void;
}

/** Strip, its client-local in-flight action, and the commit card over it. */
export function GitStripSlot({
  mode,
  value,
  sessionId,
  port,
  onNotice
}: GitStripSlotProps): JSX.Element | null {
  const [busy, setBusy] = useState(false);
  // The folder whose commit is open: the card holds files of the one it was opened in.
  const [commitIn, setCommitIn] = useState<string | null>(null);
  const strip = readGitStrip(value);
  if (!strip) return null;
  const run = (action: GitStripAction): void => {
    if (action === "commit") {
      onNotice(null);
      setCommitIn(strip.root);
      return;
    }
    setBusy(true);
    onNotice(null);
    void port
      .run(action)
      .then((reply) => onNotice(reply.ok ? null : reply.reason))
      .catch(() => onNotice(uiText("chat.git.actionFailed")))
      .finally(() => setBusy(false));
  };
  const onSetCare: SetPullRequestCare = async (options) => {
    onNotice(null);
    const reply = await port
      .setCare(options)
      .catch(() => ({ ok: false as const, reason: uiText("chat.git.actionFailed") }));
    onNotice(reply.ok ? null : reply.reason);
    return reply.ok;
  };
  const bar = { mode, strip, busy, onAction: run, onOpenUrl: port.openUrl, onSetCare };
  return (
    <>
      {commitIn === strip.root ? (
        <GitCommitCard
          mode={mode}
          branch={strip.branch}
          port={port.commit}
          onClose={() => setCommitIn(null)}
        />
      ) : null}
      {sessionId && port.worktree ? (
        <WorktreeStripBar key={sessionId} {...bar} sessionId={sessionId} worktree={port.worktree} />
      ) : (
        <GitStripBar {...bar} />
      )}
    </>
  );
}
