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

export function useGitCommit(port: GitCommitPort, onCommitted: () => void) {
  const [files, setFiles] = useState<readonly GitCommitFile[] | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const { message, drafted, written, edit, adopt } = useCommitMessage();
  const [busy, setBusy] = useState<"writing" | "committing" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closed = useRef(false);
  // The files in the order the card lists them.
  const chosen = (files ?? []).map((file) => file.path).filter((path) => !excluded.has(path));

  /** Asks for a message for `paths`. What the user types meanwhile stays. */
  const write = async (paths: readonly string[] = chosen): Promise<void> => {
    if (paths.length === 0 || busy !== null) return;
    setBusy("writing");
    setNotice(null);
    const before = written.current;
    const text = await port.draft(paths).catch(() => null);
    if (closed.current) return;
    setBusy(null);
    if (written.current !== before) return;
    if (text === null) setNotice(uiText("changesReview.writeFailed"));
    else adopt(text);
  };

  useEffect(() => {
    closed.current = false;
    void (async () => {
      const found = await port
        .files()
        .catch(() => ({ reason: uiText("changesReview.readFailed") }));
      if (closed.current) return;
      if ("reason" in found) {
        setFiles([]);
        setNotice(found.reason);
        return;
      }
      const out = found.files.filter((file) => !file.included).map((file) => file.path);
      setFiles(found.files);
      setExcluded(new Set(out));
      await write(found.files.filter((file) => file.included).map((file) => file.path));
    })();
    return () => {
      closed.current = true;
    };
    // The card is one look at the changes; opening it again reads them anew.
  }, []);

  const toggle = (path: string): void => setExcluded(toggled(excluded, path));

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
    write: () => write(),
    commit
  };
}

export type GitCommitModel = ReturnType<typeof useGitCommit>;
