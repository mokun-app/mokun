/**
 * The preview pane before an open design has a page and no turn is writing
 * one: a plain empty state with the next step — never an endless spinner.
 * While a turn writes, `DesignGeneratingStage` takes the pane instead.
 */

import type { JSX } from "react";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignCanvasState(props: { mode: ThemeMode }): JSX.Element {
  return (
    <EmptyState
      mode={props.mode}
      glyph="palette"
      title={uiText("design.canvas.emptyTitle")}
      text={uiText("design.canvas.emptyText")}
    />
  );
}
