/**
 * Inspector selection and artifact catalog state.
 *
 * The catalog model (listing parse, transcript/upload extraction, path → ref
 * mapping, merge, scopes) lives in `artifact-catalog.ts`; this store owns the
 * resulting catalog, the selection and the unread baseline. Bytes never pass
 * through here — previews go through the native scoped bridge.
 */

import { mergeArtifactCatalog, sameCatalog, type ArtifactEntry } from "./artifact-catalog.js";
import { generatedArtifactPaths } from "./artifact-scopes.js";
import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";
import { isRecord } from "../domain/is-record.js";
import { INSPECTOR_SLOTS, type InspectorPanel } from "./inspector-slots.js";

const INSPECTOR_TAB_KEY = "mokun.inspectorTab";
const PANEL_IDS: ReadonlySet<string> = new Set(INSPECTOR_SLOTS);

/** Persisted tab (Swift `rightInspectorSelectedTab`); none or unknown → null (the surface default). */
export function readPersistedInspectorPanel(
  storage: StorageLike | null = defaultStorage()
): InspectorPanel | null {
  const value = readJson<unknown>(storage, INSPECTOR_TAB_KEY);
  if (value === "files") return "folder";
  return typeof value === "string" && PANEL_IDS.has(value) ? (value as InspectorPanel) : null;
}

export function persistInspectorPanel(
  panel: InspectorPanel,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, INSPECTOR_TAB_KEY, panel);
}

export interface InspectorState {
  /** The tab the user last picked; null until one was (the surface default shows). */
  activePanel: InspectorPanel | null;
  artifacts: ArtifactEntry[];
  selectedArtifactPath: string | null;
  gitFiles: GitDiffFile[];
  /** `revision` of the list in `gitFiles` (sent back as `ifRevisionNot`); null before the first full answer or after a failure. */
  gitRevision: string | null;
  /** Entries on git's stash; told only while there is no changed file. */
  gitStashes: number;
  /** Last `loadWorkspaceGitChanges` failure; null when the list is fresh. */
  gitError: string | null;
  /** Agent drilled into in the Agents tab; null shows the list. */
  selectedSubAgentId: string | null;
  /** Last git load succeeded (the folder is a repo). */
  gitAvailable: boolean;
  /** The runtime's last answer said the folder is no git repository; null until it answered. */
  gitRepo: boolean | null;
  /**
   * Created/skill artifacts the user has seen (unread dot baseline). Null
   * until the first catalog of a session: what exists then counts as seen.
   */
  seenArtifactPaths: ReadonlyArray<string> | null;
}

export const INITIAL_INSPECTOR: InspectorState = {
  activePanel: null,
  artifacts: [],
  selectedArtifactPath: null,
  gitFiles: [],
  gitRevision: null,
  gitStashes: 0,
  gitError: null,
  selectedSubAgentId: null,
  gitAvailable: false,
  gitRepo: null,
  seenArtifactPaths: null
};

export function panelSelected(state: InspectorState, panel: InspectorPanel): InspectorState {
  if (state.activePanel === panel) return state;
  return { ...state, activePanel: panel };
}

export function subAgentSelected(state: InspectorState, id: string | null): InspectorState {
  return state.selectedSubAgentId === id ? state : { ...state, selectedSubAgentId: id };
}

// ── Workspace git changes ──────────────────────────────────────────────
// Authority: runtime `ipc/workspace-git-inspector.ts`. Discards execute
// through the store facade and reload on success — list/selection state only.

export type GitDiffLineKind = "added" | "removed" | "context" | "metadata";

export interface GitDiffLine {
  raw: string;
  kind: GitDiffLineKind;
}

export interface GitDiffHunk {
  id: string;
  header: string;
  lines: GitDiffLine[];
}

export interface GitDiffFile {
  id: string;
  path: string;
  status: string;
  patch: string;
  hunks: GitDiffHunk[];
  insertions: number;
  deletions: number;
  isUntracked: boolean;
}

const GIT_LINE_KINDS: ReadonlySet<string> = new Set(["added", "removed", "context", "metadata"]);

function readGitDiffLine(value: unknown): GitDiffLine | null {
  if (!isRecord(value)) return null;
  if (typeof value.raw !== "string") return null;
  if (typeof value.kind !== "string" || !GIT_LINE_KINDS.has(value.kind)) return null;
  return { raw: value.raw, kind: value.kind as GitDiffLineKind };
}

function readGitDiffHunk(value: unknown): GitDiffHunk | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.header !== "string") return null;
  if (!Array.isArray(value.lines)) return null;
  const lines: GitDiffLine[] = [];
  for (const line of value.lines) {
    const parsed = readGitDiffLine(line);
    if (!parsed) return null;
    lines.push(parsed);
  }
  return { id: value.id, header: value.header, lines };
}

function readGitDiffFile(value: unknown): GitDiffFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.path !== "string" || value.path.length === 0) return null;
  if (typeof value.status !== "string" || typeof value.patch !== "string") return null;
  if (!Array.isArray(value.hunks)) return null;
  const hunks: GitDiffHunk[] = [];
  for (const hunk of value.hunks) {
    const parsed = readGitDiffHunk(hunk);
    if (!parsed) return null;
    hunks.push(parsed);
  }
  if (typeof value.insertions !== "number" || typeof value.deletions !== "number") return null;
  if (typeof value.isUntracked !== "boolean") return null;
  return {
    id: value.id,
    path: value.path,
    status: value.status,
    patch: value.patch,
    hunks,
    insertions: value.insertions,
    deletions: value.deletions,
    isUntracked: value.isUntracked
  };
}

/** The workspace's uncommitted files, loaded once for every place that shows them. */
export interface WorkspaceChanges {
  files: GitDiffFile[];
  /** Entries on git's stash; told only while there is no changed file. */
  stashes: number;
  error: string | null;
  /** The runtime answered that the folder is no git repository. */
  notRepo: boolean;
  /** A load the user waits for, or no answer yet. */
  loading: boolean;
  /**
   * Keeps the list current while the caller shows it; returns the release. `"project"` shows the
   * project folder's files, whatever working copy the chat behind has.
   */
  follow: (scope?: "chat" | "project") => () => void;
  reload: () => void;
  discardFile: (path: string, isUntracked: boolean) => void;
  discardHunk: (path: string, patchBody: string) => void;
}

/** Params of `loadWorkspaceGitChanges`: the last revision lets the runtime answer `unchanged`. */
export function gitChangesParams(
  revision: string | null,
  chat: string | null
): { ifRevisionNot?: string; sessionId?: string } {
  return {
    ...(revision === null ? {} : { ifRevisionNot: revision }),
    ...(chat === null ? {} : { sessionId: chat })
  };
}

/** No repository to show (the folder is gone or was swapped): the git fields back to their start. */
export function gitCleared(state: InspectorState): InspectorState {
  if (
    !state.gitAvailable &&
    state.gitRepo === null &&
    state.gitFiles.length === 0 &&
    state.gitRevision === null &&
    state.gitError === null
  ) {
    return state;
  }
  return {
    ...state,
    gitFiles: [],
    gitRevision: null,
    gitStashes: 0,
    gitError: null,
    gitAvailable: false,
    gitRepo: null
  };
}

/** Another working copy of the same repository: its files are unknown, the slot that shows them stays. */
export function gitWorkingCopySwapped(state: InspectorState): InspectorState {
  const cleared = gitCleared(state);
  return cleared === state || !state.gitAvailable
    ? cleared
    : { ...cleared, gitAvailable: true, gitRepo: state.gitRepo };
}

function sameGitFields(a: InspectorState, b: InspectorState): boolean {
  return (
    a.gitAvailable === b.gitAvailable &&
    a.gitFiles === b.gitFiles &&
    a.gitRevision === b.gitRevision &&
    a.gitError === b.gitError
  );
}

/** This project's changes are not known yet: neither files nor an error nor "not a repository". */
export function gitUnanswered(state: InspectorState): boolean {
  return !state.gitAvailable && state.gitRepo === null && state.gitError === null;
}

/**
 * Adopt a `loadWorkspaceGitChanges` result. `{unchanged:true}` keeps the
 * state as is (same reference, so subscribers are not notified). Failures
 * keep the previous list and record the error; a fresh list clears the error;
 * `repo: false` is no repository, not an
 * error. Malformed payloads are ignored (same reference).
 */
export function gitChangesListed(state: InspectorState, result: unknown): InspectorState {
  if (!isRecord(result)) return state;
  if (result.success !== true) {
    const error =
      typeof result.error === "string" && result.error.length > 0
        ? result.error
        : "Failed to load git changes";
    return state.gitError === error && !state.gitAvailable && state.gitRevision === null
      ? state
      : { ...state, gitError: error, gitAvailable: false, gitRevision: null };
  }
  // The runtime names a folder outside any git work tree; an older one only answers with files.
  if (result.repo === false) {
    const cleared = gitCleared({ ...state, gitRepo: null });
    return state.gitRepo === false && cleared.gitRepo === null && sameGitFields(state, cleared)
      ? state
      : { ...cleared, gitRepo: false };
  }
  if (result.unchanged === true) return state;
  if (!Array.isArray(result.files)) return state;
  const files: GitDiffFile[] = [];
  for (const file of result.files) {
    const parsed = readGitDiffFile(file);
    if (!parsed) return state;
    files.push(parsed);
  }
  const gitRevision = typeof result.revision === "string" ? result.revision : null;
  return {
    ...state,
    gitFiles: files,
    gitRevision,
    gitStashes: typeof result.stashes === "number" ? result.stashes : 0,
    gitError: null,
    gitAvailable: true,
    gitRepo: true
  };
}

/**
 * Build the `patchBody` for `discardWorkspaceGitHunk`: hunk header plus raw
 * lines. The server wraps it with diff headers and reverse-applies.
 */
export function hunkPatchBody(hunk: GitDiffHunk): string {
  return [hunk.header, ...hunk.lines.map((line) => line.raw)].join("\n");
}

/**
 * Replace the catalog (fresh listing and/or transcript scan). A selection
 * whose path vanished is cleared — previews bind to catalog entries, never
 * to remembered paths. `baseline: false` (the session listing is still in
 * flight) defers the unread baseline so files the listing reveals later do
 * not count as new.
 */
export function artifactsCataloged(
  state: InspectorState,
  listing: unknown,
  transcript: unknown = [],
  uploads: unknown = [],
  options: { baseline?: boolean } = {}
): InspectorState {
  const artifacts = mergeArtifactCatalog(listing, transcript, uploads);
  const selectedArtifactPath =
    state.selectedArtifactPath !== null &&
    artifacts.some((entry) => entry.path === state.selectedArtifactPath)
      ? state.selectedArtifactPath
      : null;
  const seenArtifactPaths =
    state.seenArtifactPaths ??
    (options.baseline === false ? null : generatedArtifactPaths(artifacts));
  if (
    sameCatalog(artifacts, state.artifacts) &&
    selectedArtifactPath === state.selectedArtifactPath &&
    seenArtifactPaths === state.seenArtifactPaths
  ) {
    return state;
  }
  return { ...state, artifacts, selectedArtifactPath, seenArtifactPaths };
}

export function artifactSelected(state: InspectorState, path: string | null): InspectorState {
  if (path === null) {
    return state.selectedArtifactPath === null ? state : { ...state, selectedArtifactPath: null };
  }
  if (state.selectedArtifactPath === path) return state;
  if (!state.artifacts.some((entry) => entry.path === path)) return state;
  return { ...state, selectedArtifactPath: path };
}

// ── Unread dot ─────────────────────────────────────────────────────────
// Reads the catalog scopes (`artifact-catalog.ts`): only this chat's created
// and skill files light it — uploads and the shared project library do not.

export function hasUnseenArtifacts(state: InspectorState): boolean {
  if (state.seenArtifactPaths === null) return false;
  const seen = new Set(state.seenArtifactPaths);
  return generatedArtifactPaths(state.artifacts).some((path) => !seen.has(path));
}

/** The chat Overview was on screen: everything generated so far is seen. */
export function artifactsSeen(state: InspectorState): InspectorState {
  const current = generatedArtifactPaths(state.artifacts);
  const seen = state.seenArtifactPaths;
  if (seen !== null && current.every((path) => seen.includes(path))) return state;
  return { ...state, seenArtifactPaths: [...new Set([...(seen ?? []), ...current])] };
}

/** New session: the next catalog becomes the seen baseline. */
export function artifactSeenBaselineReset(state: InspectorState): InspectorState {
  return state.seenArtifactPaths === null ? state : { ...state, seenArtifactPaths: null };
}
