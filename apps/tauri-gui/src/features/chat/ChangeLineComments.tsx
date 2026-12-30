/**
 * Comments on the lines of a change (Swift `ChangeLineComments`): the number of
 * a line opens a field under it, a kept comment stands there as a card, and the
 * composer holds all of them in one chip until the next message takes them.
 */

import type { CSSProperties, JSX } from "react";
import {
  addComment,
  beginComment,
  changeLineKey,
  removeComment,
  setCommentDraft,
  useCommentDraft,
  useWaitingComments,
  type ChangeComment,
  type ChangeLine
} from "../../application/changes-review.js";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { DiffLine, DiffRow } from "./tool-diff-rows.js";

/** Whose comments a diff takes: absent, its lines are only shown. */
export interface LineCommenting {
  chat: string | null;
  path: string;
}

function placeOf(commenting: LineCommenting, line: DiffLine): ChangeLine {
  return { path: commenting.path, line: line.number, kind: line.kind, code: line.text };
}

/** The lines a side-by-side row can be commented at; an unchanged line is one place, on its new side. */
export function commentLines(row: DiffRow): DiffLine[] {
  const { before, after } = row;
  if (before?.kind === "context") return [after ?? before];
  return [before, after].filter((line): line is DiffLine => line !== null);
}

/** Opens the comment field of a line, unless the click ended a text selection. */
export function commentClick(
  commenting: LineCommenting | undefined,
  line: DiffLine | null
): (() => void) | undefined {
  if (!commenting || !line) return undefined;
  return () => {
    if (window.getSelection()?.isCollapsed === false) return;
    beginComment(commenting.chat, placeOf(commenting, line));
  };
}

/** A line's number; where comments are taken, the keyboard's way to its field. */
export function LineNumber({
  line,
  target,
  commenting,
  style
}: {
  line: DiffLine | null;
  /** The line a comment lands on, when that is another side's. */
  target?: DiffLine | null;
  commenting: LineCommenting | undefined;
  style: CSSProperties;
}): JSX.Element {
  const place = target ?? line;
  if (!commenting || !line || !place) return <span style={style}>{line?.number ?? ""}</span>;
  const label = uiText("changesReview.commentOnLine", { line: place.number });
  return (
    <button
      type="button"
      className="cx-diff-line-number"
      aria-label={label}
      title={label}
      style={{ ...style, font: "inherit" }}
    >
      {line.number}
    </button>
  );
}

/** What stands under a row: the kept comments and the open field of each of its lines. */
export function LineComments({
  mode,
  commenting,
  lines
}: {
  mode: ThemeMode;
  commenting: LineCommenting | undefined;
  lines: readonly DiffLine[];
}): JSX.Element | null {
  if (!commenting) return null;
  return (
    <>
      {lines.map((line) => (
        <PlaceComments
          key={line.kind}
          mode={mode}
          chat={commenting.chat}
          place={placeOf(commenting, line)}
        />
      ))}
    </>
  );
}

interface PlaceProps {
  mode: ThemeMode;
  chat: string | null;
  place: ChangeLine;
}

function PlaceComments({ mode, chat, place }: PlaceProps): JSX.Element | null {
  const key = changeLineKey(place);
  const kept = useWaitingComments(chat).filter((comment) => changeLineKey(comment.place) === key);
  const draft = useCommentDraft(chat, place);
  if (kept.length === 0 && draft === undefined) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8 }}>
      {kept.map((comment) => (
        <CommentCard key={comment.id} mode={mode} chat={chat} comment={comment} />
      ))}
      {draft === undefined ? null : (
        <CommentField mode={mode} chat={chat} place={place} draft={draft} />
      )}
    </div>
  );
}

function cardStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    padding: 10,
    borderRadius: radii.row,
    border: `1px solid ${palette.borderSoft}`,
    background: palette.panelBackground,
    fontFamily: fontStacks.chrome,
    ...sizeStyle("bodySmall"),
    color: palette.ink
  };
}

function LineLabel({ mode, line }: { mode: ThemeMode; line: number }): JSX.Element {
  return (
    <span style={{ ...sizeStyle("badge", "semibold"), color: paletteFor(mode).inkMuted }}>
      {uiText("changesReview.line", { line })}
    </span>
  );
}

function CommentCard({
  mode,
  chat,
  comment
}: {
  mode: ThemeMode;
  chat: string | null;
  comment: ChangeComment;
}): JSX.Element {
  const label = uiText("changesReview.removeComment");
  return (
    <div style={{ ...cardStyle(mode), display: "flex", alignItems: "flex-start", gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <LineLabel mode={mode} line={comment.place.line} />
        <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{comment.text}</span>
      </div>
      <button
        type="button"
        className="cx-chrome-btn"
        aria-label={label}
        title={label}
        onClick={() => removeComment(chat, comment.id)}
        style={{ display: "inline-flex", padding: 4, color: paletteFor(mode).inkMuted }}
      >
        <PhosphorGlyph id="x" size={iconSizes.caption} />
      </button>
    </div>
  );
}

function CommentField({ mode, chat, place, draft }: PlaceProps & { draft: string }): JSX.Element {
  const cancel = (): void => setCommentDraft(chat, place, null);
  return (
    <div style={{ ...cardStyle(mode), display: "grid", gap: 8 }}>
      <LineLabel mode={mode} line={place.line} />
      <TextArea
        mode={mode}
        fluid
        autoFocus
        rows={2}
        value={draft}
        aria-label={uiText("changesReview.commentOnLine", { line: place.line })}
        placeholder={uiText("changesReview.placeholder")}
        onChange={(event) => setCommentDraft(chat, place, event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            cancel();
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            addComment(chat, place);
          }
        }}
      />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button mode={mode} variant="secondary" size="compact" onClick={cancel}>
          {uiText("chat.common.cancel")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          disabled={draft.trim() === ""}
          onClick={() => addComment(chat, place)}
        >
          {uiText("changesReview.add")}
        </Button>
      </div>
    </div>
  );
}

/** What the composer's chip says for `comments`. */
export function commentsSummary(comments: readonly ChangeComment[]): string {
  const files = new Set(comments.map((comment) => comment.place.path));
  const [file] = files;
  return files.size === 1 && file !== undefined
    ? uiText("changesReview.countOnFile", { count: comments.length, name: basename(file) })
    : uiText("changesReview.count", { count: comments.length });
}

/** The comments that go with the next message, as one chip of the context strip. */
export function ChangeCommentsChip({
  mode,
  comments,
  onShow,
  onRemove
}: {
  mode: ThemeMode;
  comments: readonly ChangeComment[];
  onShow: () => void;
  onRemove: () => void;
}): JSX.Element {
  const removeLabel = uiText("changesReview.removeComments");
  return (
    <li
      className="cx-ctx-chip"
      style={{ ...chipStyle(mode, { tone: "accent" }), listStyle: "none" }}
    >
      <button
        type="button"
        title={uiText("changesReview.show")}
        onClick={onShow}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          color: "inherit",
          font: "inherit"
        }}
      >
        <PhosphorGlyph id="chat-text" size={iconSizes.control} />
        <span className="cx-bar-text">{commentsSummary(comments)}</span>
      </button>
      <button
        type="button"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
        style={{ display: "inline-flex", padding: 2, color: paletteFor(mode).inkMuted }}
      >
        <PhosphorGlyph id="x" size={iconSizes.caption} />
      </button>
    </li>
  );
}
