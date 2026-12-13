/** One memory of the review: tick, text (click to edit), where it is from, its flag. */

import type { JSX } from "react";
import { useState } from "react";
import type { ImportMemory } from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { monthYear } from "./import-labels.js";

const CATEGORY_KEYS = {
  "project-structure": "projectStructure",
  decision: "decision",
  convention: "convention",
  fact: "fact",
  context: "context",
  preference: "preference"
} as const;

/** What the source recorded about the line: its month and year, then its category. */
export function memoryMeta(memory: ImportMemory): string {
  const parts: string[] = [];
  if (memory.date) parts.push(monthYear(memory.date));
  const key = memory.category
    ? CATEGORY_KEYS[memory.category as keyof typeof CATEGORY_KEYS]
    : undefined;
  if (key) parts.push(uiText(`memory.category.${key}`));
  return parts.join(" · ");
}

function flagOf(memory: ImportMemory): "flagSecret" | "flagPast" | "flagSuperseded" | null {
  if (memory.secret) return "flagSecret";
  if (memory.supersededBy) return "flagSuperseded";
  return memory.past ? "flagPast" : null;
}

export function ImportMemoryRow({
  mode,
  memory,
  kept,
  text,
  onKeep,
  onEdit
}: {
  mode: ThemeMode;
  memory: ImportMemory;
  kept: boolean;
  text: string;
  onKeep: (on: boolean) => void;
  onEdit: (text: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [editing, setEditing] = useState(false);
  const flag = flagOf(memory);
  const meta = memoryMeta(memory);
  return (
    <li
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "8px 0",
        listStyle: "none",
        opacity: kept ? 1 : 0.65
      }}
    >
      <input
        type="checkbox"
        aria-label={uiText("importAssistants.review.keepLabel")}
        checked={kept}
        disabled={memory.secret}
        onChange={(event) => onKeep(event.target.checked)}
        style={{ marginTop: 4, accentColor: palette.accentFill, flexShrink: 0 }}
      />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {editing ? (
          <TextArea
            mode={mode}
            fluid
            autoFocus
            rows={2}
            value={text}
            aria-label={uiText("importAssistants.review.editLabel")}
            onChange={(event) => onEdit(event.target.value)}
            onBlur={() => setEditing(false)}
          />
        ) : (
          <button
            type="button"
            disabled={memory.secret}
            aria-label={uiText("importAssistants.review.editLabel")}
            onClick={() => setEditing(true)}
            style={{
              all: "unset",
              ...sizeStyle("body"),
              lineHeight: 1.45,
              color: palette.ink,
              cursor: "text",
              wordBreak: "break-word"
            }}
          >
            {text}
          </button>
        )}
        {meta ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{meta}</span>
        ) : null}
        {flag ? (
          <div>
            <Badge mode={mode} tone={memory.secret ? "danger" : "warning"}>
              {uiText(`importAssistants.review.${flag}`)}
            </Badge>
          </div>
        ) : null}
      </div>
    </li>
  );
}
