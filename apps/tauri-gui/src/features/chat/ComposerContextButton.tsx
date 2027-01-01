/**
 * The bar's context ring: the used share of the window, its number only in the accessible name and
 * tooltip. A button that toggles one popover anchored to the ring (`ComposerContextPopover`), the
 * same in Chat, Code and Design. Tinted by the runtime's usage level (critical = danger) and by a
 * guessed window size (warning).
 */

import { useEffect, useState, type JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import {
  ContextRing,
  contextMeterColor,
  contextMeterLabel,
  type ContextMeterInput
} from "./ContextMeter.js";
import { CONTEXT_POPOVER_WIDTH, ComposerContextPopover } from "./ComposerContextPopover.js";
import { ComposerPopoverAnchor } from "./ComposerPopover.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ContextBreakdown } from "../../domain/context-breakdown.js";

interface ComposerContextButtonProps {
  mode: ThemeMode;
  meter: ContextMeterInput;
  /** False hides the numbers on the ring; the button and its popover stay. */
  showTokenCounts: boolean;
  usageLedger?: unknown;
  contextBreakdown?: ContextBreakdown | null | undefined;
  cacheHitRatio?: number | null | undefined;
  generating?: boolean;
  /** Sends `/compact`; the popover closes after it. */
  onCompact?: (() => void) | undefined;
  /** Each new number opens the popover (`/context`). */
  openRequest?: number;
}

export function ComposerContextButton({
  mode,
  meter,
  showTokenCounts,
  usageLedger,
  contextBreakdown,
  cacheHitRatio,
  generating,
  onCompact,
  openRequest = 0
}: ComposerContextButtonProps): JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openRequest > 0) setOpen(true);
  }, [openRequest]);
  const palette = paletteFor(mode);
  const detail = showTokenCounts ? contextMeterLabel(meter) : null;
  const label = detail ?? uiText("chat.overview.context");
  const ring = (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={open}
      data-popover-trigger=""
      className="cx-composer-ctl cx-bar-ring"
      onClick={() => setOpen(!open)}
      style={{
        border: "none",
        color: detail ? contextMeterColor(mode, meter) : palette.inkSecondary,
        background: "transparent",
        fontFamily: fontStacks.chrome,
        ...sizeStyle("badge", "semibold"),
        fontVariantNumeric: "tabular-nums"
      }}
    >
      {detail ? (
        <ContextRing mode={mode} meter={meter} />
      ) : (
        <PhosphorGlyph id="gauge" size={iconSizes.toolbar} />
      )}
    </button>
  );
  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={open}
      onClose={() => setOpen(false)}
      label={uiText("chat.overview.context")}
      role="dialog"
      side="top"
      align="end"
      width={CONTEXT_POPOVER_WIDTH}
      trigger={ring}
    >
      <ComposerContextPopover
        mode={mode}
        meter={meter}
        usageLedger={usageLedger}
        contextBreakdown={contextBreakdown ?? null}
        cacheHitRatio={cacheHitRatio ?? null}
        generating={generating ?? false}
        onCompact={
          onCompact
            ? () => {
                setOpen(false);
                onCompact();
              }
            : undefined
        }
      />
    </ComposerPopoverAnchor>
  );
}
