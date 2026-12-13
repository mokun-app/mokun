/**
 * The bar of several picked elements (Shift-, Cmd- or Ctrl-click in the Design preview): how many,
 * the sentence field that changes them all now, and an x that drops them. It sits at the box the
 * page agent reports for the collection; before it has reported one, at the foot of the drawn page.
 */

import type { JSX, KeyboardEvent } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useElementSize } from "../../ui/primitives/use-element-width.js";
import { paletteFor, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { DesignQuickEditField, type QuickEditRun } from "./DesignQuickEdit.js";
import { selectBarStyle } from "./DesignSelectBar.js";
import {
  SELECT_BAR_GAP,
  selectBarPosition,
  type SelectBarPlacement
} from "./design-select-bar-position.js";

/**
 * The bar's size before it is measured (first paint, tests).
 * @provenance design
 */
const BAR_FALLBACK_SIZE = { width: 360, height: 40 };

export interface DesignCollectionBarProps {
  mode: ThemeMode;
  /** Elements collected so far. */
  count: number;
  quickEdit: QuickEditRun;
  cancel: () => void;
  /** Mokun is changing these elements: the bar waits (it stays mounted, so a sentence being written is kept). */
  hidden?: boolean | undefined;
  /** Where the page is drawn; `rect` and `viewport` are the collection's box, absent until the page reported it. */
  placement: Pick<SelectBarPlacement, "fitted"> & Partial<Omit<SelectBarPlacement, "fitted">>;
}

export function DesignCollectionBar(props: DesignCollectionBarProps): JSX.Element {
  const { mode, count, placement } = props;
  const palette = paletteFor(mode);
  const [barRef, measured] = useElementSize<HTMLDivElement>();
  const bar = measured ?? BAR_FALLBACK_SIZE;
  const { fitted, rect, viewport } = placement;
  const position =
    rect && viewport
      ? selectBarPosition({ rect, viewport, fitted, bar })
      : {
          left: fitted.left + (fitted.width - bar.width) / 2,
          top: fitted.top + fitted.height - SELECT_BAR_GAP - bar.height
        };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    props.cancel();
  };
  const label = uiText("design.select.collected", { count });
  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="cx-fade-in"
      style={selectBarStyle(mode, position, props.hidden)}
    >
      <span
        title={uiText("design.select.collectedTitle")}
        style={{
          ...sizeStyle("label"),
          color: palette.ink,
          whiteSpace: "nowrap",
          padding: "0 4px"
        }}
      >
        {label}
      </span>
      <DesignQuickEditField mode={mode} run={props.quickEdit} accent />
      <ToolbarButton
        mode={mode}
        size={tileSizes.sm}
        glyph="x"
        label={uiText("design.common.cancel")}
        onClick={props.cancel}
      />
    </div>
  );
}
