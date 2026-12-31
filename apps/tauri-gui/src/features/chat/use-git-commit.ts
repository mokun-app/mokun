/** A commit the user looks over before it happens: its files, and its message written by Mokun first (Swift `GitCommitModel`). */

import { useEffect, useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import { uiText } from "../../i18n/ui-text.js";

/** One file a commit can hold (runtime `ipc/workspace-git-commit.ts`). */
export interface GitCommitFile {
  path: string;
  change: "added" | "modified" | "deleted";
  insertions: number;
  deletions: number;
  /** Part of the commit unless the user says otherwise. */
  included: boolean;
  /** It may hold credentials, so choosing all files leaves it out. */
  sensitive?: boolean;
  /** The chat changed it on top of open work that is not the chat's. */
  otherChanges?: boolean;
}

export type GitCommitOutcome =
  { ok: true } | { ok: false; reason: string; identityMissing?: boolean };

export interface GitCommitPort {
  files: () => Promise<{ files: GitCommitFile[] } | { reason: string }>;
  /** The message Mokun wrote; null when it could not. */
  draft: (paths: readonly string[]) => Promise<string | null>;
  commit: (paths: readonly string[], message: string) => Promise<GitCommitOutcome>;
}

/** The message field: Mokun's draft until the user changes it. */
function useCommitMessage() {
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const written = useRef("");
  const edit = (text: string): void => {
    written.current = text;
    setMessage(text);
  };
  const adopt = (text: string): void => {
    setDraft(text);
    edit(text);
  };
  return { message, drafted: draft !== null && message === draft, written, edit, adopt };
}

/** The files that go in, in the order the card lists them. */
function chosenPaths(files: readonly GitCommitFile[], excluded: ReadonlySet<string>): string[] {
  return files.map((file) => file.path).filter((path) => !excluded.has(path));
}

function toggled(paths: ReadonlySet<string>, path: string): ReadonlySet<string> {
  const next = new Set(paths);
  if (!next.delete(path)) next.add(path);
  return next;
}

function refusalText({ reason, identityMissing }: { reason: string; identityMissing?: boolean }) {
  if (identityMissing) return uiText("changesReview.identityMissing");
  return reason || uiText("changesReview.commitFailed");
}

function sayCommitted(message: string): void {
  const subject = message.trim().split("\n", 1)[0]?.trim() ?? "";
  showToast(uiText("changesReview.committed", { subject }), { isError: false });
}

/** A message for `paths`, asked for again while `wanted` names other files; no files end it. */
async function draftFor(
  port: GitCommitPort,
  paths: readonly string[],
  wanted: () => readonly string[]
): Promise<string | null> {
  const text = await port.draft(paths).catch(() => null);
  const now = wanted();
  return now.length === 0 || now.join("\0") === paths.join("\0")
    ? text
    : draftFor(port, now, wanted);
}

/** The value of the last render, for work that outlives the one it started in. */
function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** The files a look at the changes starts with. */
async function readFiles(port: GitCommitPort) {
  return port.files().catch(() => ({ reason: uiText("changesReview.readFailed") }));
}

/** Which of `files` go in. */
function useFileChoice(files: readonly GitCommitFile[]) {
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const ordinary = files.filter((file) => !file.sensitive).map((file) => file.path);
  const includesAll = ordinary.every((path) => !excluded.has(path));
  return {
    chosen: chosenPaths(files, excluded),
    start: (found: readonly GitCommitFile[]): void =>
      setExcluded(new Set(found.filter((file) => !file.included).map((file) => file.path))),
    toggle: (path: string): void => setExcluded(toggled(excluded, path)),
    /** Every file, but for those that may hold credentials. */
    includesAll,
    toggleAll: (): void =>
      setExcluded(
        includesAll
          ? new Set(files.map((file) => file.path))
          : new Set([...excluded].filter((path) => !ordinary.includes(path)))
      )
  };
}

export function useGitCommit(port: GitCommitPort, onCommitted: () => void) {
  const [files, setFiles] = useState<readonly GitCommitFile[] | null>(null);
  const { chosen, start, toggle, includesAll, toggleAll } = useFileChoice(files ?? []);
  const { message, drafted, written, edit, adopt } = useCommitMessage();
  const [busy, setBusy] = useState<"writing" | "committing" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closed = useRef(false);
  const latest = useLatest(chosen);

  /** Asks for a message for `paths`. What the user types meanwhile stays. */
  const write = async (paths: readonly string[] = chosen): Promise<void> => {
    if (paths.length === 0 || busy !== null) return;
    setBusy("writing");
    setNotice(null);
    const before = written.current;
    const wanted = (): readonly string[] =>
      closed.current || written.current !== before ? [] : latest.current;
    const text = await draftFor(port, paths, wanted);
    if (closed.current) return;
    setBusy(null);
    if (written.current !== before) return;
    if (text === null) setNotice(uiText("changesReview.writeFailed"));
    else adopt(text);
  };

  useEffect(() => {
    closed.current = false;
    void (async () => {
      const found = await readFiles(port);
      if (closed.current) return;
      if ("reason" in found) {
        setFiles([]);
        setNotice(found.reason);
        return;
      }
      setFiles(found.files);
      start(found.files);
      await write(found.files.filter((file) => file.included).map((file) => file.path));
    })();
    return () => {
      closed.current = true;
    };
    // The card is one look at the changes; opening it again reads them anew.
  }, []);

  const canCommit = chosen.length > 0 && busy === null && message.trim() !== "";
  const commit = async (): Promise<void> => {
    if (!canCommit) return;
    setBusy("committing");
    setNotice(null);
    const outcome = await port
      .commit(chosen, message)
      .catch(() => ({ ok: false as const, reason: "", identityMissing: false }));
    // Said even when the card is gone by now: the commit was made.
    if (outcome.ok) sayCommitted(message);
    if (closed.current) return;
    setBusy(null);
    if (outcome.ok) onCommitted();
    else setNotice(refusalText(outcome));
  };

  return {
    files,
    chosen,
    message,
    /** The message in the field is Mokun's, untouched. */
    drafted,
    busy,
    notice,
    canCommit,
    edit,
    toggle,
    includesAll,
    toggleAll,
    write: () => write(),
    commit
  };
}

export type GitCommitModel = ReturnType<typeof useGitCommit>;
