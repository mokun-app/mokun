/**
 * The strip under the preview bar while the pane shows an earlier version of
 * the page: says so, and offers Restore and Back to current —
 * the page's own actions (Comment, Edit) wait until the current page is back.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignHistoryBanner(props: {
  mode: ThemeMode;
  /** The run that changed the page next (the version is the state before it). */
  label: string;
  when: string;
  onRestore: () => void;
  /** A restore is on its way: it waits instead of restoring twice. */
  restoring?: boolean;
  onBack: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        background: withAlpha(palette.warning, 0.12),
        borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
        ...sizeStyle("caption"),
        color: palette.ink
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.warning }}>
        <PhosphorGlyph id="clock-counter-clockwise" size={iconSizes.inline} />
      </span>
      <span
        title={uiText("design.common.before", { label: props.label })}
        style={{
          minWidth: 0,
          flex: 1,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {uiText("design.history.viewing", { when: props.when })}
      </span>
      <Button
        mode={props.mode}
        size="compact"
        variant="secondary"
        disabled={props.restoring ?? false}
        onClick={props.onRestore}
      >
        {uiText("design.common.restore")}
      </Button>
      <Button mode={props.mode} size="compact" variant="ghost" onClick={props.onBack}>
        {uiText("design.history.backToCurrent")}
      </Button>
    </div>
  );
}
