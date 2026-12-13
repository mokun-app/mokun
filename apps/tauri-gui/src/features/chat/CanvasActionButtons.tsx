/** The Canvas header's page-level toolbar buttons that carry no state of their own. */

import type { JSX } from "react";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

/** Select: the next click in the page becomes a composer reference. */
export function CanvasSelectButton(props: {
  mode: ThemeMode;
  picking: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  return (
    <ToolbarButton
      mode={props.mode}
      {...uiAction("element.select", props.picking)}
      pressed={props.picking}
      disabled={props.disabled}
      onClick={props.onToggle}
    />
  );
}

/** "No canvas yet", or — for a pinned file that left disk — "File is gone". */
export function CanvasEmptyState(props: { mode: ThemeMode; goneFile: string | null }): JSX.Element {
  return props.goneFile === null ? (
    <EmptyState
      mode={props.mode}
      glyph="squares-four"
      title={uiText("chat.canvas.emptyTitle")}
      text={uiText("chat.canvas.emptyText")}
    />
  ) : (
    <EmptyState
      mode={props.mode}
      glyph="question"
      title={uiText("chat.canvas.goneTitle")}
      text={uiText("chat.canvas.goneText", { name: props.goneFile })}
    />
  );
}

/** The refusal of a page pick, under the preview. */
export function CanvasPickError(props: { mode: ThemeMode; message: string }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      role="alert"
      style={{
        flexShrink: 0,
        padding: "6px 12px",
        ...sizeStyle("caption"),
        color: palette.danger,
        borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
      }}
    >
      {props.message}
    </div>
  );
}
