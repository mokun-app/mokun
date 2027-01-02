/** Per-file review of one answer (Swift `AnswerChanges`): Undo, Redo, Open, and comments on lines. */

import { useMemo, type JSX } from "react";
import type { ChangesReview } from "../../application/changes-review.js";
import type { TurnFilesChangedFileView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { ChangedFileCard, ChangedFileList } from "./ChangedFileCard.js";
import { ToolDiffView } from "./ToolDiffView.js";
import { DiffStatBadges, linkButtonStyle } from "./TurnFilesChangedParts.js";
import {
  useChangesReview,
  type ChangesReviewActions,
  type ChangesReviewModel
} from "./use-changes-review.js";

export function AnswerChanges({
  mode,
  chat,
  review,
  actions,
  isOpen,
  onToggle
}: {
  mode: ThemeMode;
  chat: string | null;
  review: ChangesReview;
  actions: ChangesReviewActions;
  isOpen: (path: string) => boolean;
  onToggle: (path: string) => void;
}): JSX.Element {
  const model = useChangesReview(review, actions);
  const focus = useMemo(
    () => (review.focus === null ? null : { path: review.focus, nonce: review.id }),
    [review]
  );
  return (
    <>
      {model.failure ? (
        <div style={{ padding: "12px 12px 0" }}>
          <InlineError mode={mode}>{model.failure}</InlineError>
        </div>
      ) : null}
      <ChangedFileList focus={focus}>
        {review.files.map((file) => (
          <ChangedFileCard
            key={file.path}
            mode={mode}
            path={file.path}
            open={isOpen(file.path)}
            undone={model.undone.has(file.path)}
            onToggle={() => onToggle(file.path)}
            actions={<AnswerActions mode={mode} model={model} file={file} />}
          >
            <AnswerDiff mode={mode} chat={chat} model={model} path={file.path} />
          </ChangedFileCard>
        ))}
      </ChangedFileList>
    </>
  );
}

function AnswerDiff({
  mode,
  chat,
  model,
  path
}: {
  mode: ThemeMode;
  chat: string | null;
  model: ChangesReviewModel;
  path: string;
}): JSX.Element {
  const diff = model.diffs[path];
  if (diff) return <ToolDiffView mode={mode} diff={diff} path={path} commenting={{ chat, path }} />;
  return (
    <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
      {uiText(model.hydrating ? "chat.filesChanged.loadingDiffs" : "chat.canvas.noChangesToShow")}
    </span>
  );
}

function AnswerActions({
  mode,
  model,
  file
}: {
  mode: ThemeMode;
  model: ChangesReviewModel;
  file: TurnFilesChangedFileView;
}): JSX.Element {
  const palette = paletteFor(mode);
  const undone = model.undone.has(file.path);
  const pending = model.pendingPath === file.path;
  const moveLabel = undone
    ? uiText(pending ? "changesReview.redoing" : "changesReview.redo")
    : uiText(pending ? "chat.filesChanged.undoing" : "chat.filesChanged.undo");
  return (
    <>
      {undone ? (
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkMuted }}>
          {uiText(
            model.stashed.has(file.path) ? "chat.filesChanged.stashed" : "chat.filesChanged.undone"
          )}
        </span>
      ) : (
        <>
          <DiffStatBadges mode={mode} additions={file.additions} deletions={file.deletions} />
          <button
            type="button"
            className="cx-chrome-btn"
            onClick={() => model.open(file)}
            style={linkButtonStyle(palette.accent)}
          >
            {uiText("chat.common.open")}
          </button>
        </>
      )}
      {model.canMove && !model.discarded.has(file.path) ? (
        <button
          type="button"
          className="cx-chrome-btn"
          disabled={model.pendingPath !== null}
          onClick={() => void model.move(file, undone)}
          style={linkButtonStyle(undone ? palette.accent : palette.danger, pending)}
        >
          {moveLabel}
        </button>
      ) : null}
    </>
  );
}
