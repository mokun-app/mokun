/**
 * Turning off the model chats run on asks once, in place: chats continue with
 * the successor the runtime will pick, or the switch stays as it was.
 */

import type { JSX, RefObject } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { PopoverPanel, POPOVER_METRICS } from "../../ui/primitives/Popover.js";
import { paletteFor, roleStyle, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { SuccessorModel } from "./provider-switch-plan.js";

/**
 * Panel width.
 * @provenance design
 */
const WIDTH = 300;

export function InUseOffPopover({
  mode,
  successor,
  anchorRef,
  onKeep,
  onTurnOff
}: {
  mode: ThemeMode;
  successor: SuccessorModel;
  anchorRef: RefObject<HTMLElement | null>;
  onKeep: () => void;
  onTurnOff: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <PopoverPanel
      mode={mode}
      label={uiText("providerPane.inUseOff.title")}
      width={WIDTH}
      arrowX={34}
      anchorRef={anchorRef}
      onClose={onKeep}
      style={{ top: 34 + POPOVER_METRICS.arrowHeight, left: 4 }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <strong style={{ ...roleStyle("body", "semibold"), color: palette.ink }}>
          {uiText("providerPane.inUseOff.title")}
        </strong>
        <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
          {uiText("providerPane.inUseOff.body", {
            model: successor.name,
            provider: successor.providerLabel
          })}
        </span>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button mode={mode} size="compact" autoFocus onClick={onKeep}>
            {uiText("providerPane.inUseOff.keep")}
          </Button>
          <Button mode={mode} size="compact" variant="primary" onClick={onTurnOff}>
            {uiText("providerPane.inUseOff.turnOff")}
          </Button>
        </div>
      </div>
    </PopoverPanel>
  );
}
