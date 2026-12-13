/**
 * One checked model in "All models": its name (renamed in place — Enter saves,
 * Esc cancels), the id under a custom name, limits or context; a paused model
 * is dimmed. Rename and remove show on hover and focus only.
 */

import type { JSX } from "react";
import { useRef, useState } from "react";
import { composerModelDisplayName } from "../../domain/composer-affordances.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  fontStacks,
  paletteFor,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { compactNumber } from "../chat/ComposerContextPopover.js";
import { modelLimitsSummary, type EnabledModel } from "./provider-settings-model.js";

export interface AllModelsRowProps {
  mode: ThemeMode;
  entry: EnabledModel;
  choice: ModelChoiceRef | undefined;
  /** Chats run on this model. */
  first: boolean;
  onRename: (label: string) => void;
  onRemove: () => void;
}

export function AllModelsRow({
  mode,
  entry,
  choice,
  first,
  onRename,
  onRemove
}: AllModelsRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const done = useRef(false);
  const shown = entry.label ?? composerModelDisplayName(entry.model);
  const context = entry.contextTokens ?? choice?.contextTokens;
  const summary = modelLimitsSummary(entry);
  const quiet = { ...sizeStyle("caption"), color: palette.inkSecondary };

  const start = (): void => {
    done.current = false;
    setDraft(shown);
    setEditing(true);
  };
  // An unchanged name is no rename: it would pin the shortened id as a label.
  const finish = (commit: boolean): void => {
    if (done.current) return;
    done.current = true;
    if (commit && draft.trim() !== shown) onRename(draft);
    setEditing(false);
  };

  return (
    <div
      role="listitem"
      className="cx-hover-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        minHeight: 40,
        padding: "4px 8px 4px 12px",
        borderTop: first ? "none" : `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
        opacity: choice?.paused ? 0.62 : 1
      }}
    >
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {editing ? (
          <>
            <TextField
              mode={mode}
              size="compact"
              fluid
              autoFocus
              aria-label={uiText("providers.overview.renameField")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onFocus={(event) => event.target.select()}
              onBlur={() => finish(true)}
              onKeyDown={(event) => {
                if (event.key === "Enter") finish(true);
                else if (event.key === "Escape") {
                  event.stopPropagation();
                  finish(false);
                }
              }}
            />
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("providerPane.all.renameHint")}
            </span>
          </>
        ) : (
          <span
            style={{
              ...tierStyle(mode, "row"),
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {shown}
          </span>
        )}
        {entry.label && !editing ? (
          <span
            style={{
              ...tierStyle(mode, "detail"),
              fontFamily: fontStacks.mono,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {entry.model}
          </span>
        ) : null}
      </div>
      {summary ? (
        <span style={quiet}>{summary}</span>
      ) : context ? (
        <span style={quiet}>
          {uiText("providerPane.all.context", { size: compactNumber(context) })}
        </span>
      ) : null}
      <span className="cx-row-actions" style={{ display: "inline-flex", gap: 2 }}>
        <ToolbarButton
          mode={mode}
          label={uiText("providers.overview.rename")}
          glyph="pencil-simple"
          size={tileSizes.sm}
          onClick={start}
        />
        <ToolbarButton
          mode={mode}
          label={uiText("providers.overview.remove")}
          glyph="trash"
          size={tileSizes.sm}
          onClick={onRemove}
        />
      </span>
    </div>
  );
}
