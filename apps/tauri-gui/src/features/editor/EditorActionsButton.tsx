/** The header's "Editor actions" button and its menu (`editor-actions-menu.ts`). */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { editorActionsEntries, type EditorActionsInput } from "./editor-actions-menu.js";

export function EditorActionsButton(props: {
  mode: ThemeMode;
  input: EditorActionsInput;
}): JSX.Element {
  const { mode } = props;
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const label = uiText("editor.actions.label");
  return (
    <>
      <ToolbarButton
        mode={mode}
        label={label}
        glyph="dots-three"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAnchor({ x: box.left, y: box.bottom + 4 });
        }}
      />
      {anchor ? (
        <ContextMenu
          mode={mode}
          label={label}
          x={anchor.x}
          y={anchor.y}
          onClose={() => setAnchor(null)}
          entries={editorActionsEntries(props.input)}
        />
      ) : null}
    </>
  );
}
