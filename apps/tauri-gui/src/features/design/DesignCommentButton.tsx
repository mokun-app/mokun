/**
 * The Comments button: a toggle with the number of open pins on its corner —
 * the comments sidebar in the Design preview bar, comment mode in the chat
 * Canvas header.
 */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

export function DesignCommentButton(props: {
  mode: ThemeMode;
  /** Open pins on the page. */
  count: number;
  /** The sidebar (or comment mode) is on. */
  pressed: boolean;
  /** Why it is unavailable right now; disables it and replaces its name. */
  disabledReason?: string | null | undefined;
  /** The visible label; absent: the glyph alone. */
  text?: string | undefined;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const name =
    props.count > 0
      ? uiText("design.bar.commentCount", { count: props.count })
      : uiAction("design.comment").label;
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
      <ToolbarButton
        mode={props.mode}
        label={props.disabledReason ?? name}
        glyph={uiAction("design.comment").glyph}
        text={props.text}
        pressed={props.pressed}
        disabled={Boolean(props.disabledReason)}
        onClick={props.onClick}
      />
      {props.count > 0 ? (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -2,
            insetInlineEnd: -2,
            ...sizeStyle("badge", "semibold"),
            color: palette.accent,
            pointerEvents: "none"
          }}
        >
          {props.count}
        </span>
      ) : null}
    </span>
  );
}
