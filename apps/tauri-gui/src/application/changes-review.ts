/**
 * The changes column of each chat: a turn's review or the uncommitted files, the comments on
 * their lines, which go out with that chat's next message, and the files undone
 * per run (Swift `ChangesReviewStore`, `UndoneFiles`). In memory only.
 */

import { useSyncExternalStore } from "react";
import type { TurnFilesChangedFileView } from "../domain/presentation.js";
import type { DiffHydrationSource } from "./diff-apply-plane.js";

/** One line of a change, as a comment names it. */
export interface ChangeLine {
  path: string;
  line: number;
  kind: "added" | "removed" | "context";
  code: string;
}

export interface ChangeComment {
  id: number;
  place: ChangeLine;
  text: string;
}

export interface ChangesReview {
  id: number;
  files: readonly TurnFilesChangedFileView[];
  checkpointRunId: string | null;
  hydrationSources: readonly DiffHydrationSource[];
  /** The file the user asked for, when it was one. */
  focus: string | null;
  /** The answer that made these changes. */
  answerId?: string;
}

/** What the column shows: the last answer's changes, everything not committed yet, or the branch's commits. */
export type ChangesScope = "answer" | "uncommitted" | "commits";

/** The uncommitted file the user asked for; the nonce brings it into view again. */
export interface UncommittedFocus {
  path: string;
  nonce: number;
}

interface ChatChanges {
  scope: ChangesScope;
  focus: UncommittedFocus | null;
  review: ChangesReview | null;
  /** The review last seen showing the newest changes: it follows the chat. */
  followed: number | null;
  comments: readonly ChangeComment[];
  drafts: ReadonlyMap<string, string>;
}

/** What of a run is no longer on disk. */
interface RunUndone {
  /** Undone here; Redo puts these back. */
  undone: ReadonlySet<string>;
  /** Back in an older state without this run's undo, so nothing can put them back. */
  discarded: ReadonlySet<string>;
  /** Those of the discarded whose change lies on git's stash. */
  stashed: ReadonlySet<string>;
  all: ReadonlySet<string>;
}

const EMPTY: ChatChanges = {
  scope: "answer",
  focus: null,
  review: null,
  followed: null,
  comments: [],
  drafts: new Map()
};
const NO_PATHS: ReadonlySet<string> = new Set();

const chats = new Map<string, ChatChanges>();
const undone = new Map<string, RunUndone>();
let discards = 0;
const listeners = new Set<() => void>();
let nextId = 1;

function changed(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(chat: string | null, next: Partial<ChatChanges>): void {
  const key = chat ?? "";
  chats.set(key, { ...(chats.get(key) ?? EMPTY), ...next });
  changed();
}

/**
 * The text is part of a line's identity: two edits of one file in the same turn
 * count their lines on their own.
 */
export function changeLineKey(place: ChangeLine): string {
  return JSON.stringify([place.path, place.line, place.kind, place.code]);
}

export function useChangesScope(chat: string | null): ChangesScope {
  return useSyncExternalStore(subscribe, () => chatChanges(chat).scope);
}

export function useUncommittedFocus(chat: string | null): UncommittedFocus | null {
  return useSyncExternalStore(subscribe, () => chatChanges(chat).focus);
}

export function showChangesScope(chat: string | null, scope: ChangesScope): void {
  if (chatChanges(chat).scope !== scope) update(chat, { scope });
}

/** Turns the column to the uncommitted files, at `path`. */
export function showUncommittedFile(chat: string | null, path: string): void {
  update(chat, { scope: "uncommitted", focus: { path, nonce: nextId++ } });
}

/** The review `chat` has open or had last. */
export function useChatReview(chat: string | null): ChangesReview | null {
  return useSyncExternalStore(subscribe, () => chatChanges(chat).review);
}

/** The comments waiting for `chat`'s next message. */
export function useWaitingComments(chat: string | null): readonly ChangeComment[] {
  return useSyncExternalStore(subscribe, () => chatChanges(chat).comments);
}

/** The text of the open field at `place`, undefined without one. */
export function useCommentDraft(chat: string | null, place: ChangeLine): string | undefined {
  const key = changeLineKey(place);
  return useSyncExternalStore(subscribe, () => chatChanges(chat).drafts.get(key));
}

export function chatChanges(chat: string | null): ChatChanges {
  return chats.get(chat ?? "") ?? EMPTY;
}

export function reviewChanges(chat: string | null, review: Omit<ChangesReview, "id">): void {
  update(chat, { review: { ...review, id: nextId++ } });
}

/**
 * A review that showed the newest changes moves on to newer ones. It stays while
 * a comment on it is waiting or being written, and an older answer the user
 * opened stays as chosen.
 */
export function followLatestChanges(
  chat: string | null,
  latest: Omit<ChangesReview, "id"> & { answerId: string }
): void {
  const { review, followed, comments, drafts } = chatChanges(chat);
  if (!review) return;
  if (review.answerId === latest.answerId) {
    if (followed !== review.id) update(chat, { followed: review.id });
  } else if (followed === review.id && comments.length === 0 && drafts.size === 0) {
    reviewChanges(chat, latest);
  }
}

/** Opens the field of a line; one that is open keeps its text. */
export function beginComment(chat: string | null, place: ChangeLine): void {
  if (!chatChanges(chat).drafts.has(changeLineKey(place))) setCommentDraft(chat, place, "");
}

export function setCommentDraft(chat: string | null, place: ChangeLine, text: string | null): void {
  const drafts = new Map(chatChanges(chat).drafts);
  if (text === null) drafts.delete(changeLineKey(place));
  else drafts.set(changeLineKey(place), text);
  update(chat, { drafts });
}

/** Keeps the written comment; an empty one stays open. */
export function addComment(chat: string | null, place: ChangeLine): void {
  const { comments, drafts } = chatChanges(chat);
  const text = drafts.get(changeLineKey(place))?.trim() ?? "";
  if (text === "") return;
  update(chat, { comments: [...comments, { id: nextId++, place, text }] });
  setCommentDraft(chat, place, null);
}

export function removeComment(chat: string | null, id: number): void {
  update(chat, { comments: chatChanges(chat).comments.filter((comment) => comment.id !== id) });
}

/** Takes every comment: for a message that is about to go, or because the user dropped them. */
export function takeComments(chat: string | null): readonly ChangeComment[] {
  const { comments } = chatChanges(chat);
  if (comments.length > 0) update(chat, { comments: [] });
  return comments;
}

/** The message did not go: its comments wait again, ahead of any written since. */
export function giveBackComments(chat: string | null, comments: readonly ChangeComment[]): void {
  if (comments.length === 0) return;
  update(chat, { comments: [...comments, ...chatChanges(chat).comments] });
}

/** One entry of `sendMessage`'s `codeComments`. */
export type CodeCommentParam = ChangeLine & { text: string };

export function codeCommentParams(comments: readonly ChangeComment[]): CodeCommentParam[] {
  return comments.map(({ place, text }) => ({ ...place, text }));
}

/** The files of a run whose change is no longer on disk, for every view of that run. */
export function useUndoneFiles(runId: string | null): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => undone.get(runId ?? "")?.all ?? NO_PATHS);
}

/** Those of them this run cannot put back. */
export function useDiscardedFiles(runId: string | null): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => undone.get(runId ?? "")?.discarded ?? NO_PATHS);
}

/** Those of them that lie on git's stash. */
export function useStashedFiles(runId: string | null): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => undone.get(runId ?? "")?.stashed ?? NO_PATHS);
}

function setUndone(
  runId: string,
  next: ReadonlySet<string>,
  discarded: ReadonlySet<string> = undone.get(runId)?.discarded ?? NO_PATHS,
  stashed: ReadonlySet<string> = undone.get(runId)?.stashed ?? NO_PATHS
): void {
  undone.set(runId, { undone: next, discarded, stashed, all: new Set([...next, ...discarded]) });
  changed();
}

export function fileUndone(runId: string, path: string, isUndone: boolean): void {
  const next = new Set(undone.get(runId)?.undone);
  if (isUndone) next.add(path);
  else next.delete(path);
  setUndone(runId, next);
}

/** Moves with every discard: the cards ask again which of their files are gone. */
export function useDiscardCount(): number {
  return useSyncExternalStore(subscribe, () => discards);
}

export function changesDiscarded(): void {
  discards += 1;
  changed();
}

/** The runtime's answer about one run. */
export interface UndoneRunFiles {
  paths: readonly string[];
  discarded: readonly string[];
  stashed: readonly string[];
}

/** What the runtime still knows as undone, so a review opened after a restart offers Redo again. */
export function undoneFilesLoaded(runId: string, files: UndoneRunFiles): void {
  const known = undone.get(runId);
  if (!known && files.paths.length === 0 && files.discarded.length === 0) return;
  setUndone(
    runId,
    new Set([...(known?.undone ?? []), ...files.paths]),
    new Set(files.discarded),
    new Set(files.stashed)
  );
}
