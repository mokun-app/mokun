/**
 * The commit before it happens, over the git strip (Swift `GitCommitCard`): its
 * message, written by Mokun and open to change, and the files that go in.
 */

import { useId, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { DialogActions } from "../../ui/primitives/DialogActions.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { FILE_ROW_HEIGHT, GitCommitFileRow } from "./GitCommitFileRow.js";
import {
  useGitCommit,
  type GitCommitFile,
  type GitCommitModel,
  type GitCommitPort
} from "./use-git-commit.js";

/**
 * The half row at the end says that the list goes on.
 * @provenance design
 */
const FILE_LIST_HEIGHT = 6.5 * FILE_ROW_HEIGHT;
/**
 * With a file opened, room for a change and the lines around it.
 * @provenance design
 */
const OPENED_LIST_HEIGHT = 14.5 * FILE_ROW_HEIGHT;

export function GitCommitCard({
  mode,
  branch,
  port,
  onClose
}: {
  mode: ThemeMode;
  branch: string | null;
  port: GitCommitPort;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const model = useGitCommit(port, onClose);
  const title = branch
    ? uiText("changesReview.commitTo", { branch })
    : uiText("changesReview.commit");
  return (
    <section
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        onClose();
      }}
      style={{
        display: "grid",
        gap: 12,
        padding: 14,
        marginBottom: 6,
        borderRadius: radii.panel,
        border: `1px solid ${palette.border}`,
        background: palette.panelBackground
      }}
    >
      <h2
        style={{
          margin: 0,
          ...sizeStyle("body", "semibold"),
          color: palette.ink,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {title}
      </h2>
      <CommitBody mode={mode} model={model} onClose={onClose} />
    </section>
  );
}

interface BodyProps {
  mode: ThemeMode;
  model: GitCommitModel;
  onClose: () => void;
}

function CommitBody({ mode, model, onClose }: BodyProps): JSX.Element {
  const { files, notice } = model;
  if (files === null) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Spinner size="mini" tone="muted" />
        <Notice mode={mode} text={uiText("changesReview.reading")} />
      </div>
    );
  }
  if (files.length === 0) {
    return (
      <>
        <Notice mode={mode} text={notice ?? uiText("changesReview.nothing")} />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button mode={mode} variant="secondary" size="compact" onClick={onClose}>
            {uiText("shell.modal.close")}
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <MessageField mode={mode} model={model} />
      <CommitFiles mode={mode} model={model} files={files} />
      {notice ? <Notice mode={mode} text={notice} /> : null}
      <CommitActions mode={mode} model={model} onClose={onClose} />
    </>
  );
}

function CommitFiles({
  mode,
  model,
  files
}: Pick<BodyProps, "mode" | "model"> & { files: readonly GitCommitFile[] }): JSX.Element {
  // The list scrolls, and the files left out stand at its end.
  const leftOut = files.length - model.chosen.paths.length;
  const opened = files.some((file) => model.isOpen(file.path));
  const indent = files.some((file) => file.divisible);
  return (
    <div>
      {files.length > 1 ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            height: FILE_ROW_HEIGHT,
            ...sizeStyle("caption"),
            color: paletteFor(mode).inkMuted
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              ...sizeStyle("caption", "semibold")
            }}
          >
            <input
              type="checkbox"
              className="cx-checkbox"
              checked={model.includesAll}
              ref={(box) => {
                if (box) box.indeterminate = model.includesSome && !model.includesAll;
              }}
              onChange={model.toggleAll}
            />
            {uiText("changesReview.allFiles")}
          </label>
          {leftOut > 0 ? (
            <span>{uiText("changesReview.notIncluded", { count: leftOut })}</span>
          ) : null}
        </div>
      ) : null}
      <ScrollArea style={{ maxHeight: opened ? OPENED_LIST_HEIGHT : FILE_LIST_HEIGHT }}>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {files.map((file) => (
            <GitCommitFileRow
              key={file.path}
              mode={mode}
              file={file}
              model={model}
              indent={indent}
            />
          ))}
        </ul>
      </ScrollArea>
    </div>
  );
}

function Notice({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <p
      role="status"
      style={{ margin: 0, ...sizeStyle("caption"), color: paletteFor(mode).inkSecondary }}
    >
      {text}
    </p>
  );
}

function MessageField({ mode, model }: Pick<BodyProps, "mode" | "model">): JSX.Element {
  const id = useId();
  const writing = model.busy === "writing";
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label
        htmlFor={id}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          ...sizeStyle("caption", "semibold"),
          color: paletteFor(mode).inkMuted
        }}
      >
        {uiText(model.drafted ? "changesReview.messageDrafted" : "changesReview.message")}
        {writing ? <Spinner size="mini" tone="muted" /> : null}
      </label>
      <TextArea
        id={id}
        mode={mode}
        fluid
        rows={4}
        style={MESSAGE_ROOM}
        aria-label={uiText("changesReview.messageLabel")}
        placeholder={uiText(writing ? "changesReview.writing" : "changesReview.messagePlaceholder")}
        value={model.message}
        onChange={(event) => model.edit(event.target.value)}
      />
    </div>
  );
}

/** Room for a usual message, and more for a longer one: no line of it stays unseen. */
const MESSAGE_ROOM = { fieldSizing: "content", minHeight: "5lh", maxHeight: "13lh" } as const;

function CommitActions({ mode, model, onClose }: BodyProps): JSX.Element {
  const count = model.chosen.paths.length;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <Button
        mode={mode}
        variant="secondary"
        size="compact"
        disabled={model.busy !== null || count === 0}
        onClick={() => void model.write()}
      >
        {uiText("changesReview.writeAgain")}
      </Button>
      <span style={{ flex: 1 }} />
      <DialogActions>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={model.busy === "committing"}
          onClick={onClose}
        >
          {uiText("chat.common.cancel")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          disabled={!model.canCommit}
          onClick={() => void model.commit()}
        >
          {uiText("changesReview.commitFiles", { count })}
        </Button>
      </DialogActions>
    </div>
  );
}
