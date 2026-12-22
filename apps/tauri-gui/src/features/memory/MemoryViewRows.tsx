/**
 * Memory rows (Swift `MemoryViewRows.swift`): inline edit form and the card
 * row (category pill, topic + content + #tags, confidence + relative date,
 * hover-revealed edit/delete). Extracted from `MemoryView` along the same
 * domain split Swift uses.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextArea, TextField } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import { useState } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  iconSizes,
  roleStyle,
  sizeStyle,
  inkStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import {
  MEMORY_CATEGORIES,
  categoryLabel,
  memoryCategoryColor,
  memoryRelativeDate,
  type MemoryDraft,
  type MemoryEntry
} from "./memory-model.js";

export { categoryLabel };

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

export function MemoryRow({
  mode,
  entry,
  isDeleting,
  onEdit,
  onDelete
}: {
  mode: ThemeMode;
  entry: MemoryEntry;
  isDeleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const category = entry.category ?? "";
  const color = category ? memoryCategoryColor(category, mode) : palette.inkMuted;
  const confidenceLabel =
    typeof entry.confidence === "number"
      ? entry.confidence >= 0.9
        ? uiText("memory.row.confidenceHigh")
        : entry.confidence >= 0.6
          ? uiText("memory.row.confidenceMedium")
          : uiText("memory.row.confidenceLow")
      : null;
  const relative = memoryRelativeDate(entry.createdAt);
  return (
    <li
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        /* Swift 10 pt inset + half-outside stroke. */
        padding: "10px 14px 10px",
        borderRadius: radii.control,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.6)}`,
        listStyle: "none"
      }}
    >
      {category ? (
        <span
          style={{
            flexShrink: 0,
            minWidth: 70,
            textAlign: "center",
            ...sizeStyle("bodySmall", "semibold"),
            lineHeight: lineHeights.badge,
            color,
            padding: "4px 8px",
            borderRadius: radii.pill,
            background: withAlpha(color, 0.12),
            marginTop: 2
          }}
        >
          {categoryLabel(category)}
        </span>
      ) : null}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            style={{
              ...roleStyle("sectionTitle"),
              color: palette.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {entry.topic || uiText("memory.row.untitled")}
          </span>
          <span style={{ flex: 1 }} />
          {confidenceLabel ? (
            <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted, flexShrink: 0 }}>
              {confidenceLabel}
            </span>
          ) : null}
          {relative ? (
            <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted, flexShrink: 0 }}>
              {relative}
            </span>
          ) : null}
        </div>
        <div
          data-selectable=""
          style={{
            ...roleStyle("body", "inherit"),
            color: palette.inkSecondary,
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere"
          }}
        >
          {entry.content}
        </div>
        {entry.tags.length > 0 ? (
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {entry.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                style={{ ...roleStyle("bodySmall", "inherit"), color: palette.inkMuted }}
              >
                #{tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div
        className="cx-row-actions-dim"
        style={{
          display: "flex",
          gap: 8,
          marginTop: 2,
          flexShrink: 0,
          opacity: isDeleting ? 1 : undefined
        }}
      >
        {isDeleting ? (
          <Spinner size="mini" label={uiText("memory.row.deleting")} tone="inherit" />
        ) : (
          <>
            <button
              type="button"
              aria-label={uiText("memory.row.edit", { name: entry.topic || entry.id })}
              title={uiText("memory.row.editTitle")}
              onClick={onEdit}
              style={{ color: palette.inkSecondary, flexShrink: 0 }}
            >
              <PhosphorGlyph id="pencil" size={iconSizes.inline} />
            </button>
            <button
              type="button"
              aria-label={uiText("memory.row.delete", { name: entry.topic || entry.id })}
              title={uiText("memory.row.deleteTitle")}
              onClick={onDelete}
              style={{ color: withAlpha(palette.danger, 0.7), flexShrink: 0 }}
            >
              <PhosphorGlyph id="trash" size={iconSizes.inline} />
            </button>
          </>
        )}
      </div>
    </li>
  );
}
