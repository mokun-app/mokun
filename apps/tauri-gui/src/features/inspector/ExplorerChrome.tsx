/**
 * Explorer chrome: the Swift `InspectorFilesPanel` header (title, workspace
 * name) with the VS Code toolbar (New File, New Folder,
 * Refresh, Collapse All), the working-folder header, the 30 pt filter field,
 * and the inline notice strip used for operation errors and the Undo offer.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import type { JSX, KeyboardEvent, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  headerMetrics,
  iconSizes,
  paletteFor,
  withAlpha,
  radii,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

/** The one-line caption under a pane header (changed count). */
function HeaderCaption({ mode, children }: { mode: ThemeMode; children: ReactNode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        padding: "0 14px 8px",
        ...sizeStyle("caption", "semibold"),
        color: palette.inkMuted
      }}
    >
      {children}
    </div>
  );
}

export function ExplorerHeader({
  mode,
  workspaceName,
  canEdit,
  onNewFile,
  onNewFolder,
  onRefresh,
  onCollapseAll
}: {
  mode: ThemeMode;
  workspaceName: string;
  canEdit: boolean;
  onNewFile: () => void;
  onNewFolder: () => void;
  onRefresh: () => void;
  onCollapseAll: () => void;
}): JSX.Element {
  return (
    <>
      <PaneHeader
        mode={mode}
        actions={
          <div
            role="toolbar"
            aria-label={uiText("inspector.explorer.actions")}
            style={{ display: "flex", gap: headerMetrics.paneActionSpacing }}
          >
            <ToolbarButton
              mode={mode}
              glyph="file-plus"
              label={uiText("inspector.explorer.newFile")}
              disabled={!canEdit}
              onClick={onNewFile}
            />
            <ToolbarButton
              mode={mode}
              glyph="folder-plus"
              label={uiText("inspector.explorer.newFolder")}
              disabled={!canEdit}
              onClick={onNewFolder}
            />
            <ToolbarButton
              mode={mode}
              glyph="arrow-clockwise"
              label={uiText("inspector.explorer.refresh")}
              onClick={onRefresh}
            />
            <ToolbarButton
              mode={mode}
              glyph="arrows-in"
              label={uiText("inspector.explorer.collapse")}
              onClick={onCollapseAll}
            />
          </div>
        }
      >
        <PhosphorGlyph id="folder" size={iconSizes.inline} />
        <span title={workspaceName} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {workspaceName}
        </span>
      </PaneHeader>
    </>
  );
}

/**
 * Header of a chat's working-folder tree: folder glyph + name (the full path
 * on hover), a lock while the chat may only read it, the change-folder /
 * refresh / collapse actions and one quiet caption for what this chat changed.
 */
export function WorkingFolderHeader({
  mode,
  name,
  path,
  readOnly,
  changedCount,
  onChangeFolder,
  onRefresh,
  onCollapseAll
}: {
  mode: ThemeMode;
  name: string;
  path: string;
  readOnly: boolean;
  changedCount: number;
  onChangeFolder: () => void;
  onRefresh: () => void;
  onCollapseAll: () => void;
}): JSX.Element {
  return (
    <>
      <PaneHeader
        mode={mode}
        actions={
          <div
            role="toolbar"
            aria-label={uiText("inspector.folder.actions")}
            style={{ display: "flex", gap: headerMetrics.paneActionSpacing }}
          >
            <ToolbarButton
              mode={mode}
              glyph="folder-open"
              label={uiText("inspector.folder.change")}
              onClick={onChangeFolder}
            />
            <ToolbarButton
              mode={mode}
              glyph="arrow-clockwise"
              label={uiText("inspector.explorer.refresh")}
              onClick={onRefresh}
            />
            <ToolbarButton
              mode={mode}
              glyph="arrows-in"
              label={uiText("inspector.explorer.collapse")}
              onClick={onCollapseAll}
            />
          </div>
        }
      >
        <PhosphorGlyph id="folder" size={iconSizes.inline} />
        <span title={path} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {name}
        </span>
        {readOnly ? (
          <span
            role="img"
            aria-label={uiText("inspector.folder.readOnly")}
            title={uiText("inspector.folder.readOnlyHint")}
            style={{ display: "inline-flex", flexShrink: 0 }}
          >
            <PhosphorGlyph id="lock" size={iconSizes.tiny} />
          </span>
        ) : null}
      </PaneHeader>
      {changedCount > 0 ? (
        <HeaderCaption mode={mode}>
          {uiText("inspector.folder.changedCount", { count: changedCount })}
        </HeaderCaption>
      ) : null}
    </>
  );
}

export function ExplorerFilterField({
  mode,
  id,
  value,
  onChange,
  onKeyDown
}: {
  mode: ThemeMode;
  id: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}): JSX.Element {
  return (
    // Swift `searchField`.
    <div style={{ padding: "0 14px 10px" }}>
      <SearchField
        mode={mode}
        fluid
        id={id}
        aria-label={uiText("inspector.files.filter")}
        placeholder={uiText("inspector.files.filter")}
        value={value}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onClear={() => onChange("")}
      />
    </div>
  );
}

export function ExplorerNotice({
  mode,
  tone,
  children,
  action,
  onDismiss
}: {
  mode: ThemeMode;
  tone: "info" | "danger";
  children: ReactNode;
  action?: { label: string; onSelect: () => void };
  onDismiss: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const color = tone === "danger" ? palette.danger : palette.accent;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        margin: "6px 10px",
        ...paddingBox("6px", "10px", "8px"),
        borderRadius: radii.row,
        ...sizeStyle("caption"),
        color: palette.ink,
        background: withAlpha(color, 0.1),
        border: `1px solid ${withAlpha(color, 0.35)}`,
        flexShrink: 0
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {action ? (
        <button
          type="button"
          onClick={action.onSelect}
          className="cx-press"
          style={{ ...sizeStyle("caption", "semibold"), color: palette.accent, padding: "2px 6px" }}
        >
          {action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label={uiText("inspector.explorer.dismiss")}
        onClick={onDismiss}
        style={{ display: "inline-flex", color: palette.inkMuted, padding: 2 }}
      >
        <PhosphorGlyph id="x" size={iconSizes.tiny} />
      </button>
    </div>
  );
}
