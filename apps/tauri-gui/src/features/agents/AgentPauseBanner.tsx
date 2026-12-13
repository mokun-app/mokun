/**
 * The global pause: while it is on, no agent starts from its schedule or a
 * folder; `@`, Run now and tests still work. Resuming does not catch up the
 * slots missed meanwhile (runtime). Shown on the Agents page only when paused.
 */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export function AgentPauseBanner({
  mode,
  onResume
}: {
  mode: ThemeMode;
  /** Resolves to an error message, null on success. */
  onResume: () => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resume = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const failure = await onResume();
    setBusy(false);
    setError(failure);
  };
  return (
    <div
      role="status"
      style={{
        display: "grid",
        gap: 6,
        padding: 12,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelMuted
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.warning }}>
          <PhosphorGlyph id="clock" size={iconSizes.large} />
        </span>
        <span style={{ flex: 1, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("agents.pause.banner")}
        </span>
        <Button
          mode={mode}
          size="compact"
          variant="primary"
          disabled={busy}
          onClick={() => void resume()}
        >
          {uiText("agents.pause.resume")}
        </Button>
      </div>
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
    </div>
  );
}
