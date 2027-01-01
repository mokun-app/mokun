/** A commit the user looks over before it happens: its files, and its message written by Mokun first (Swift `GitCommitModel`). */

import { useEffect, useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  sameChoice,
  useFileChoice,
  type GitCommitChoice,
  type GitCommitHunk
} from "./git-commit-choice.js";

/** One file a commit can hold (runtime `ipc/workspace-git-commit.ts`). */
export interface GitCommitFile {
  path: string;
  change: "added" | "modified" | "deleted";
  insertions: number;
  deletions: number;
  /** Its size, for a file whose lines are not counted. */
  bytes?: number;
  /** Part of the commit unless the user says otherwise. */
  included: boolean;
  /** It may hold credentials, so choosing all files leaves it out. */
  sensitive?: boolean;
  /** The chat changed it on top of open work that is not the chat's. */
  otherChanges?: boolean;
  /** Of such a file, the hunks that are the chat's alone: the card starts with these. */
  chatHunks?: string[];
  /** Its hunks can be chosen one by one. */
  divisible?: boolean;
}

interface GitCommitRefusal {
  reason: string;
  identityMissing?: boolean;
  /** Why the commit cannot finish the merge yet. */
  unfinishedMerge?: { conflicts: string[]; leftOut: string[] };
}

export type GitCommitOutcome = { ok: true } | ({ ok: false } & GitCommitRefusal);

export interface GitCommitPort {
  files: () => Promise<{ files: GitCommitFile[] } | { reason: string }>;
  hunks: (path: string) => Promise<{ hunks: GitCommitHunk[] } | { reason: string }>;
  /** The message Mokun wrote; null when it could not. */
  draft: (choice: GitCommitChoice) => Promise<string | null>;
  commit: (choice: GitCommitChoice, message: string) => Promise<GitCommitOutcome>;
}

interface CommitDraft {
  text: string;
  /** What the message is about. */
  choice: GitCommitChoice;
}

/** The message field: Mokun's draft until the user changes it. */
function useCommitMessage() {
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<CommitDraft | null>(null);
  const written = useRef("");
  const edit = (text: string): void => {
    written.current = text;
    setMessage(text);
  };
  const adopt = (next: CommitDraft): void => {
    setDraft(next);
    edit(next.text);
  };
  /** What Mokun's message is about, while it stands untouched. */
  const described = draft !== null && message === draft.text ? draft.choice : null;
  return { message, described, written, edit, adopt };
}

function refusalText({ reason, identityMissing, unfinishedMerge }: GitCommitRefusal) {
  const { conflicts = [], leftOut = [] } = unfinishedMerge ?? {};
  if (conflicts.length > 0)
    return uiText("changesReview.mergeConflicts", { files: conflicts.join(", ") });
  if (leftOut.length > 0)
    return uiText("changesReview.mergeLeftOut", { files: leftOut.join(", ") });
  if (identityMissing) return uiText("changesReview.identityMissing");
  return reason || uiText("changesReview.commitFailed");
}

function sayCommitted(message: string): void {
  const subject = message.trim().split("\n", 1)[0]?.trim() ?? "";
  showToast(uiText("changesReview.committed", { subject }), { isError: false });
}

/** A message for `choice`, asked for again while `wanted` is another one; none ends it. */
async function draftFor(
  port: GitCommitPort,
  choice: GitCommitChoice,
  wanted: () => GitCommitChoice | null
): Promise<CommitDraft | null> {
  const text = await port.draft(choice).catch(() => null);
  const now = wanted();
  return now === null || now.paths.length === 0 || sameChoice(now, choice)
    ? text === null
      ? null
      : { text, choice }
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

/**
 * How long the files stay as they are before Mokun's own message follows them.
 * @provenance design
 */
const CHOICE_PAUSE_MS = 700;

/** Mokun's own message follows the files: once the ticking pauses it is written for what is chosen now. */
function useMessageFollowsChoice(
  chosen: GitCommitChoice,
  described: GitCommitChoice | null,
  write: (choice: GitCommitChoice) => Promise<void>
): void {
  const latestWrite = useLatest(write);
  const stale = described !== null && chosen.paths.length > 0 && !sameChoice(chosen, described);
  const key = JSON.stringify(chosen);
  useEffect(() => {
    if (!stale) return;
    const timer = setTimeout(() => void latestWrite.current(chosen), CHOICE_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [stale, key]);
}

export function useGitCommit(port: GitCommitPort, onCommitted: () => void) {
  const [files, setFiles] = useState<readonly GitCommitFile[] | null>(null);
  const choice = useFileChoice(files ?? [], port.hunks);
  const { chosen } = choice;
  const { message, described, written, edit, adopt } = useCommitMessage();
  const [busy, setBusy] = useState<"writing" | "committing" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closed = useRef(false);
  const latest = useLatest(chosen);

  /** Asks for a message for what is chosen. What the user types meanwhile stays. */
  const write = async (asked: GitCommitChoice = chosen): Promise<void> => {
    if (asked.paths.length === 0 || busy !== null) return;
    setBusy("writing");
    setNotice(null);
    const before = written.current;
    const wanted = (): GitCommitChoice | null =>
      closed.current || written.current !== before ? null : latest.current;
    const draft = await draftFor(port, asked, wanted);
    if (closed.current) return;
    setBusy(null);
    if (written.current !== before) return;
    if (draft === null) setNotice(uiText("changesReview.writeFailed"));
    else adopt(draft);
  };
  useMessageFollowsChoice(chosen, busy === null ? described : null, write);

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
      await write(choice.start(found.files));
    })();
    return () => {
      closed.current = true;
    };
    // The card is one look at the changes; opening it again reads them anew.
  }, []);

  const canCommit = chosen.paths.length > 0 && busy === null && message.trim() !== "";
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
    ...choice,
    message,
    /** The message in the field is Mokun's, untouched. */
    drafted: described !== null,
    busy,
    notice,
    canCommit,
    edit,
    write: () => write(),
    commit
  };
}

export type GitCommitModel = ReturnType<typeof useGitCommit>;
