/** The full-width resume affordance above the composer when a generation can continue. */

import type { JSX } from "react";
import { useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  typeScale,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ResumeButtonProps {
  mode: ThemeMode;
  /** Why resuming may fail; the tooltip says so. */
  unavailableReason: string | null;
  onResume: () => Promise<void>;
}

export function ResumeButton({
  mode,
  unavailableReason,
  onResume
}: ResumeButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ ...windowAxisColumnStyle(typeScale.contentColumnWidth), marginBottom: 8 }}>
      <button
        type="button"
        aria-label={uiText("chat.view.resume")}
        title={unavailableReason ?? uiText("chat.view.resumeHint")}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onResume().finally(() => setBusy(false));
        }}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          width: "100%",
          minHeight: 36,
          justifyContent: "center",
          borderRadius: radii.control,
          border: `1px solid ${withAlpha(palette.accentFill, 0.5)}`,
          background: withAlpha(palette.accent, 0.1),
          color: palette.accent,
          ...sizeStyle("bodySmall", "semibold")
        }}
      >
        <PhosphorGlyph id="arrow-clockwise" size={iconSizes.control} />
        {busy ? uiText("chat.view.resuming") : uiText("chat.view.resume")}
      </button>
    </div>
  );
}
