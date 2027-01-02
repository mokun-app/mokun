/**
 * Git strip projection — the runtime `gitStrip` scalar
 * (`packages/runtime/src/ipc/workspace-git-strip.ts` `GitStripSnapshot`)
 * decoded tolerantly, plus the strip's button rules. The runtime reads git
 * and `gh`; the client only renders the snapshot and sends
 * `runGitStripAction` (actions in `ipc/git-strip-actions.ts`).
 */

import { isRecord } from "./is-record.js";
import { nothingToMerge, type WorktreeSummary } from "./session-worktree.js";
import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

export type GitStripAction = "commit" | "commit_push" | "create_pr" | "create_draft_pr" | "fix_ci";
export type GitStripCheckState = "none" | "pending" | "passing" | "failing";
export type GitStripPrState = "open" | "draft" | "merged" | "closed";

export interface GitStripChecksView {
  state: GitStripCheckState;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  failing: Array<{ name: string; url?: string }>;
}

export interface GitStripPullRequestView {
  number: number;
  url: string;
  title: string;
  state: GitStripPrState;
  branch: string;
  checks: GitStripChecksView;
  /** It conflicts with its base branch. */
  conflicted?: true;
}

export interface PullRequestCareOptions {
  fixChecks: boolean;
  answerComments: boolean;
  pushWithoutAsking: boolean;
}

/** The pull request this chat looks after. */
export interface GitStripCareView extends PullRequestCareOptions {
  number: number;
  /** Checks that failed again after a fix and wait for the user. */
  stuckChecks: string[];
  unreachable?: true;
}

export type GitOperationKind = "rebase" | "merge" | "cherry_pick" | "revert";

/** What git is in the middle of; `branch` is the one a rebase moves. */
export interface GitUnfinishedView {
  kind: GitOperationKind;
  branch?: string;
  conflicts: number;
}

export interface GitStripView {
  root: string;
  repoName: string;
  /** null = detached HEAD. */
  branch: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  hasRemote: boolean;
  ahead: number | null;
  ghAvailable: boolean;
  pullRequest: GitStripPullRequestView | null;
  care?: GitStripCareView;
  /** Another chat looks after the pull request. */
  careElsewhere?: true;
  unfinished?: GitUnfinishedView;
}

const CHECK_STATES: ReadonlySet<string> = new Set(["none", "pending", "passing", "failing"]);
const PR_STATES: ReadonlySet<string> = new Set(["open", "draft", "merged", "closed"]);

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function readChecks(value: unknown): GitStripChecksView {
  const raw = isRecord(value) ? value : {};
  const failing = Array.isArray(raw.failing)
    ? raw.failing.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.name !== "string") return [];
        return [
          typeof entry.url === "string"
            ? { name: entry.name, url: entry.url }
            : { name: entry.name }
        ];
      })
    : [];
  return {
    state:
      typeof raw.state === "string" && CHECK_STATES.has(raw.state)
        ? (raw.state as GitStripCheckState)
        : "none",
    total: count(raw.total),
    passed: count(raw.passed),
    failed: count(raw.failed),
    pending: count(raw.pending),
    failing
  };
}

function readPullRequest(value: unknown): GitStripPullRequestView | null {
  if (!isRecord(value)) return null;
  if (typeof value.number !== "number" || typeof value.url !== "string") return null;
  return {
    number: value.number,
    url: value.url,
    title: typeof value.title === "string" ? value.title : "",
    state:
      typeof value.state === "string" && PR_STATES.has(value.state)
        ? (value.state as GitStripPrState)
        : "open",
    branch: typeof value.branch === "string" ? value.branch : "",
    checks: readChecks(value.checks),
    ...(value.conflicted === true ? { conflicted: true as const } : {})
  };
}

function readCare(value: unknown): GitStripCareView | undefined {
  if (!isRecord(value) || typeof value.number !== "number") return undefined;
  return {
    number: value.number,
    fixChecks: value.fixChecks === true,
    answerComments: value.answerComments === true,
    pushWithoutAsking: value.pushWithoutAsking === true,
    stuckChecks: Array.isArray(value.stuckChecks)
      ? value.stuckChecks.filter((name): name is string => typeof name === "string")
      : [],
    ...(value.unreachable === true ? { unreachable: true as const } : {})
  };
}

const UNFINISHED_LABELS: Record<GitOperationKind, string> = {
  rebase: uiText("app.domain.git.rebaseUnfinished"),
  merge: uiText("app.domain.git.mergeUnfinished"),
  cherry_pick: uiText("app.domain.git.cherryPickUnfinished"),
  revert: uiText("app.domain.git.revertUnfinished")
};

function readUnfinished(value: unknown): GitUnfinishedView | undefined {
  if (!isRecord(value) || typeof value.kind !== "string" || !(value.kind in UNFINISHED_LABELS)) {
    return undefined;
  }
  return {
    kind: value.kind as GitOperationKind,
    ...(typeof value.branch === "string" ? { branch: value.branch } : {}),
    conflicts: count(value.conflicts)
  };
}

/** What git is in the middle of, with the files still in conflict. */
export function unfinishedLabel({ kind, conflicts }: GitUnfinishedView): string {
  const state = UNFINISHED_LABELS[kind];
  return conflicts > 0
    ? `${state} · ${uiText("app.domain.git.conflicts", { count: conflicts })}`
    : state;
}

/** A commit of the whole tree, a push or a merge in the middle of a rebase lands on no branch. */
const isRebasing = (strip: GitStripView): boolean => strip.unfinished?.kind === "rebase";

/** The strip snapshot, or null when there is nothing to show (or it is malformed). */
export function readGitStrip(value: unknown): GitStripView | null {
  if (!isRecord(value)) return null;
  if (typeof value.root !== "string" || typeof value.repoName !== "string") return null;
  const ahead = value.ahead;
  const care = readCare(value.care);
  const unfinished = readUnfinished(value.unfinished);
  return {
    root: value.root,
    repoName: value.repoName,
    branch: typeof value.branch === "string" && value.branch.length > 0 ? value.branch : null,
    additions: count(value.additions),
    deletions: count(value.deletions),
    changedFiles: count(value.changedFiles),
    hasRemote: value.hasRemote === true,
    ahead: typeof ahead === "number" && Number.isFinite(ahead) ? ahead : null,
    ghAvailable: value.ghAvailable === true,
    pullRequest: readPullRequest(value.pullRequest),
    ...(care ? { care } : {}),
    ...(value.careElsewhere === true ? { careElsewhere: true as const } : {}),
    ...(unfinished ? { unfinished } : {})
  };
}

const ACTION_LABELS: Record<GitStripAction, string> = {
  commit: uiText("app.domain.git.commit"),
  commit_push: uiText("app.domain.git.commitPush"),
  create_pr: uiText("app.domain.git.createPr"),
  create_draft_pr: uiText("app.domain.git.createDraftPr"),
  fix_ci: uiText("app.domain.git.fixCi")
};

/** What the strip offers of a chat's own worktree; absent for a chat in the project folder. */
export interface GitStripMerge {
  summary: WorktreeSummary;
  running: boolean;
}

function mergeLocked(merge: GitStripMerge): boolean {
  return merge.running || nothingToMerge(merge.summary);
}

const mergeLabel = (merge: GitStripMerge): string =>
  uiText("sessions.worktree.mergeInto", { base: merge.summary.base });

/** A push is worth offering for a change to commit or a commit the remote does not have. */
const nothingToPush = (strip: GitStripView): boolean =>
  strip.changedFiles === 0 && strip.ahead === 0;

export type GitStripPrimary =
  | { kind: "action"; action: GitStripAction; label: string; disabled?: true }
  | { kind: "merge"; label: string }
  | { kind: "open"; url: string; label: string };

export function prIsLive(pr: GitStripPullRequestView): boolean {
  return pr.state === "open" || pr.state === "draft";
}

/** Whether PR creation can work at all (a remote to push to and the `gh` CLI). */
export function canCreatePullRequest(strip: GitStripView): boolean {
  return strip.hasRemote && strip.ghAvailable;
}

/** The split button's primary action for the current repository state. */
export function resolveGitStripPrimary(
  strip: GitStripView,
  merge?: GitStripMerge | null
): GitStripPrimary {
  if (isRebasing(strip)) {
    return { kind: "action", action: "commit", label: ACTION_LABELS.commit, disabled: true };
  }
  const pr = strip.pullRequest;
  if (pr) {
    if (prIsLive(pr) && pr.checks.state === "failing") {
      return { kind: "action", action: "fix_ci", label: ACTION_LABELS.fix_ci };
    }
    return { kind: "open", url: pr.url, label: uiText("app.domain.git.viewPr") };
  }
  if (canCreatePullRequest(strip)) {
    return { kind: "action", action: "create_pr", label: ACTION_LABELS.create_pr };
  }
  if (strip.changedFiles > 0) {
    return { kind: "action", action: "commit", label: ACTION_LABELS.commit };
  }
  if (merge && !mergeLocked(merge)) return { kind: "merge", label: mergeLabel(merge) };
  return { kind: "action", action: "commit", label: ACTION_LABELS.commit, disabled: true };
}

export interface GitStripMenuItem {
  id: GitStripAction | "view_pr" | "merge_worktree";
  label: string;
  disabled: boolean;
}

/** The chevron menu: every action that applies, locked while it has nothing to do or cannot work. */
export function gitStripMenuItems(
  strip: GitStripView,
  merge?: GitStripMerge | null
): GitStripMenuItem[] {
  const pr = strip.pullRequest;
  const rebasing = isRebasing(strip);
  const prPossible = canCreatePullRequest(strip) && !rebasing;
  const item = (id: GitStripAction, disabled = false): GitStripMenuItem => ({
    id,
    label: ACTION_LABELS[id],
    disabled
  });
  const items: GitStripMenuItem[] = [
    item("commit", rebasing || strip.changedFiles === 0),
    item("commit_push", rebasing || !strip.hasRemote || nothingToPush(strip))
  ];
  if (!pr) items.push(item("create_pr", !prPossible), item("create_draft_pr", !prPossible));
  if (pr && prIsLive(pr) && pr.checks.state === "failing") items.push(item("fix_ci", rebasing));
  if (merge) {
    items.push({
      id: "merge_worktree",
      label: mergeLabel(merge),
      disabled: rebasing || mergeLocked(merge)
    });
  }
  if (pr) items.push({ id: "view_pr", label: uiText("app.domain.git.viewPr"), disabled: false });
  return items;
}

/** Thousands separators per locale (`1,234` / `1.234`). */
export function formatDiffCount(value: number, locale: string = formatLocale): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** Keeps both ends of a long branch name (`feature/very…-fix-login`). */
export function truncateMiddle(text: string, max = 32): string {
  if (text.length <= max) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
}
