/**
 * The editor card's header (Swift `WorkspaceEditorPanel.topBar`): tab pills, the Code / Split /
 * Preview switch, "Editor actions" and Hide — at the Canvas header's height so the card's divider
 * lines up with the canvas and inspector.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import { paddingBox } from "../../ui/theme/logical-box.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CANVAS_CHROME } from "../chat/ChatCanvasPane.js";
import { EditorActionsButton } from "./EditorActionsButton.js";
import { EditorViewSwitch } from "./EditorChrome.js";
import { EditorTabBar } from "./EditorTabBar.js";
import type { EditorActionsInput } from "./editor-actions-menu.js";
import type { TabMenuActions } from "./editor-tab-menu.js";
import type { EditorViewMode, TabsState } from "./editor-tabs.js";

export function EditorHeader(props: {
  mode: ThemeMode;
  tabs: TabsState;
  closeShortcut: string;
  onActivate: (path: string) => void;
  onPin: (path: string) => void;
  menuActions: TabMenuActions;
  actions: EditorActionsInput;
  /** The view switch of a previewable file; null for any other. */
  view: { mode: EditorViewMode; onSelect: (view: EditorViewMode) => void } | null;
  onClose: (() => void) | undefined;
}): JSX.Element {
  const { mode, tabs, onClose } = props;
  return (
    <>
      <header
        style={{
          height: CANVAS_CHROME.headerHeight,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 2,
          minWidth: 0,
          ...paddingBox("0", "0", "10px"),
          boxSizing: "border-box"
        }}
      >
        <div style={{ flex: 1, minWidth: 0, height: "100%" }}>
          {tabs.tabs.length > 0 ? (
            <EditorTabBar
              mode={mode}
              tabs={tabs}
              closeShortcut={props.closeShortcut}
              onActivate={props.onActivate}
              onPin={props.onPin}
              menuActions={props.menuActions}
            />
          ) : null}
        </div>
        {props.view ? (
          <span style={{ display: "inline-flex", marginInlineEnd: 4 }}>
            <EditorViewSwitch
              mode={mode}
              view={props.view.mode}
              onSelectView={props.view.onSelect}
            />
          </span>
        ) : null}
        {tabs.tabs.length > 0 ? <EditorActionsButton mode={mode} input={props.actions} /> : null}
        {onClose ? (
          <>
            {tabs.tabs.length > 0 ? <ToolbarSeparator mode={mode} /> : null}
            <ToolbarButton mode={mode} label={uiText("editor.hide")} glyph="x" onClick={onClose} />
          </>
        ) : null}
      </header>
      <Divider mode={mode} strength="section" />
    </>
  );
}
