/**
 * Memory rows (Swift `MemoryViewRows.swift`): the inline edit form and the row
 * that opens in place. Extracted from `MemoryView` along the same domain split
 * Swift uses.
 */

import type { CSSProperties, JSX } from "react";
import { useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextArea, TextField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  iconSizes,
  inkStyle,
  paletteFor,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  MEMORY_CATEGORIES,
  categoryLabel,
  isMemorySummary,
  memoryCategoryColor,
  memoryCategoryGlyph,
  memoryRowMeta,
  memoryRowNote,
  type MemoryDraft,
  type MemoryEntry
} from "./memory-model.js";

/** Title column: one leading edge for every row's text (Swift `MemoryListMetrics`). @provenance design */
const TITLE_WIDTH = 176;
/** Lines of text a closed row shows. @provenance design */
const CLOSED_LINES = 2;

/** The memory form: the fields of `entry` while editing one, an empty form with a category while adding. */
export function EditForm({
  mode,
  entry,
  onSave,
  onCancel
}: {
  mode: ThemeMode;
  entry?: MemoryEntry;
  onSave: (fields: MemoryDraft) => void;
  onCancel: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [category, setCategory] = useState<string>(entry?.category ?? MEMORY_CATEGORIES[0]);
  const [topic, setTopic] = useState(entry?.topic ?? "");
  const [content, setContent] = useState(entry?.content ?? "");
  const [tagsText, setTagsText] = useState(entry?.tags.join(", ") ?? "");
  const field = (label: string, input: JSX.Element): JSX.Element => (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={inkStyle(palette.inkMuted, "body", "semibold")}>{label}</span>
      {input}
    </label>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "10px 0" }}>
      {entry
        ? null
        : field(
            uiText("memory.row.category"),
            <PopupMenuButton
              mode={mode}
              variant="bezel"
              ariaLabel={uiText("memory.row.categoryLabel")}
              options={MEMORY_CATEGORIES.map((value) => ({ value, label: categoryLabel(value) }))}
              value={category}
              onSelect={setCategory}
              align="start"
            />
          )}
      {field(
        uiText("memory.row.topic"),
        <TextField
          mode={mode}
          fluid
          aria-label={uiText("memory.row.topicLabel")}
          value={topic}
          onChange={(event) => setTopic(event.target.value)}
        />
      )}
      {field(
        uiText("memory.row.content"),
        <TextArea
          mode={mode}
          fluid
          aria-label={uiText("memory.row.contentLabel")}
          value={content}
          rows={5}
          onChange={(event) => setContent(event.target.value)}
          style={{ minHeight: 120 }}
        />
      )}
      {field(
        uiText("memory.row.tags"),
        <TextField
          mode={mode}
          fluid
          aria-label={uiText("memory.row.tagsLabel")}
          value={tagsText}
          placeholder={uiText("memory.row.tagsPlaceholder")}
          onChange={(event) => setTagsText(event.target.value)}
        />
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button mode={mode} variant="ghost" onClick={onCancel}>
          {uiText("memory.row.cancel")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          disabled={topic.trim().length === 0 || content.trim().length === 0}
          onClick={() =>
            onSave({
              category,
              topic: topic.trim(),
              content: content.trim(),
              tags: tagsText
                .split(",")
                .map((tag) => tag.trim())
                .filter((tag) => tag.length > 0)
            })
          }
        >
          {uiText("memory.row.save")}
        </Button>
      </div>
    </div>
  );
}

export interface MemoryRowProps {
  mode: ThemeMode;
  entry: MemoryEntry;
  open: boolean;
  /** The list is too narrow for two columns: the title stands over the text. */
  stacked: boolean;
  isDeleting: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** A click that ends a text selection copies, it does not close the row. */
function selectsText(): boolean {
  return (window.getSelection()?.toString().length ?? 0) > 0;
}

/**
 * One memory of a `SettingsCard` (Swift `MemoryRowView`): its category's glyph, the title column and the text
 * column. A click opens the row in place: the whole text, then where the memory comes from. The title is the
 * button for the keyboard; the text stays selectable.
 */
export function MemoryRow(props: MemoryRowProps): JSX.Element {
  const { mode, entry, open, stacked, onToggle } = props;
  const category = entry.category ?? "";
  return (
    <div
      role="listitem"
      className="cx-hover-row"
      onClick={() => {
        if (!selectsText()) onToggle();
      }}
      style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 0 }}
    >
      <span
        {...(category
          ? { role: "img", "aria-label": categoryLabel(category), title: categoryLabel(category) }
          : { "aria-hidden": true })}
        style={{
          display: "inline-flex",
          justifyContent: "center",
          width: iconSizes.large,
          marginTop: 1,
          flexShrink: 0,
          color: memoryCategoryColor(category, mode)
        }}
      >
        <PhosphorGlyph id={memoryCategoryGlyph(category)} size={iconSizes.toolbar} />
      </span>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: stacked ? "column" : "row",
          gap: stacked ? 4 : 16
        }}
      >
        <RowTitle mode={mode} entry={entry} open={open} stacked={stacked} onToggle={onToggle} />
        <RowText mode={mode} entry={entry} open={open} />
      </div>
      <RowActions {...props} />
    </div>
  );
}

function clamp(open: boolean): CSSProperties {
  return open
    ? {}
    : {
        display: "-webkit-box",
        WebkitLineClamp: CLOSED_LINES,
        WebkitBoxOrient: "vertical",
        overflow: "hidden"
      };
}

function RowTitle({
  mode,
  entry,
  open,
  stacked,
  onToggle
}: Pick<MemoryRowProps, "mode" | "entry" | "open" | "stacked" | "onToggle">): JSX.Element {
  const summary = isMemorySummary(entry);
  // The opened row says the confidence in full below its text.
  const note = open && !summary ? null : memoryRowNote(entry);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        minWidth: 0,
        ...(stacked ? {} : { width: TITLE_WIDTH, flexShrink: 0 })
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        style={{
          ...inkStyle(paletteFor(mode).ink, "body", "medium"),
          textAlign: "start",
          overflowWrap: "anywhere",
          ...clamp(open)
        }}
      >
        {entry.topic || uiText("memory.row.untitled")}
      </button>
      {note ? (
        <span
          {...(summary ? { title: uiText("memory.row.summaryHelp") } : {})}
          style={tierStyle(mode, "detail")}
        >
          {note}
        </span>
      ) : null}
    </div>
  );
}

function RowText({
  mode,
  entry,
  open
}: Pick<MemoryRowProps, "mode" | "entry" | "open">): JSX.Element {
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        data-selectable=""
        style={{
          ...inkStyle(paletteFor(mode).inkSecondary, "body"),
          whiteSpace: open ? "pre-wrap" : "normal",
          overflowWrap: "anywhere",
          ...clamp(open)
        }}
      >
        {entry.content}
      </div>
      {open ? (
        <div
          style={{ ...tierStyle(mode, "detail"), display: "flex", flexDirection: "column", gap: 4 }}
        >
          <span>{memoryRowMeta(entry)}</span>
          {entry.fromOutsideContent ? (
            <span
              title={uiText("memory.row.outsideHelp")}
              style={{ display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "start" }}
            >
              <span aria-hidden="true" style={{ display: "inline-flex" }}>
                <PhosphorGlyph id="globe" size={iconSizes.caption} />
              </span>
              {uiText("memory.row.outside")}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Edit and delete in reserved room, so the text keeps its lines when they appear. */
function RowActions({
  mode,
  entry,
  open,
  isDeleting,
  onEdit,
  onDelete
}: MemoryRowProps): JSX.Element {
  const name = entry.topic || uiText("memory.row.untitled");
  return (
    <div
      className="cx-row-actions"
      data-forced={open || isDeleting}
      onClick={(event) => event.stopPropagation()}
      style={{
        display: "flex",
        justifyContent: "flex-end",
        gap: 2,
        width: controlSizes.miniIcon * 2 + 2,
        flexShrink: 0
      }}
    >
      {isDeleting ? (
        <Spinner size="mini" label={uiText("memory.row.deleting")} tone="inherit" />
      ) : (
        <>
          <ToolbarButton
            mode={mode}
            size={controlSizes.miniIcon}
            label={uiText("memory.row.edit", { name })}
            title={uiText("memory.row.editTitle")}
            glyph="pencil"
            onClick={onEdit}
          />
          <ToolbarButton
            mode={mode}
            size={controlSizes.miniIcon}
            label={uiText("memory.row.delete", { name })}
            title={uiText("memory.row.deleteTitle")}
            glyph="trash"
            onClick={onDelete}
          />
        </>
      )}
    </div>
  );
}
