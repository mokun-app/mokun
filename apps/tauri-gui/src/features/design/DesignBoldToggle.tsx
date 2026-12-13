/** The Bold toggle: on when the element's weight reads as bold, a click writes 700 or 400. */

import type { JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { isBold, toggledWeight } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";

export function DesignBoldToggle(props: {
  mode: ThemeMode;
  edit: Pick<DesignEdit, "styleValue" | "setStyle">;
}): JSX.Element {
  const weight = props.edit.styleValue("font-weight");
  return (
    <ToolbarButton
      mode={props.mode}
      size={tileSizes.sm}
      glyph="text-b"
      label={uiText("design.edit.weightBold")}
      pressed={isBold(weight)}
      onClick={() => props.edit.setStyle("font-weight", toggledWeight(weight))}
    />
  );
}
