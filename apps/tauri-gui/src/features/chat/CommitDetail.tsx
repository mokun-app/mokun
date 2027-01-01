/** One commit: who made it when, what can be done with it, and its files with their lines. */

import { useEffect, useState, type JSX } from "react";
import type {
  GitHistoryPort,
  HistoryCommit,
  HistoryDetail,
  HistoryFile,
  UndoRefusal
} from "../../application/git-history.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { paletteFor, roleStyle, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { relativeOpened } from "../welcome/WelcomeRecentSpaceRow.js";
import { ChangedFileCard } from "./ChangedFileCard.js";
import { ToolDiffView } from "./ToolDiffView.js";
import { DiffStatBadges } from "./TurnFilesChangedParts.js";

const REFUSALS = {
  conflict: "commitHistory.undoConflict",
  local_changes: "commitHistory.undoLocalChanges",
  nothing_left: "commitHistory.undoNothingLeft",
  unfinished: "commitHistory.undoUnfinished",
  not_on_branch: "commitHistory.undoNotOnBranch",
  identity: "commitHistory.undoIdentity",
  running: "commitHistory.undoRunning"
} as const;

export function undoRefusalText({ reason, files }: UndoRefusal): string {
  const known = Object.hasOwn(REFUSALS, reason);
  if (!known) return uiText("commitHistory.undoFailed");
  return uiText(REFUSALS[reason as keyof typeof REFUSALS], { files: files.join(", ") });
}

/** The commit's text as a file: what the composer attaches. */
export function commitAttachment(commit: HistoryCommit, about: string): File {
  const name = uiText("commitHistory.attachment", { id: commit.shortId });
  return new File([about], `${name}.txt`, { type: "text/plain" });
}

interface CommitDetailProps {
  mode: ThemeMode;
  commit: HistoryCommit;
  port: GitHistoryPort;
  onAttach: (file: File) => void;
  /** Present where the commit stands in the list's place. */
  onBack?: (() => void) | undefined;
  onUndone: (made: string) => void;
}

/** The commit's files; undefined while they are read, null when that failed. */
function useDetail(port: GitHistoryPort, id: string): HistoryDetail | null | undefined {
  const [detail, setDetail] = useState<HistoryDetail | null>();
  // The port is made anew with each render of the shell; a commit never changes.
  const [read] = useState(() => port.commit);
  useEffect(() => {
    let left = false;
    void read(id).then((answer) => {
      if (!left) setDetail(answer);
    });
    return () => {
      left = true;
    };
  }, [read, id]);
  return detail;
}

export function CommitDetail(props: CommitDetailProps): JSX.Element {
  const { mode, commit } = props;
  const palette = paletteFor(mode);
  const detail = useDetail(props.port, commit.id);
  const when = new Date(commit.time).toLocaleString(formatLocale);
  return (
    <article
      aria-label={commit.title}
      style={{
        flex: "8 1 0",
        minWidth: 0,
        overflowY: "auto",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8
      }}
    >
      {props.onBack ? (
        <div>
          <Button mode={mode} variant="secondary" size="compact" onClick={props.onBack}>
            {uiText("commitHistory.back")}
          </Button>
        </div>
      ) : null}
      <h3 style={{ margin: 0, ...roleStyle("body", "semibold"), color: palette.ink }}>
        {commit.title}
      </h3>
      <span title={when} style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {commit.author} · {relativeOpened(commit.time)} · <code>{commit.shortId}</code>
      </span>
      {detail?.body ? (
        <p
          style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary
          }}
        >
          {detail.body}
        </p>
      ) : null}
      <CommitActions {...props} detail={detail ?? null} />
      {detail === null ? (
        <EmptyState mode={mode} compact role="alert" text={uiText("commitHistory.unavailable")} />
      ) : null}
      {detail?.files.map((file) => (
        <CommitFileCard key={file.path} mode={mode} file={file} />
      ))}
    </article>
  );
}

function CommitActions({
  mode,
  commit,
  port,
  onAttach,
  onUndone,
  detail
}: CommitDetailProps & { detail: HistoryDetail | null }): JSX.Element {
  const confirm = useConfirmAlert(mode);
  const [copied, flashCopied] = useTransientFlag();
  const [undoing, setUndoing] = useState(false);
  const [refusal, setRefusal] = useState<UndoRefusal | null>(null);
  const undo = async (): Promise<void> => {
    setUndoing(true);
    setRefusal(null);
    const answer = await port.undo(commit.id);
    setUndoing(false);
    if ("made" in answer) onUndone(answer.made);
    else setRefusal(answer);
  };
  const askUndo = (): void =>
    confirm.ask({
      actionId: "commit.undo",
      title: uiText("commitHistory.undoTitle"),
      message: uiText("commitHistory.undoMessage", { title: commit.title }),
      confirmLabel: uiText("commitHistory.undoConfirm"),
      onConfirm: () => void undo()
    });
  const button = { mode, variant: "secondary", size: "compact" } as const;
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button
          {...button}
          disabled={!detail}
          onClick={() => detail && onAttach(commitAttachment(commit, detail.about))}
        >
          {uiText("commitHistory.ask")}
        </Button>
        <Button
          {...button}
          onClick={() => void navigator.clipboard?.writeText(commit.id).then(flashCopied)}
        >
          {uiText(copied ? "inspector.changes.copied" : "commitHistory.copyId")}
        </Button>
        <Button {...button} disabled={undoing} onClick={askUndo}>
          {uiText("commitHistory.undo")}
        </Button>
      </div>
      {refusal ? <InlineError mode={mode}>{undoRefusalText(refusal)}</InlineError> : null}
      {confirm.element}
    </>
  );
}

function CommitFileCard({ mode, file }: { mode: ThemeMode; file: HistoryFile }): JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <ChangedFileCard
      mode={mode}
      path={file.path}
      open={open}
      onToggle={() => setOpen(!open)}
      actions={
        <DiffStatBadges mode={mode} additions={file.insertions} deletions={file.deletions} />
      }
    >
      {file.patch.includes("\n@@") ? (
        <ToolDiffView mode={mode} diff={file.patch} path={file.path} />
      ) : (
        <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
          {uiText(file.tooLarge ? "commitHistory.tooLarge" : "inspector.changes.noHunksDetail")}
        </span>
      )}
    </ChangedFileCard>
  );
}
