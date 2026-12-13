/**
 * Inline name field for New File / New Folder / Rename, rendered in place of
 * (or as) a tree row like VS Code: the basename is pre-selected for rename,
 * validation shows under the field while typing, Enter / blur commit (blur
 * abandons an invalid name) and Escape cancels.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { explorerFileGlyph } from "./explorer-model.js";
import { renameSelection } from "./explorer-tree.js";
import type { ExplorerOps } from "./use-explorer-ops.js";
import { uiText } from "../../i18n/ui-text.js";
import { marginBox } from "../../ui/theme/logical-box.js";

export interface ExplorerInlineInputProps {
  mode: ThemeMode;
  depth: number;
  isDirectory: boolean;
  initialName: string;
  label: string;
  error: string | null;
  validate: (name: string) => string | null;
  onValidationChange: (error: string | null) => void;
  /** Resolves false while the name is invalid (the field stays open). */
  onCommit: (name: string) => Promise<boolean>;
  onCancel: () => void;
}

export function ExplorerInlineInput({
  mode,
  depth,
  isDirectory,
  initialName,
  label,
  error,
  validate,
  onValidationChange,
  onCommit,
  onCancel
}: ExplorerInlineInputProps): JSX.Element {
  const palette = paletteFor(mode);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState(initialName);
  const settled = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const [start, end] = renameSelection(initialName, isDirectory);
    input.setSelectionRange(start, end);
  }, [initialName, isDirectory]);

  const commit = (fromBlur: boolean): void => {
    if (settled.current) return;
    // Clicking away from an empty or invalid name abandons it (VS Code).
    if (
      (value.trim().length === 0 && initialName.length === 0) ||
      (fromBlur && validate(value) !== null)
    ) {
      settled.current = true;
      onCancel();
      return;
    }
    void onCommit(value).then((done) => {
      if (done) settled.current = true;
      else inputRef.current?.focus();
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", padding: "1px 0" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          height: 24,
          padding: `0 8px 0 ${24 + depth * 10}px`
        }}
      >
        <span
          aria-hidden="true"
          style={{ width: 14, display: "inline-flex", color: palette.inkSecondary }}
        >
          <PhosphorGlyph
            id={isDirectory ? "folder" : explorerFileGlyph(value)}
            size={iconSizes.control}
          />
        </span>
        <input
          ref={inputRef}
          type="text"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          value={value}
          spellCheck={false}
          onChange={(event) => {
            setValue(event.target.value);
            onValidationChange(
              event.target.value.trim().length === 0 ? null : validate(event.target.value)
            );
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              commit(false);
            } else if (event.key === "Escape") {
              event.preventDefault();
              settled.current = true;
              onCancel();
            }
          }}
          onBlur={() => commit(true)}
          style={{
            flex: 1,
            minWidth: 0,
            height: 24,
            padding: "0 6px",
            ...sizeStyle("caption"),
            fontFamily: "inherit",
            color: palette.ink,
            background: palette.panelBackground,
            border: `1px solid ${error ? palette.danger : palette.accentFill}`,
            borderRadius: radii.badge
          }}
        />
      </div>
      {error ? (
        <div
          role="alert"
          style={{
            ...marginBox("2px", `${45 + depth * 10}px`, `8px`),
            padding: "4px 6px",
            ...sizeStyle("badge"),
            color: palette.ink,
            background: withAlpha(palette.danger, 0.14),
            border: `1px solid ${withAlpha(palette.danger, 0.5)}`,
            borderRadius: radii.badge
          }}
        >
          {error}
        </div>
      ) : null}
    </div>
  );
}

/** The tree's pending edit (create / rename) as an inline row at `depth`; nothing without one. */
export function ExplorerEditRow({
  mode,
  ops,
  depth
}: {
  mode: ThemeMode;
  ops: ExplorerOps;
  depth: number;
}): JSX.Element | null {
  const edit = ops.edit;
  if (!edit) return null;
  const isRename = edit.kind === "rename";
  return (
    <ExplorerInlineInput
      mode={mode}
      depth={depth}
      isDirectory={isRename ? edit.entry.isDirectory : edit.kind === "createFolder"}
      initialName={isRename ? edit.entry.name : ""}
      label={
        isRename
          ? uiText("inspector.explorer.renameLabel", { name: edit.entry.name })
          : edit.kind === "createFile"
            ? uiText("inspector.explorer.newFileName")
            : uiText("inspector.explorer.newFolderName")
      }
      error={ops.editError}
      validate={ops.validate}
      onValidationChange={ops.setEditError}
      onCommit={ops.commitEdit}
      onCancel={ops.cancelEdit}
    />
  );
}
