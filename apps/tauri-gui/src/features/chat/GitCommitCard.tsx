/**
 * The commit before it happens, over the git strip (Swift `GitCommitCard`): its
 * message, written by Mokun and open to change, and the files that go in.
 */

import { useId, type JSX } from "react";
import { basename, parentPath } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { DialogActions } from "../../ui/primitives/DialogActions.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { DiffStatBadges } from "./TurnFilesChangedParts.js";
import {
  useGitCommit,
  type GitCommitFile,
  type GitCommitModel,
  type GitCommitPort
} from "./use-git-commit.js";

// @provenance design
const FILE_ROW_HEIGHT = 26;
/**
 * The half row at the end says that the list goes on.
 * @provenance design
 */
const FILE_LIST_HEIGHT = 6.5 * FILE_ROW_HEIGHT;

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
  const leftOut = files.length - model.chosen.length;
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
              onChange={model.toggleAll}
            />
            {uiText("changesReview.allFiles")}
          </label>
          {leftOut > 0 ? (
            <span>{uiText("changesReview.notIncluded", { count: leftOut })}</span>
          ) : null}
        </div>
      ) : null}
      <ScrollArea style={{ maxHeight: FILE_LIST_HEIGHT }}>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {files.map((file) => (
            <FileRow
              key={file.path}
              mode={mode}
              file={file}
              included={model.chosen.includes(file.path)}
              onToggle={() => model.toggle(file.path)}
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
        rows={3}
        aria-label={uiText("changesReview.messageLabel")}
        placeholder={uiText(writing ? "changesReview.writing" : "changesReview.messagePlaceholder")}
        value={model.message}
        onChange={(event) => model.edit(event.target.value)}
      />
    </div>
  );
}

function FileRow({
  mode,
  file,
  included,
  onToggle
}: {
  mode: ThemeMode;
  file: GitCommitFile;
  included: boolean;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const aside = file.otherChanges ? uiText("changesReview.otherChanges") : parentPath(file.path);
  const clipped = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <li
      title={file.path}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: FILE_ROW_HEIGHT,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
        <input type="checkbox" className="cx-checkbox" checked={included} onChange={onToggle} />
        <span
          style={{
            ...clipped,
            flexShrink: 0,
            maxWidth: "70%",
            color: included ? palette.ink : palette.inkMuted,
            textDecoration: file.change === "deleted" ? "line-through" : undefined
          }}
        >
          {basename(file.path)}
        </span>
        {aside ? <span style={clipped}>{aside}</span> : null}
      </label>
      {file.change === "modified" ? null : (
        <span style={sizeStyle("badge", "semibold")}>{uiText(`changesReview.${file.change}`)}</span>
      )}
      <DiffStatBadges mode={mode} additions={file.insertions} deletions={file.deletions} />
    </li>
  );
}

function CommitActions({ mode, model, onClose }: BodyProps): JSX.Element {
  const count = model.chosen.length;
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
