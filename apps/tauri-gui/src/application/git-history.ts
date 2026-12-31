/** The commits of a chat's branch as the runtime lists them (`ipc/workspace-git-history.ts`). */

import { isRecord } from "../domain/is-record.js";

export interface HistoryCommit {
  id: string;
  shortId: string;
  title: string;
  author: string;
  /** In ms. */
  time: number;
  unpushed: boolean;
}

export interface HistoryPage {
  repo: boolean;
  commits: readonly HistoryCommit[];
  more: boolean;
}

export interface HistoryFile {
  path: string;
  patch: string;
  insertions: number;
  deletions: number;
  tooLarge: boolean;
}

export interface HistoryDetail {
  body: string;
  files: readonly HistoryFile[];
  /** What an attachment about this commit says. */
  about: string;
}

/** Why a commit was not undone; the working copy is as before. */
export interface UndoRefusal {
  reason: string;
  /** For `conflict`: the files later commits changed too. */
  files: readonly string[];
}

export interface GitHistoryPort {
  /** Null when the runtime did not answer. */
  page: (query: string, skip: number) => Promise<HistoryPage | null>;
  commit: (id: string) => Promise<HistoryDetail | null>;
  undo: (id: string) => Promise<{ made: string } | UndoRefusal>;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number => (typeof value === "number" ? value : 0);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function readCommit(raw: unknown): HistoryCommit[] {
  if (!isRecord(raw) || typeof raw.id !== "string") return [];
  return [
    {
      id: raw.id,
      shortId: text(raw.shortId),
      title: text(raw.title),
      author: text(raw.author),
      time: count(raw.time),
      unpushed: raw.unpushed === true
    }
  ];
}

function readFile(raw: unknown): HistoryFile[] {
  if (!isRecord(raw) || typeof raw.path !== "string") return [];
  return [
    {
      path: raw.path,
      patch: text(raw.patch),
      insertions: count(raw.insertions),
      deletions: count(raw.deletions),
      tooLarge: raw.tooLarge === true
    }
  ];
}

export function readHistoryPage(raw: unknown): HistoryPage | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  return {
    repo: raw.repo === true,
    commits: list(raw.commits).flatMap(readCommit),
    more: raw.more === true
  };
}

export function readHistoryDetail(raw: unknown): HistoryDetail | null {
  if (!isRecord(raw) || raw.success !== true) return null;
  return {
    body: text(raw.body),
    files: list(raw.files).flatMap(readFile),
    about: text(raw.about)
  };
}

export function readUndo(raw: unknown): { made: string } | UndoRefusal {
  if (!isRecord(raw)) return { reason: "failed", files: [] };
  if (raw.success === true) return { made: text(raw.hash) };
  return {
    reason: text(raw.reason),
    files: list(raw.files).filter((file): file is string => typeof file === "string")
  };
}

/** A fresh first page over the list on screen: the pages loaded below stay while the first is unchanged. */
export function refreshedHistory(shown: HistoryPage | null, first: HistoryPage): HistoryPage {
  if (!shown || shown.repo !== first.repo) return first;
  const same =
    shown.commits.length >= first.commits.length &&
    (first.commits.length > 0 || shown.commits.length === 0) &&
    first.commits.every(
      (commit, i) =>
        commit.id === shown.commits[i]?.id && commit.unpushed === shown.commits[i]?.unpushed
    );
  return same ? shown : first;
}
